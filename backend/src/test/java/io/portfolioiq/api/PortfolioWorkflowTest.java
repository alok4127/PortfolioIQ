package io.portfolioiq.api;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.mock.web.MockHttpSession;
import org.springframework.test.web.servlet.MockMvc;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest(properties = {
    "spring.datasource.url=jdbc:h2:mem:workflow;MODE=PostgreSQL;DATABASE_TO_LOWER=TRUE;NON_KEYWORDS=DAY",
    "ALPHA_VANTAGE_API_KEY="
})
@org.springframework.test.context.TestExecutionListeners(org.springframework.test.context.support.DependencyInjectionTestExecutionListener.class)
@AutoConfigureMockMvc
class PortfolioWorkflowTest {
    @Autowired MockMvc mvc;
    @Autowired ObjectMapper mapper;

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
    }
}

