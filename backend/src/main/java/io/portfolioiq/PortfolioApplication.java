package io.portfolioiq;
import java.util.Set;
import org.springframework.core.env.Environment;
import org.springframework.core.env.Profiles;
import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.scheduling.annotation.EnableScheduling;
@SpringBootApplication @EnableScheduling
public class PortfolioApplication {
    public static void main(String[] args) {
        org.h2.store.fs.FilePath.register(new WorkspacePath());
        var app = new SpringApplication(PortfolioApplication.class);
        app.addInitializers(context -> validateDeployment(context.getEnvironment()));
        app.run(args);
    }

    static void validateDeployment(Environment env) {
        if (!env.acceptsProfiles(Profiles.of("production"))) return;
        if (!env.getProperty("spring.datasource.url", "").startsWith("jdbc:postgresql:") ||
                !env.getProperty("PORTFOLIO_ORIGIN", "").startsWith("https://") ||
                !env.getProperty("COOKIE_SECURE", Boolean.class, false) ||
                !env.getProperty("server.servlet.session.cookie.secure", Boolean.class, false) ||
                !env.getProperty("PORTFOLIO_REQUIRE_MFA", Boolean.class, false) ||
                env.getProperty("PORTFOLIO_SECURITY_KEY", "").isBlank()) {
            throw new IllegalStateException("Production requires PostgreSQL, HTTPS origin, secure cookies, MFA and a persistent key");
        }
        if (env.getProperty("server.ssl.enabled", Boolean.class, false)) {
            var protocols = env.getProperty("server.ssl.enabled-protocols", String[].class, new String[0]);
            if (protocols.length == 0 || !Set.of("TLSv1.2", "TLSv1.3").containsAll(java.util.List.of(protocols)))
                throw new IllegalStateException("Production embedded TLS requires explicit TLSv1.2 or TLSv1.3 protocols");
        }
    }
}
