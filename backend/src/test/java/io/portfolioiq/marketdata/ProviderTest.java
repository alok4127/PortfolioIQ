package io.portfolioiq.marketdata;
import org.junit.jupiter.api.Test;
import com.fasterxml.jackson.databind.ObjectMapper;
import static org.junit.jupiter.api.Assertions.*;
class ProviderTest {
 final ObjectMapper mapper=new ObjectMapper();
 @Test void rejectsQuotaAndMissingSeries()throws Exception{assertThrows(IllegalStateException.class,()->AlphaVantage.decode(mapper.readTree("{\"Note\":\"quota\"}"),"IBM"));assertThrows(IllegalStateException.class,()->AlphaVantage.decode(mapper.readTree("{}"),"IBM"));}
 @Test void normalizesPrice()throws Exception{var v=AlphaVantage.decode(mapper.readTree("{\"Meta Data\":{\"2. Symbol\":\"IBM\"},\"Time Series (Daily)\":{\"2025-01-02\":{\"4. close\":\"42.75\"}}}"),"IBM");assertEquals("42.75",v.values().iterator().next().toPlainString());}
}