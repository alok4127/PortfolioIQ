package io.portfolioiq.api;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.http.ResponseEntity;
import org.springframework.dao.DataAccessException;
import java.util.Map;

@RestController
class Readiness {
    private final JdbcTemplate db;
    private final TransactionTemplate transaction;
    private final java.util.concurrent.atomic.AtomicBoolean unhealthy = new java.util.concurrent.atomic.AtomicBoolean();
    private static final org.slf4j.Logger LOG = org.slf4j.LoggerFactory.getLogger(Readiness.class);

    Readiness(JdbcTemplate db, TransactionTemplate transaction) {
        this.db = db;
        this.transaction = transaction;
    }

    @GetMapping("/api/health")
    ResponseEntity<Map<String, String>> health() {
        try {
            boolean writable = Boolean.TRUE.equals(transaction.execute(status -> {
                int rows = db.update("update readiness_probe set checked = 1 - checked where id = 1");
                status.setRollbackOnly();
                return rows == 1;
            }));
            if (writable) {
                if (unhealthy.getAndSet(false)) LOG.info("Database write readiness recovered");
                return ResponseEntity.ok(Map.of("status", "UP"));
            }
        } catch (DataAccessException | org.springframework.transaction.TransactionException unavailable) {
            if (!unhealthy.getAndSet(true)) {
                Throwable root = unavailable.getCause();
                while (root != null && root.getCause() != null && root.getCause() != root) root = root.getCause();
                String sqlState = root instanceof java.sql.SQLException sql ? sql.getSQLState() : "unknown";
                LOG.warn("Database write readiness failed; SQLState {}", sqlState);
            }
        }
        return ResponseEntity.status(503).body(Map.of("status", "DOWN", "message", "Database write unavailable"));
    }
}
