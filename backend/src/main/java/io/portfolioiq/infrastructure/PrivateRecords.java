package io.portfolioiq.infrastructure;

import com.fasterxml.jackson.databind.ObjectMapper;
import java.math.BigDecimal;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.security.*;
import java.time.LocalDate;
import java.util.*;
import javax.crypto.*;
import javax.crypto.spec.*;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.sql.init.dependency.DependsOnDatabaseInitialization;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionTemplate;

@Component
@DependsOnDatabaseInitialization
public class PrivateRecords {
    private final JdbcTemplate db;
    private final ObjectMapper json;
    private final SecretKeySpec encryption, index;
    private final SecureRandom random = new SecureRandom();
    public record Holding(String symbol, BigDecimal quantity, BigDecimal cost, LocalDate date) {}
    public record Trade(String symbol, String side, BigDecimal quantity, BigDecimal unit_price,
                        BigDecimal fee, LocalDate trade_date) {}

    public PrivateRecords(JdbcTemplate db, ObjectMapper json, TransactionTemplate tx,
                          @Value("${PORTFOLIO_SECURITY_KEY:}") String encoded) throws Exception {
        this.db = db;
        this.json = json;
        byte[] master = Base64.getDecoder().decode(encoded);
        if (master.length != 32) throw new IllegalStateException("A persistent 32-byte PORTFOLIO_SECURITY_KEY is required");
        var derive = Mac.getInstance("HmacSHA256");
        derive.init(new SecretKeySpec(master, "HmacSHA256"));
        encryption = new SecretKeySpec(derive.doFinal(bytes("PortfolioIQ/records/v1")), "AES");
        index = new SecretKeySpec(derive.doFinal(bytes("PortfolioIQ/index/v1")), "HmacSHA256");
        try {
            tx.executeWithoutResult(status -> migrate(master));
        } finally {
            Arrays.fill(master, (byte)0);
        }
    }

    private static byte[] bytes(String value) { return value.getBytes(StandardCharsets.UTF_8); }

    public String tag(long portfolio, String symbol) {
        try {
            var mac = Mac.getInstance("HmacSHA256");
            mac.init(index);
            return HexFormat.of().formatHex(mac.doFinal(bytes(portfolio + ":" + symbol)));
        } catch (GeneralSecurityException error) { throw new IllegalStateException(error); }
    }

