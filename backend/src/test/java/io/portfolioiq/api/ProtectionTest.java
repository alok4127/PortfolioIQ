package io.portfolioiq.api;

import tools.jackson.databind.ObjectMapper;
import io.portfolioiq.infrastructure.PrivateRecords;
import java.net.http.HttpRequest;
import java.util.*;
import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.*;
import org.springframework.transaction.support.TransactionTemplate;
import static org.junit.jupiter.api.Assertions.*;

class ProtectionTest {
    private final DriverManagerDataSource source = new DriverManagerDataSource(
            "jdbc:h2:mem:"+UUID.randomUUID()+";MODE=PostgreSQL;DATABASE_TO_LOWER=TRUE;NON_KEYWORDS=DAY;DB_CLOSE_DELAY=-1","sa","");
    private final JdbcTemplate db = new JdbcTemplate(source);
    private final TransactionTemplate tx = new TransactionTemplate(new DataSourceTransactionManager(source));
    private final ObjectMapper json = tools.jackson.databind.json.JsonMapper.builder().findAndAddModules().build();
    private final String key = Base64.getEncoder().encodeToString(Authenticator.randomBytes(32));

    private void seed() {
        Flyway.configure().dataSource(source).target("3").load().migrate();
        db.update("insert into account(username,salt,digest) values('legacy','test','test')");
        db.update("insert into portfolio(owner_id,name,currency,benchmark) values(1,'Private savings','USD','IQ100')");
        db.update("insert into instrument values('ARC','A','Equity','Tech','USA','USD','Model','Teaching fixture')");
        db.update("insert into holding(portfolio_id,symbol,quantity,average_cost,trade_date) values(1,'ARC',1.000001,42.33,'2025-12-01')");
        db.update("insert into trade_record(portfolio_id,request_id,symbol,side,quantity,unit_price,fee,trade_date) values(1,'one','ARC','BUY',1,42,0,'2025-12-01')");
        db.update("insert into audit_log(portfolio_id,event,detail) values(1,'Added','ARC')");
        db.update("insert into snapshot(portfolio_id,as_of,version,payload,fingerprint) values(1,'2025-12-01','1','private data','fp')");
        Flyway.configure().dataSource(source).load().migrate();
    }

    @Test void migrationPreservesRecordsAndRejectsWrongKeysAndTampering() throws Exception {
        seed();
        var vault = new PrivateRecords(db,json,tx,key);
        assertEquals("Private savings",vault.portfolio(db.queryForMap("select * from portfolio")).get("name"));
        var row = db.queryForMap("select * from holding");
        assertNull(row.get("quantity"));
        assertNull(row.get("symbol"));
        assertEquals("1.000001",vault.holding(row).quantity().toPlainString());
        assertEquals("ARC",vault.trades(1).getFirst().get("symbol"));
        assertNull(db.queryForMap("select * from trade_record").get("unit_price"));
        assertEquals("ARC",vault.open("audit:1:Added",db.queryForObject("select private_detail from audit_log",String.class),String.class));
        var token=db.queryForObject("select private_payload from snapshot",String.class);
        assertEquals("private data",vault.open("snapshot:1:fp",token,String.class));
        assertThrows(IllegalStateException.class,()->vault.open("snapshot:2:fp",token,String.class));
        byte[] changed=Base64.getDecoder().decode(token);
        changed[12]^=1;
        assertThrows(IllegalStateException.class,()->vault.open("snapshot:1:fp",Base64.getEncoder().encodeToString(changed),String.class));
        assertThrows(IllegalStateException.class,()->new PrivateRecords(db,json,tx,Base64.getEncoder().encodeToString(new byte[32])));
        new PrivateRecords(db,json,tx,key);
        assertEquals(token,db.queryForObject("select private_payload from snapshot",String.class));
    }

    @Test void incorrectLegacyMfaKeyStopsMigrationWithoutChangingPrivateData() throws Exception {
        seed();
        var original = new Authenticator(key,false);
        db.update("update account set mfa_secret=? where id=1",original.encrypt(1,original.newSecret()));
        assertThrows(IllegalStateException.class,()->new PrivateRecords(db,json,tx,Base64.getEncoder().encodeToString(new byte[32])));
        assertEquals("Private savings",db.queryForObject("select name from portfolio",String.class));
        assertEquals(0,db.queryForObject("select count(*) from vault_check",Integer.class));
        new PrivateRecords(db,json,tx,key);
        assertEquals(1,db.queryForObject("select count(*) from holding where private_data is not null",Integer.class));
    }

    @Test void safeWebhookRetriesWithoutContactingAnExternalService() {
        seed();
        assertThrows(IllegalStateException.class,()->new SecurityAlerts(db,tx,json,"http://example.invalid/alerts","test"));
        var requests=new ArrayList<HttpRequest>();
        var alerts=new SecurityAlerts(db,tx,json,"https://example.invalid/alerts","test") {
            @Override int transmit(HttpRequest r) {requests.add(r);return requests.size()==1?503:204;}
        };
        alerts.record(1,"Signed in");
        alerts.record(1,"Failed sign-in");
        alerts.deliver();
        alerts.deliver();
        assertEquals(1,requests.size());
        assertEquals("Bearer test",requests.getFirst().headers().firstValue("Authorization").orElseThrow());
        db.update("update alert_delivery set next_attempt=current_timestamp");
        alerts.deliver();
        alerts.deliver();
        assertEquals(2,requests.size());
        assertEquals(requests.getFirst().headers().firstValue("Idempotency-Key"),requests.getLast().headers().firstValue("Idempotency-Key"));
        assertEquals(1,db.queryForObject("select count(*) from alert_delivery where delivered_at is not null",Integer.class));
    }
}
