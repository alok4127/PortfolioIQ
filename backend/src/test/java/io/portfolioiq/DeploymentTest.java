package io.portfolioiq;

import org.junit.jupiter.api.Test;
import org.springframework.mock.env.MockEnvironment;
import static org.junit.jupiter.api.Assertions.assertThrows;

class DeploymentTest {
    @Test void productionRejectsInsecureOverrides() {
        var env = new MockEnvironment();
        PortfolioApplication.validateDeployment(env);
        env.setActiveProfiles("production");
        assertThrows(IllegalStateException.class, () -> PortfolioApplication.validateDeployment(env));
        env.withProperty("spring.datasource.url","jdbc:postgresql://db/portfolioiq")
           .withProperty("PORTFOLIO_ORIGIN","https://app.example.org")
           .withProperty("PORTFOLIO_SECURITY_KEY","fixture")
           .withProperty("COOKIE_SECURE","true")
           .withProperty("server.servlet.session.cookie.secure","true")
           .withProperty("PORTFOLIO_REQUIRE_MFA","true");
        PortfolioApplication.validateDeployment(env);
        for (String property : new String[]{"COOKIE_SECURE","server.servlet.session.cookie.secure","PORTFOLIO_REQUIRE_MFA"}) {
            env.setProperty(property,"false");
            assertThrows(IllegalStateException.class, () -> PortfolioApplication.validateDeployment(env));
            env.setProperty(property,"true");
        }
        env.setProperty("server.ssl.enabled","true");
        for (String protocols : new String[]{"","TLSv1.1,TLSv1.2","SSLv3"}) {
            env.setProperty("server.ssl.enabled-protocols",protocols);
            assertThrows(IllegalStateException.class, () -> PortfolioApplication.validateDeployment(env));
        }
        env.setProperty("server.ssl.enabled-protocols","TLSv1.2,TLSv1.3");
        PortfolioApplication.validateDeployment(env);
    }
}
