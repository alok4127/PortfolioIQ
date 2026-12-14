package io.portfolioiq.api;

import java.util.Map;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.server.ResponseStatusException;

@RestControllerAdvice
class RequestFailure {
    // Only expose deliberate client-facing errors. Suppress unexpected exception details.
    @ExceptionHandler(ResponseStatusException.class)
    ResponseEntity<Map<String, String>> rejected(ResponseStatusException failure) {
        String message = failure.getStatusCode().is4xxClientError() && failure.getReason() != null
                ? failure.getReason() : "Request unavailable. Please try again.";
        return ResponseEntity.status(failure.getStatusCode()).headers(failure.getHeaders())
                .body(Map.of("message", message));
    }
}
