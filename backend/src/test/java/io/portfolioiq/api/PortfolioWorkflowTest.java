package io.portfolioiq.api;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.mock.web.MockHttpSession;
import org.springframework.test.web.servlet.MockMvc;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest(properties = {
    "spring.datasource.url=jdbc:h2:mem:workflow;MODE=PostgreSQL;DATABASE_TO_LOWER=TRUE;NON_KEYWORDS=DAY",
    "ALPHA_VANTAGE_API_KEY=",
    "PORTFOLIO_SECURITY_KEY=AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA="
})
@org.springframework.test.context.TestExecutionListeners(org.springframework.test.context.support.DependencyInjectionTestExecutionListener.class)
@AutoConfigureMockMvc
class PortfolioWorkflowTest {
    @Autowired MockMvc mvc;
    @Autowired ObjectMapper mapper;
    @Autowired org.springframework.jdbc.core.JdbcTemplate db;

    private JsonNode write(MockHttpSession session, String path, Object body) throws Exception {
        var response = mvc.perform(post(path).session(session).header("X-PortfolioIQ", "1")
                .contentType("application/json").content(mapper.writeValueAsBytes(body)))
                .andExpect(status().isOk()).andReturn().getResponse();
        return mapper.readTree(response.getContentAsByteArray());
    }

    private JsonNode read(MockHttpSession session, String path) throws Exception {
        var response = mvc.perform(get(path).session(session)).andExpect(status().isOk())
                .andReturn().getResponse();
        return mapper.readTree(response.getContentAsByteArray());
    }

    @Test void privatePortfolioFromImportToExport() throws Exception {
        var registration = mvc.perform(post("/api/session/register").header("X-PortfolioIQ","1")
                .contentType("application/json").content("{\"username\":\"owner\",\"password\":\"local-test-password\"}"))
                .andExpect(status().isOk()).andReturn();
        var session = (MockHttpSession) registration.getRequest().getSession(false);
        var portfolio = write(session, "/api/portfolios", Map.of("name","Test portfolio","currency","USD","benchmark","IQ100"));
        String root = "/api/portfolios/" + portfolio.get("id");
        String csv = "symbol,quantity,average_cost\nCASH-USD,1000,1";
        assertFalse(write(session, root + "/imports", Map.of("csv",csv + "\nUNKNOWN,1,1","commit",true)).get("committed").asBoolean());
        assertTrue(read(session, root + "/valuation").get("holdings").isEmpty());
        assertFalse(write(session, root + "/imports", Map.of("csv",csv,"commit",false)).get("committed").asBoolean());
        assertTrue(write(session, root + "/imports", Map.of("csv",csv,"commit",true)).get("committed").asBoolean());
        assertTrue(write(session, root + "/imports", Map.of("csv",csv,"commit",true)).get("duplicate").asBoolean());
        assertEquals(1000, read(session,root + "/valuation").get("total").intValue());
        assertEquals(1, read(session,root + "/allocation").get("topFive").doubleValue());
        assertEquals(0, read(session,root + "/risk").at("/metrics/drawdown").doubleValue());
        assertTrue(read(session,root + "/performance").get("series").size() > 20);
        write(session,root + "/snapshots", Map.of());
        write(session,root + "/snapshots", Map.of());
        assertEquals(1,read(session,root + "/snapshots").size());
        var report = mvc.perform(get(root + "/report").session(session)).andExpect(status().isOk()).andReturn();
        assertTrue(report.getResponse().getContentAsString().contains("CASH-USD"));
        mvc.perform(get(root + "/report")).andExpect(status().isNotFound());
        long sid=read(session,root + "/snapshots").get(0).get("id").asLong();
        session.setAttribute("authenticatedAt", System.currentTimeMillis()-600000L);
        mvc.perform(get(root+"/snapshots/"+sid).session(session)).andExpect(status().isForbidden());
        write(session,"/api/session/reauth",Map.of("password","local-test-password"));
        assertEquals(1000,read(session,root+"/snapshots/"+sid).at("/valuation/total").intValue());
    }