    public String seal(String context, Object value) {
        try {
            byte[] iv = new byte[12];
            random.nextBytes(iv);
            var cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.ENCRYPT_MODE, encryption, new GCMParameterSpec(128, iv));
            cipher.updateAAD(bytes(context));
            byte[] data = cipher.doFinal(json.writeValueAsBytes(value));
            return Base64.getEncoder().encodeToString(ByteBuffer.allocate(iv.length + data.length).put(iv).put(data).array());
        } catch (Exception error) { throw new IllegalStateException("Cannot protect private record", error); }
    }

    public <T> T open(String context, Object token, Class<T> type) {
        try {
            byte[] data = Base64.getDecoder().decode((String)token);
            var cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.DECRYPT_MODE, encryption, new GCMParameterSpec(128, data, 0, 12));
            cipher.updateAAD(bytes(context));
            return json.readValue(cipher.doFinal(data, 12, data.length - 12), type);
        } catch (Exception error) { throw new IllegalStateException("Private record authentication failed. Check the original key."); }
    }

    public Map<String,Object> portfolio(Map<String,Object> row) {
        Object token = row.remove("private_name");
        if (row.get("owner_id") != null)
            row.put("name", open("name:" + row.get("owner_id") + ":" + row.get("id"), token, String.class));
        return row;
    }

    public void name(long owner, long id, String name) {
        db.update("update portfolio set name='Private', private_name=? where id=? and owner_id=?",
                seal("name:" + owner + ":" + id, name), id, owner);
    }

    public Holding holding(Map<String,Object> row) {
        if (row.get("private_data") != null)
            return open("holding:" + row.get("portfolio_id") + ":" + row.get("symbol_tag"), row.get("private_data"), Holding.class);
        var date = (java.sql.Date)row.get("trade_date");
        return new Holding((String)row.get("symbol"), (BigDecimal)row.get("quantity"),
                (BigDecimal)row.get("average_cost"), date == null ? null : date.toLocalDate());
    }

    public void save(long pid, Long id, Holding h) {
        String tag = tag(pid, h.symbol());
        String payload = seal("holding:" + pid + ":" + tag, h);
        if (id == null) {
            db.update("insert into holding(portfolio_id,symbol_tag,private_data) values(?,?,?)", pid, tag, payload);
        } else if (db.update("update holding set symbol=null,quantity=null,average_cost=null,trade_date=null,symbol_tag=?,private_data=? where id=? and portfolio_id=?",
                tag, payload, id, pid) != 1) throw new IllegalStateException("Position no longer available");
    }

    public List<Map<String,Object>> trades(long pid) {
        var rows = db.queryForList("select * from trade_record where portfolio_id=? order by id desc", pid);
        for (var row : rows) {
            var trade = open("trade:" + pid + ":" + row.get("request_id"), row.remove("private_data"), Trade.class);
            row.put("symbol", trade.symbol());
            row.put("side", trade.side());
            row.put("quantity", trade.quantity());
            row.put("unit_price", trade.unit_price());
            row.put("fee", trade.fee());
            row.put("trade_date", trade.trade_date());
        }
        return rows;
    }

    // Runs after Flyway and before the API is available. Transactions preserve legacy rows on failure.
    private void migrate(byte[] master) {
        var proofs = db.queryForList("select proof from vault_check where id=1", String.class);
        if (proofs.isEmpty()) {
            for (var account : db.queryForList("select id,mfa_secret from account where mfa_secret is not null"))
                io.portfolioiq.api.Authenticator.verifyLegacyKey(master,((Number)account.get("id")).longValue(),(String)account.get("mfa_secret"));
            if (db.queryForObject("select count(*) from portfolio where private_name is not null", Long.class) != 0)
                throw new IllegalStateException("Missing encryption verification record");
            db.update("insert into vault_check(id,proof) values(1,?)", seal("check", "PortfolioIQ"));
        } else if (!"PortfolioIQ".equals(open("check", proofs.getFirst(), String.class))) {
            throw new IllegalStateException("Wrong encryption key");
        }
        for (var p : db.queryForList("select id,owner_id,name from portfolio where owner_id is not null and private_name is null for update")) {
            long pid = ((Number)p.get("id")).longValue();
            name(((Number)p.get("owner_id")).longValue(), pid, (String)p.get("name"));
            for (var row : db.queryForList("select * from holding where portfolio_id=?", pid))
                save(pid, ((Number)row.get("id")).longValue(), holding(row));
            for (var row : db.queryForList("select * from trade_record where portfolio_id=?", pid)) {
                var trade = new Trade((String)row.get("symbol"), (String)row.get("side"), (BigDecimal)row.get("quantity"),
                        (BigDecimal)row.get("unit_price"), (BigDecimal)row.get("fee"), ((java.sql.Date)row.get("trade_date")).toLocalDate());
                db.update("update trade_record set symbol=null,side=null,quantity=null,unit_price=null,fee=null,trade_date=null,private_data=? where id=?",
                        seal("trade:" + pid + ":" + row.get("request_id"), trade), row.get("id"));
            }
            for (var row : db.queryForList("select id,detail,event from audit_log where portfolio_id=?", pid))
                db.update("update audit_log set detail='Private',private_detail=? where id=?",
                        seal("audit:" + pid + ":" + row.get("event"), row.get("detail")), row.get("id"));
            for (var row : db.queryForList("select id,payload,fingerprint from snapshot where portfolio_id=?", pid))
                db.update("update snapshot set payload='{}',private_payload=? where id=?",
                        seal("snapshot:" + pid + ":" + row.get("fingerprint"), row.get("payload")), row.get("id"));
        }
    }
}
