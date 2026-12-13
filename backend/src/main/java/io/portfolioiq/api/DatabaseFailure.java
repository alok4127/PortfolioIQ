package io.portfolioiq.api;

import org.springframework.dao.DataAccessException;
import org.springframework.transaction.TransactionException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.http.ResponseEntity;
import java.util.Map;

@RestControllerAdvice
class DatabaseFailure {
    @ExceptionHandler({DataAccessException.class, TransactionException.class})
    ResponseEntity<Map<String, String>> unavailable(Exception failure) {
        return ResponseEntity.status(503).body(Map.of(
            "message", "The database is unavailable or cannot accept changes. Try again after service recovery."
        ));
    }
}
