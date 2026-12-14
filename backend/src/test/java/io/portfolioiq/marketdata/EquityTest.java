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

    @Test void partialAndOutOfOrderResponsesKeepLastKnownTrades() throws Exception {
        var json = new ObjectMapper();
        var now = Instant.parse("2026-12-10T15:00:00Z");
        var initial = StockQuotes.parse(json.readTree("""
            {"trades":{"AAPL":{"p":210,"t":"2026-12-10T14:59:55Z"},
                       "IBM":{"p":150,"t":"2026-12-10T14:59:55Z"}}}
            """), now);
        var update = StockQuotes.parse(json.readTree("""
            {"trades":{"AAPL":{"p":200,"t":"2026-12-10T14:58:55Z"},
                       "SPY":{"p":600,"t":"2026-12-10T14:59:59Z"}}}
            """), now);
        var result = StockQuotes.merge(initial, update);
        assertEquals(3, result.trades().size());
        assertFalse(result.trades().getFirst().cached());
        assertEquals(210, result.trades().get(1).price().intValueExact());
        assertTrue(result.trades().get(1).cached());
        assertTrue(result.trades().getLast().cached());
        assertFalse(StockQuotes.merge(result, initial).trades().get(1).cached());
    }
}
