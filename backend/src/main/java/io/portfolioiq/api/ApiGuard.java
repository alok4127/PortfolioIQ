package io.portfolioiq.api;

import jakarta.servlet.*;
import jakarta.servlet.http.*;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.web.filter.OncePerRequestFilter;
import org.springframework.stereotype.Component;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.dao.DataAccessException;
import java.io.IOException;
import java.util.Set;

@Component
class ApiGuard extends OncePerRequestFilter {
    private final JdbcTemplate db;
    private final boolean secure;

    ApiGuard(JdbcTemplate db, @Value("${COOKIE_SECURE:false}") boolean secure) {
        this.db = db;
        this.secure = secure;
    }

    @Override
    protected void doFilterInternal(HttpServletRequest req, HttpServletResponse res, FilterChain chain) throws ServletException, IOException {
        res.setHeader("X-Content-Type-Options", "nosniff");
        res.setHeader("Referrer-Policy", "same-origin");
        res.setHeader("X-Frame-Options", "DENY");
        res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
        if (secure) res.setHeader("Strict-Transport-Security", "max-age=31536000");
        res.setHeader("Content-Security-Policy", "default-src 'self'; connect-src 'self' wss://ws-feed.exchange.coinbase.com; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'; object-src 'none'; base-uri 'self'; form-action 'self'");
        if (req.getRequestURI().startsWith("/api/")) {
            res.setHeader("Cache-Control", "no-store");
            if (!Set.of("GET","HEAD","OPTIONS").contains(req.getMethod()) && !"1".equals(req.getHeader("X-PortfolioIQ"))) {
                res.sendError(403); return;
            }
            if (req.getContentLengthLong() > 524288) { res.sendError(413); return; }
            var session = req.getSession(false);
            if (session != null) {
                Long id = SessionApi.owner(req);
                if (id == null) id = (Long)session.getAttribute("pendingOwner");
                if (id != null) {
                    try {
                        var versions = db.queryForList("select session_version from account where id=?", Long.class, id);
                        Object created = session.getAttribute("createdAt");
                        Object activity = session.getAttribute("lastActivity");
                        if (versions.isEmpty() || !versions.getFirst().equals(session.getAttribute("sessionVersion"))
                                || !(created instanceof Long start) || System.currentTimeMillis() - start > 28800000L
                                || !(activity instanceof Long last) || System.currentTimeMillis() - last > 900000L) session.invalidate();
                    } catch (DataAccessException unavailable) {
                        res.sendError(503, "Database unavailable"); return;
                    }
                }
            }
        }
        chain.doFilter(req, res);
    }
}
