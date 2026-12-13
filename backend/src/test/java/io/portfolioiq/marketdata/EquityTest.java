package io.portfolioiq.marketdata;

import com.fasterxml.jackson.databind.ObjectMapper;
import java.time.Instant;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

class EquityTest {
    @Test void acceptsOnlyValidIexObservations() throws Exception {
        var json=new ObjectMapper();
        var now=Instant.parse("2026-12-10T15:00:00Z");
        var sample=json.readTree("""
            {"trades":{"SPY":{"p":640.25,"t":"2026-12-10T14:59:58.234567891Z"},
                       "IBM":{"p":-1,"t":"2026-12-10T14:59:59Z"},
                       "AAPL":{"p":202,"t":"not a timestamp"},
                       "MSFT":{"p":500,"t":"2027-01-01T00:00:00Z"}}}
            """);
        var result=StockQuotes.parse(sample,now);
        assertEquals("Partial IEX coverage",result.status());
        assertEquals(1,result.trades().size());
        assertEquals("640.25",result.trades().getFirst().price().toPlainString());
        assertEquals("SPY",result.trades().getFirst().symbol());
        assertThrows(IllegalArgumentException.class,()->StockQuotes.parse(json.readTree("{}"),now));
        assertTrue(new StockQuotes("","",json).latest().trades().isEmpty());
    }
}
