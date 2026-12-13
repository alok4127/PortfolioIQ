package io.portfolioiq.api;

import com.fasterxml.jackson.databind.ObjectMapper;
import java.net.URI;
import java.net.http.*;
import java.sql.*;
import java.time.*;
import java.util.Map;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.support.GeneratedKeyHolder;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionTemplate;

@Component
class SecurityAlerts {
    private final JdbcTemplate db;
    private final TransactionTemplate tx;
    private final ObjectMapper json;
    private final String token;
    private final URI destination;
    private final HttpClient client = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(3))
            .followRedirects(HttpClient.Redirect.NEVER).build();
    private static final org.slf4j.Logger LOG = org.slf4j.LoggerFactory.getLogger(SecurityAlerts.class);

    SecurityAlerts(JdbcTemplate db, TransactionTemplate tx, ObjectMapper json,
                   @Value("${PORTFOLIO_ALERT_URL:}") String endpoint, @Value("${PORTFOLIO_ALERT_TOKEN:}") String token) {
        this.db=db;
        this.tx=tx;
        this.json=json;
        this.token=token;
        destination=endpoint.isBlank()?null:URI.create(endpoint);
        if (destination!=null && (!"https".equals(destination.getScheme()) || destination.getHost()==null ||
                destination.getUserInfo()!=null || destination.getFragment()!=null || token.isBlank()))
            throw new IllegalStateException("Security alerts require HTTPS and a bearer token");
    }

    void record(long owner,String event) {
        tx.executeWithoutResult(status -> {
            var key = new GeneratedKeyHolder();
            db.update(connection -> {
                var insert = connection.prepareStatement("insert into account_event(account_id,event) values(?,?)",new String[]{"id"});
                insert.setLong(1,owner);
                insert.setString(2,event);
                return insert;
            },key);
            if (destination!=null && (event.startsWith("Failed ") || event.startsWith("Passkey ") ||
                    event.startsWith("Authenticator enrolled") || event.equals("Recovery code used")))
                db.update("insert into alert_delivery(event_id) values(?)",key.getKey().longValue());
        });
    }

    int transmit(HttpRequest request) throws Exception {
        return client.send(request,HttpResponse.BodyHandlers.discarding()).statusCode();
    }

    @Scheduled(fixedDelay=30000)
    void deliver() {
        if (destination==null) return;
        var pending=db.queryForList("""
                select e.id,e.account_id,e.event,e.created_at,d.attempts
                from alert_delivery d join account_event e on d.event_id=e.id
                where d.delivered_at is null and d.next_attempt<=current_timestamp
                order by d.next_attempt,e.id limit 10
                """);
        for (var row:pending) {
            long id=((Number)row.get("id")).longValue();
            int attempts=((Number)row.get("attempts")).intValue();
            var retry=Timestamp.from(Instant.now().plusSeconds(Math.min(3600,60L<<Math.min(6,attempts))));
            if(db.update("update alert_delivery set attempts=attempts+1,next_attempt=? where event_id=? and attempts=? and delivered_at is null",
                    retry,id,attempts)!=1) continue;
            try {
                var body=json.writeValueAsBytes(Map.of("eventId",id,"accountId",row.get("account_id"),
                        "event",row.get("event"),"occurredAt",row.get("created_at").toString()));
                var request=HttpRequest.newBuilder(destination).timeout(Duration.ofSeconds(5))
                        .header("Authorization","Bearer "+token).header("Content-Type","application/json")
                        .header("Idempotency-Key","portfolioiq-"+id)
                        .POST(HttpRequest.BodyPublishers.ofByteArray(body)).build();
                int code=transmit(request);
                if (code>=200 && code<300) {
                    db.update("update alert_delivery set delivered_at=current_timestamp where event_id=?",id);
                    continue;
                }
            } catch (InterruptedException interrupted) {
                Thread.currentThread().interrupt();
                return;
            } catch (Exception unavailable) { /* Don't log destinations, tokens or response bodies. */ }
            LOG.warn("Security event {} pending retry after attempt {}",id,attempts+1);
        }
    }
}
