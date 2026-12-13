package io.portfolioiq.api;

import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.mock.web.MockHttpSession;
import org.springframework.test.web.servlet.MockMvc;
import java.time.Instant;
import java.util.Map;
import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest(properties = {
    "spring.datasource.url=jdbc:h2:mem:strict;MODE=PostgreSQL;DATABASE_TO_LOWER=TRUE;NON_KEYWORDS=DAY",
    "PORTFOLIO_REQUIRE_MFA=true",
    "PORTFOLIO_SECURITY_KEY=AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=",
    "ALPHA_VANTAGE_API_KEY="
})
@AutoConfigureMockMvc
@org.springframework.test.context.TestExecutionListeners(org.springframework.test.context.support.DependencyInjectionTestExecutionListener.class)
class StrictAuthTest {
    @Autowired MockMvc mvc;
    @Autowired ObjectMapper mapper;
    @Autowired org.springframework.jdbc.core.JdbcTemplate db;

    @Test void enrollmentBeforePrivateAccessAndWriteReadiness() throws Exception {
        String password = "strict-test-password";
        var register = mvc.perform(post("/api/session/register").header("X-PortfolioIQ","1")
                .contentType("application/json").content(mapper.writeValueAsBytes(Map.of("username","strictuser","password",password))))
                .andExpect(status().isOk()).andReturn();
        var state = mapper.readTree(register.getResponse().getContentAsByteArray());
        assertTrue(state.get("enrollmentRequired").asBoolean());
        assertFalse(state.get("signedIn").asBoolean());
        var session = (MockHttpSession)register.getRequest().getSession(false);
        String config = "{\"name\":\"Private\",\"currency\":\"USD\",\"benchmark\":\"IQ100\"}";
        mvc.perform(post("/api/portfolios").session(session).header("X-PortfolioIQ","1")
                .contentType("application/json").content(config)).andExpect(status().isUnauthorized());
        var setup = mvc.perform(post("/api/session/mfa/setup").session(session).header("X-PortfolioIQ","1")
                .contentType("application/json").content(mapper.writeValueAsBytes(Map.of("password",password))))
                .andExpect(status().isOk()).andReturn();
        String secret = mapper.readTree(setup.getResponse().getContentAsByteArray()).get("secret").asText();
        String code = Authenticator.code(secret,Instant.now().getEpochSecond()/30);
        var verified = mvc.perform(post("/api/session/mfa/confirm").session(session).header("X-PortfolioIQ","1")
                .contentType("application/json").content(mapper.writeValueAsBytes(Map.of("code",code))))
                .andExpect(status().isOk()).andReturn();
        var authorized = (MockHttpSession)verified.getRequest().getSession(false);
        mvc.perform(post("/api/portfolios").session(authorized).header("X-PortfolioIQ","1")
                .contentType("application/json").content(config)).andExpect(status().isOk());
        db.update("delete from readiness_probe where id=1");
        try { mvc.perform(get("/api/health")).andExpect(status().isServiceUnavailable()); }
        finally { db.update("insert into readiness_probe(id,checked) values(1,0)"); }
        mvc.perform(get("/api/health")).andExpect(status().isOk());
    }
}