    @Test void cursorHistoryRetainsOlderEntriesAndOwnerBoundaries() throws Exception {
        var registration=mvc.perform(post("/api/session/register").header("X-PortfolioIQ","1")
                .contentType("application/json").content(mapper.writeValueAsBytes(Map.of("username","history_user","password","history-test-password"))))
                .andExpect(status().isOk()).andReturn();
        var session=(MockHttpSession) registration.getRequest().getSession(false);
        var pid=write(session,"/api/portfolios",Map.of("name","Archive","currency","USD","benchmark","IQ100")).get("id").asLong();
        var root="/api/portfolios/"+pid;
        var owner=db.queryForObject("select owner_id from portfolio where id=?",Long.class,pid);
        for(int i=0;i<155;i++){
            db.update("insert into account_event(account_id,event) values(?,?)",owner,"Login "+i);
            read(session,root);
        }
        for(String path:java.util.List.of(root+"/audit","/api/session/activity")){
            var first=read(session,path);
            assertEquals(100,first.size());
            var cursor=first.get(99).get("id").asLong();
            var older=read(session,path+"?before="+cursor);
            assertEquals(path.endsWith("audit")?57:56,older.size());
            for(var entry:older)assertTrue(entry.get("id").asLong()<cursor);
        }
        mvc.perform(get(root+"/audit")).andExpect(status().isNotFound());
        mvc.perform(get("/api/session/activity")).andExpect(status().isUnauthorized());
    }

    @Test void legacyPasswordMfaRecoveryAndSessionRevocation() throws Exception {
        byte[] salt = Authenticator.randomBytes(24);
        String password = "legacy-test-password";
        db.update("insert into account(username,salt,digest) values(?,?,?)",
                "legacy", java.util.Base64.getEncoder().encodeToString(salt), SessionApi.hash(password,salt,310000));
        var signedIn = mvc.perform(post("/api/session/login").header("X-PortfolioIQ","1")
                .contentType("application/json").content(mapper.writeValueAsBytes(Map.of("username","legacy","password",password))))
                .andExpect(status().isOk()).andReturn();
        var first = (MockHttpSession)signedIn.getRequest().getSession(false);
        assertEquals(600000, db.queryForObject("select password_iterations from account where username='legacy'",Integer.class));

        var otherLogin = mvc.perform(post("/api/session/login").header("X-PortfolioIQ","1")
                .contentType("application/json").content(mapper.writeValueAsBytes(Map.of("username","legacy","password",password))))
                .andExpect(status().isOk()).andReturn();
        var other = (MockHttpSession)otherLogin.getRequest().getSession(false);
        var devices = read(first, "/api/session/devices");
        assertEquals(2, devices.size());
        for (var device : devices) {
            if (!device.get("current").asBoolean()) {
                write(first, "/api/session/devices/" + device.get("id").asString() + "/revoke", Map.of());
                assertTrue(other.isInvalid());
            }
        }
        assertEquals(1, read(first, "/api/session/devices").size());
        other = (MockHttpSession)mvc.perform(post("/api/session/login").header("X-PortfolioIQ","1")
                .contentType("application/json").content(mapper.writeValueAsBytes(Map.of("username","legacy","password",password))))
                .andExpect(status().isOk()).andReturn().getRequest().getSession(false);
        var secret = write(first,"/api/session/mfa/setup",Map.of("password",password)).get("secret").asString();
        String code = Authenticator.code(secret,java.time.Instant.now().getEpochSecond()/30);
        var confirm = mvc.perform(post("/api/session/mfa/confirm").session(first).header("X-PortfolioIQ","1")
                .contentType("application/json").content(mapper.writeValueAsBytes(Map.of("code",code))))
                .andExpect(status().isOk()).andReturn();
        var codes = mapper.readTree(confirm.getResponse().getContentAsByteArray()).get("recoveryCodes");
        assertEquals(8,codes.size());
        assertNotEquals(secret,db.queryForObject("select mfa_secret from account where username='legacy'",String.class));
        assertFalse(read(other,"/api/session").get("signedIn").asBoolean());

        var login = Map.of("username","legacy","password",password);
        mvc.perform(post("/api/session/login").header("X-PortfolioIQ","1")
                .contentType("application/json").content(mapper.writeValueAsBytes(login))).andExpect(status().isUnauthorized());
        mvc.perform(post("/api/session/login").header("X-PortfolioIQ","1")
                .contentType("application/json").content(mapper.writeValueAsBytes(Map.of("username","legacy","password",password,"code",code))))
                .andExpect(status().isUnauthorized());
        var recovery = Map.of("username","legacy","password",password,"code",codes.get(0).asString());
        var recovered = mvc.perform(post("/api/session/login").header("X-PortfolioIQ","1")
                .contentType("application/json").content(mapper.writeValueAsBytes(recovery))).andExpect(status().isOk()).andReturn();
        var session = (MockHttpSession)recovered.getRequest().getSession(false);
        assertTrue(read(session, "/api/session").get("securityAlert").asLong() > 0);
        mvc.perform(post("/api/session/login").header("X-PortfolioIQ","1")
                .contentType("application/json").content(mapper.writeValueAsBytes(recovery))).andExpect(status().isUnauthorized());
        var portfolio = write(session,"/api/portfolios",Map.of("name","Private","currency","USD","benchmark","IQ100"));
        session.setAttribute("authenticatedAt",System.currentTimeMillis()-600000L);
        mvc.perform(get("/api/portfolios/"+portfolio.get("id")+"/report").session(session)).andExpect(status().isForbidden());
        session.setAttribute("lastActivity",System.currentTimeMillis()-901000L);
        assertFalse(read(session,"/api/session").get("signedIn").asBoolean());
        assertEquals("UP",mapper.readTree(mvc.perform(get("/api/health")).andExpect(status().isOk()).andReturn().getResponse().getContentAsString()).get("status").asString());
    }


