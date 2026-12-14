package io.portfolioiq;

import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

class LogMaskTest {
    @Test void masksQuotedCredentialsAndExceptionMessages() {
        String lines = "test\n{\"password\":\"a\\\"hidden tail\"}\nAuthorization: Bearer hidden\n" +
            "Caused by: api_key='a\\'hidden'\njdbc:postgresql://user:" + "hidden@db/service\n" +
            "PORTFOLIO_ALERT_TOKEN=hidden\nCookie: JSESSIONID=hidden\nsafe";
        String result = new LogMask().transform(null, lines);
        assertFalse(result.contains("hidden"));
        assertTrue(result.startsWith("test\n"));
        assertTrue(result.endsWith("\nsafe"));
        assertTrue(result.contains("[redacted]@db/service"));
    }
}
