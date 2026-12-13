package io.portfolioiq;
import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.scheduling.annotation.EnableScheduling;
@SpringBootApplication @EnableScheduling
public class PortfolioApplication {
    public static void main(String[] args) {
        org.h2.store.fs.FilePath.register(new WorkspacePath());
        SpringApplication.run(PortfolioApplication.class, args);
    }
}
