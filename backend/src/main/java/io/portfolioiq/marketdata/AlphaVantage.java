package io.portfolioiq.marketdata;
import com.fasterxml.jackson.databind.*;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;
import java.math.*;
import java.net.URI;
import java.net.URLEncoder;
import java.net.http.*;
import java.nio.charset.StandardCharsets;
import java.time.*;
import java.util.*;
@Component class AlphaVantage implements DailyProvider {
 final String key;final ObjectMapper mapper;
 final HttpClient client=HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(5)).build();
 AlphaVantage(@Value("${ALPHA_VANTAGE_API_KEY:}")String key,ObjectMapper mapper){this.key=key;this.mapper=mapper;}
 boolean configured(){return !key.isBlank();}
 public SortedMap<LocalDate,BigDecimal> load(String symbol)throws Exception{
  var uri=URI.create("https://www.alphavantage.co/query?function=TIME_SERIES_DAILY&outputsize=compact&symbol="+symbol+"&apikey="+URLEncoder.encode(key,StandardCharsets.UTF_8));
  var res=client.send(HttpRequest.newBuilder(uri).timeout(Duration.ofSeconds(12)).build(),HttpResponse.BodyHandlers.ofString());
  if(res.statusCode()==429)throw new IllegalStateException("Provider rate limit");if(res.statusCode()!=200)throw new java.io.IOException("Provider HTTP error");return decode(mapper.readTree(res.body()),symbol);
 }
 static SortedMap<LocalDate,BigDecimal> decode(JsonNode body,String symbol){
  if(body.has("Information")||body.has("Note"))throw new IllegalStateException("Provider quota or entitlement limit");
  if(!symbol.equals(body.path("Meta Data").path("2. Symbol").asText()))throw new IllegalStateException("Unexpected provider symbol");
  var series=body.path("Time Series (Daily)");if(!series.isObject()||series.isEmpty())throw new IllegalStateException("Missing daily prices");var result=new TreeMap<LocalDate,BigDecimal>();
  series.fields().forEachRemaining(e->{var day=LocalDate.parse(e.getKey());var p=new BigDecimal(e.getValue().path("4. close").asText());if(p.signum()<=0||p.precision()>20||p.scale()>8||day.isAfter(LocalDate.now(ZoneOffset.UTC)))throw new IllegalArgumentException("Invalid observation");result.put(day,p);});return result;
 }
}
