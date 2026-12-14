package io.portfolioiq;

import ch.qos.logback.classic.spi.ILoggingEvent;
import ch.qos.logback.core.pattern.CompositeConverter;
import java.util.regex.Pattern;

public final class LogMask extends CompositeConverter<ILoggingEvent> {
    // Mask the entire value line, including escaped quotes and trailing fields.
    private static final Pattern FIELD = Pattern.compile(
        "(?i)(\\b(?:[\\w-]*?(?:password|passwd|secret|token|api[_-]?key|security[_-]?key)|authorization|cookie|set-cookie|otp|recovery[_-]?code)\\b[\"']?\\h*[:=]\\s*)[^\\r\\n]*");
    private static final Pattern USER_INFO = Pattern.compile("(://)[^/@\\s]+:[^/@\\s]+@");

    @Override protected String transform(ILoggingEvent event, String message) {
        return USER_INFO.matcher(FIELD.matcher(message).replaceAll("$1[redacted]")).replaceAll("$1[redacted]@");
    }
}
