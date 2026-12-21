package io.portfolioiq;
import java.util.Set;
import org.springframework.core.env.Environment;
import org.springframework.core.env.Profiles;
import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.scheduling.annotation.EnableScheduling;
@SpringBootApplication @EnableScheduling
public class PortfolioApplication {
    public static void main(String[] args) throws Exception {
        org.h2.store.fs.FilePath.register(new WorkspacePath());
        if (args.length > 0 && args[0].equals("--restore-local")) {
            if (args.length != 3) throw new IllegalArgumentException("Expected archive and new destination directory");
            var key = System.getenv("PORTFOLIO_SECURITY_KEY");
            if (key == null || key.isBlank())
                key = java.nio.file.Files.readString(java.nio.file.Path.of("data","security.key")).trim();
            io.portfolioiq.infrastructure.LocalBackup.restore(java.nio.file.Path.of(args[1]), key, java.nio.file.Path.of(args[2]));
            System.out.println("Restored into a separate directory and verified a database write.");
            return;
        }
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