    @Test void spreadsheetCellsGuardTextButKeepNumericLosses() {
        assertEquals("\"' =1\n2\"", PortfolioApi.cell(" =1\n2"));
        assertEquals("\"'\uFEFF+1\"", PortfolioApi.cell("\uFEFF+1"));
        assertEquals("\"-12\"", PortfolioApi.cell(-12));
        assertEquals("\"a\"\"b\"", PortfolioApi.cell("a\"b"));
    }

    @Test
    @org.springframework.transaction.annotation.Transactional
    void valuationCoverageAndPeriodBoundaries() throws Exception {
        var registration = mvc.perform(post("/api/session/register").header("X-PortfolioIQ","1")
                .contentType("application/json").content(mapper.writeValueAsBytes(
                    Map.of("username","pricing_test","password","local-test-password"))))
                .andExpect(status().isOk()).andReturn();
        var session = (MockHttpSession) registration.getRequest().getSession(false);
        String root = "/api/portfolios/" + write(session,"/api/portfolios",
                Map.of("name","Currency check","currency","INR","benchmark","IQ100")).get("id");
        assertTrue(read(session,root+"/valuation").get("total").isNull());
        for (String column : java.util.List.of("quantity", "unknown")) {
            mvc.perform(post(root+"/imports").session(session).header("X-PortfolioIQ","1")
                    .contentType("application/json").content(mapper.writeValueAsBytes(Map.of(
                        "csv","symbol,quantity\nARC,1","mapping",Map.of("average_cost",column),"commit",true))))
                    .andExpect(status().isBadRequest());
        }
        assertTrue(read(session,root+"/valuation").get("holdings").isEmpty());
        var dates = db.queryForList("select day from price where symbol='ARC' order by day desc",java.sql.Date.class);
        String acquired = dates.get(3).toString();
        write(session,root+"/holdings",Map.of("symbol","ARC","quantity","2","average_cost","10","trade_date",acquired));
        var view = read(session,root+"/valuation");
        assertEquals(acquired,view.at("/series/0/day").asString());
        var expected = db.queryForObject("select a.close*b.close*2 from price a join price b on a.day=b.day where a.symbol='ARC' and b.symbol='USDINR' and a.day=?",java.math.BigDecimal.class,dates.getFirst());
        var cost = db.queryForObject("select close*20 from price where symbol='USDINR' and day=?",java.math.BigDecimal.class,dates.get(3));
        assertEquals(expected.doubleValue(),view.get("total").asDouble(),1e-7);
        assertEquals(expected.subtract(cost).doubleValue(),view.get("pnl").asDouble(),1e-7);
        var period = read(session,root+"/performance?from="+dates.get(1));
        assertEquals(2,period.get("series").size());
        assertEquals(100,period.at("/series/0/benchmark").asDouble(),1e-8);
        assertEquals(period.at("/metrics/periodReturn").asDouble()-period.at("/metrics/benchmarkReturn").asDouble(),
                period.at("/metrics/excess").asDouble(),1e-12);
        db.update("delete from price where symbol='USDINR' and day=?",dates.getFirst());
        view=read(session,root+"/valuation");
        assertTrue(view.get("total").isNull());
        assertEquals(3,view.get("series").size());
        assertEquals("Incomplete",view.get("freshness").asString());

        String external="/api/portfolios/"+write(session,"/api/portfolios",
                Map.of("name","Missing data","currency","USD","benchmark","SPY")).get("id");
        write(session,external+"/holdings",Map.of("symbol","IBM","quantity","1"));
        assertTrue(read(session,external+"/valuation").get("total").isNull());
        db.update("insert into price(symbol,day,close) values('IBM',?,10)",java.time.LocalDate.now(java.time.ZoneOffset.UTC).minusDays(5));
        assertEquals("Stale",read(session,external+"/valuation").get("freshness").asString());
    }
}
