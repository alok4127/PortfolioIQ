package io.portfolioiq;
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
        SpringApplication.run(PortfolioApplication.class, args);
    }
}
