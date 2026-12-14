package io.portfolioiq.marketdata;

import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;
import java.math.BigDecimal;
import java.net.URI;
import java.net.http.*;
import java.time.*;
import java.util.*;

@RestController
class StockQuotes {
    record Trade(String symbol, BigDecimal price, Instant time, boolean cached) {}
    record Result(String status, List<Trade> trades) {}
    private static final List<String> SYMBOLS = List.of("SPY", "AAPL", "IBM", "MSFT");
    private final String key, secret;
    private final ObjectMapper mapper;
    private final HttpClient client = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(3)).build();
    private Instant nextFetch = Instant.MIN;
    private Result cached = new Result("Waiting", List.of());

    StockQuotes(@Value("${ALPACA_API_KEY:}") String key, @Value("${ALPACA_API_SECRET:}") String secret, ObjectMapper mapper) {
        this.key = key;
        this.secret = secret;
        this.mapper = mapper;
    }

    static Result parse(com.fasterxml.jackson.databind.JsonNode response, Instant now) {
        var rows=response.path("trades");
        if (!rows.isObject()) throw new IllegalArgumentException("Missing IEX trades");
        var trades=new ArrayList<Trade>();
        for (String symbol : SYMBOLS) {
            var row=rows.path(symbol);
            if (!row.path("p").isNumber() || row.get("p").decimalValue().signum()<=0) continue;
            try {
                Instant time=Instant.parse(row.path("t").asText());
                if (!time.isAfter(now.plusSeconds(5))) trades.add(new Trade(symbol,row.get("p").decimalValue(),time,false));
            } catch (java.time.format.DateTimeParseException ignored) { /* Skip an invalid observation. */ }
        }
        String status=trades.isEmpty()?"No valid IEX trades":trades.size()<SYMBOLS.size()?"Partial IEX coverage":"Latest reported IEX trades";
        return new Result(status,List.copyOf(trades));
    }

    // Preserve each symbol independently when the provider omits or regresses a trade.
    static Result merge(Result previous, Result update) {
        var merged = new LinkedHashMap<String, Trade>();
        for (Trade old : previous.trades()) {
            merged.put(old.symbol(), new Trade(old.symbol(), old.price(), old.time(), true));
        }
        for (Trade trade : update.trades()) {
            var old = merged.get(trade.symbol());
            if (old == null || !trade.time().isBefore(old.time())) merged.put(trade.symbol(), trade);
        }
        var trades = SYMBOLS.stream().map(merged::get).filter(Objects::nonNull).toList();
        String status = trades.stream().anyMatch(Trade::cached) && !update.trades().isEmpty()
                ? "Partial IEX refresh · cached trades included" : update.status();
        return new Result(status, trades);
    }

    @GetMapping("/api/market-data/trades")
    synchronized Result latest() {
        if (key.isBlank() || secret.isBlank()) return new Result("IEX feed requires server credentials", List.of());
        if (Instant.now().isBefore(nextFetch)) return cached;
        var uri = URI.create("https://data.alpaca.markets/v2/stocks/trades/latest?feed=iex&symbols=" + String.join(",", SYMBOLS));
        try {
            var request = HttpRequest.newBuilder(uri).timeout(Duration.ofSeconds(5))
                    .header("APCA-API-KEY-ID", key).header("APCA-API-SECRET-KEY", secret).build();
            var response = client.send(request, HttpResponse.BodyHandlers.ofString());
            if (response.statusCode() != 200) throw new java.io.IOException();
            cached = merge(cached, parse(mapper.readTree(response.body()), Instant.now()));
        } catch (Exception e) {
            if (e instanceof InterruptedException) Thread.currentThread().interrupt();
            cached = merge(cached, new Result("Refresh unavailable", List.of()));
        }
        nextFetch = Instant.now().plusSeconds(15);
        return cached;
    }
}
