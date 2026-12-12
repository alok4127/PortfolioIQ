package io.portfolioiq.application;
import java.math.BigDecimal;
import java.time.*;
import java.util.*;
public record HoldingInput(String symbol,String quantity,String average_cost,String trade_date){
 public record Valid(String symbol,BigDecimal quantity,BigDecimal cost,LocalDate date){}
 static BigDecimal decimal(String s){if(s==null||!s.matches("[0-9]{1,12}(\\.[0-9]{1,6})?"))throw new IllegalArgumentException("Use up to 12 integer and 6 decimal digits");return new BigDecimal(s);}
 public Valid validate(Map<String,Object> instrument,String currency,String benchmark){
  if(instrument==null||List.of("Index","FX").contains(instrument.get("kind")))throw new IllegalArgumentException("Unknown or unsupported holding symbol");
  boolean model=benchmark.equals("IQ100");
  if(!instrument.get("kind").equals("Cash")&&(model!=instrument.get("source").equals("Teaching fixture")))throw new IllegalArgumentException("Symbol belongs to a different market data source");
  if(!model&&!currency.equals(instrument.get("currency")))throw new IllegalArgumentException("Provider portfolios support USD only");
  var q=decimal(quantity);if(q.signum()==0)throw new IllegalArgumentException("Quantity must be positive");
  var c=average_cost==null||average_cost.isBlank()?null:decimal(average_cost);
  if(instrument.get("kind").equals("Cash")){if(c!=null&&c.compareTo(BigDecimal.ONE)!=0)throw new IllegalArgumentException("Cash has unit cost 1");c=BigDecimal.ONE;}
  LocalDate d=null;if(trade_date!=null&&!trade_date.isBlank()){try{d=LocalDate.parse(trade_date);}catch(Exception e){throw new IllegalArgumentException("Use a valid YYYY-MM-DD trade date");}if(d.isAfter(LocalDate.now(ZoneOffset.UTC)))throw new IllegalArgumentException("Trade date cannot be in the future");}
  return new Valid((String)instrument.get("symbol"),q,c,d);
 }
}
