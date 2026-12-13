package io.portfolioiq.analytics;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import java.math.*;
import java.time.*;
import java.util.*;
import static java.math.MathContext.DECIMAL128;
@Service public class Analytics {
 final JdbcTemplate db;
 final io.portfolioiq.infrastructure.PrivateRecords records;
 public Analytics(JdbcTemplate db,io.portfolioiq.infrastructure.PrivateRecords records){this.db=db;this.records=records;}
 public static BigDecimal value(BigDecimal quantity,BigDecimal price,BigDecimal fx){return quantity.multiply(price).multiply(fx);}
 record Lot(long id,String symbol,String name,String kind,String sector,String geography,String currency,String exchange,String source,BigDecimal quantity,BigDecimal cost,LocalDate acquired){}
 public record Position(long id,String symbol,String name,String kind,String sector,String geography,String currency,String exchange,String source,BigDecimal quantity,BigDecimal cost,LocalDate tradeDate,LocalDate asOf,BigDecimal price,BigDecimal value,BigDecimal pnl,Double weight,Double change){}
 public record View(List<Position> holdings,BigDecimal total,BigDecimal pricedSubtotal,BigDecimal pnl,Double dailyChange,Double topFive,LocalDate asOf,String source,String freshness,List<Statistics.Point> series,Statistics.Summary metrics){}
 private BigDecimal fx(String from,String to,LocalDate day,Map<String,NavigableMap<LocalDate,BigDecimal>> prices){
  if(from.equals(to))return BigDecimal.ONE;var rate=prices.get("USDINR").get(day);
  if(rate==null)return null;return from.equals("USD")?rate:BigDecimal.ONE.divide(rate,DECIMAL128);
 }
 public View calculate(Map<String,Object> p,LocalDate from,LocalDate to){
  String base=(String)p.get("currency"),benchmark=(String)p.get("benchmark");boolean fixture=benchmark.equals("IQ100");
  var instruments=new HashMap<String,Map<String,Object>>();
  for(var row:db.queryForList("select * from instrument"))instruments.put((String)row.get("symbol"),row);
  var lots=new ArrayList<Lot>();
  for(var row:db.queryForList("select * from holding where portfolio_id=? order by id",p.get("id"))){
   var h=records.holding(row);
   var i=instruments.get(h.symbol());
   lots.add(new Lot(((Number)row.get("id")).longValue(),h.symbol(),(String)i.get("name"),(String)i.get("kind"),
       (String)i.get("sector"),(String)i.get("geography"),(String)i.get("currency"),(String)i.get("exchange"),
       (String)i.get("source"),h.quantity(),h.cost(),h.date()));
  }
  var prices=new HashMap<String,NavigableMap<LocalDate,BigDecimal>>();
  for(var s:db.queryForList("select symbol from instrument",String.class))prices.put(s,new TreeMap<>());
  db.query("select symbol,day,close from price",rs->{prices.get(rs.getString(1)).put(rs.getObject(2,LocalDate.class),rs.getBigDecimal(3));});
  var bench=prices.get(benchmark);
  LocalDate today=LocalDate.now(ZoneOffset.UTC);
  List<Position> tmp=new ArrayList<>();BigDecimal subtotal=BigDecimal.ZERO,profit=BigDecimal.ZERO;boolean complete=!lots.isEmpty(),allCosts=complete;
  LocalDate asOf=null;
  for(var l:lots){
   boolean cash=l.kind.equals("Cash");var hist=prices.get(l.symbol);LocalDate date=cash?(fixture&&!bench.isEmpty()?bench.lastKey():today):hist.isEmpty()?null:hist.lastKey();
   BigDecimal price=cash?BigDecimal.ONE:date==null?null:hist.get(date);
   BigDecimal rate=date==null?null:fx(l.currency,base,date,prices);
   BigDecimal val=price==null||rate==null?null:value(l.quantity,price,rate);
   BigDecimal costFx=l.currency.equals(base)?BigDecimal.ONE:l.acquired==null?null:fx(l.currency,base,l.acquired,prices);
   BigDecimal pnl=l.cost==null||val==null||costFx==null?null:val.subtract(value(l.quantity,l.cost,costFx));
   if(val==null)complete=false;else subtotal=subtotal.add(val);
   if(pnl==null)allCosts=false;else profit=profit.add(pnl);
   if(date!=null&&(asOf==null||date.isBefore(asOf)))asOf=date;
   Double change=null;if(cash)change=0d;else if(hist.size()>1)change=price.doubleValue()/hist.lowerEntry(date).getValue().doubleValue()-1;
   tmp.add(new Position(l.id,l.symbol,l.name,l.kind,l.sector,l.geography,l.currency,l.exchange,l.source,l.quantity,l.cost,l.acquired,date,price,val,pnl,null,change));
  }
  List<Position> positions=new ArrayList<>();
  for(var h:tmp)positions.add(new Position(h.id,h.symbol,h.name,h.kind,h.sector,h.geography,h.currency,h.exchange,h.source,h.quantity,h.cost,h.tradeDate,h.asOf,h.price,h.value,h.pnl,complete?h.value.divide(subtotal,DECIMAL128).doubleValue():null,h.change));
  List<Statistics.Point> series=new ArrayList<>();double initial=0,firstBench=0,peak=0,prev=0;
  LocalDate beginning=lots.stream().map(Lot::acquired).filter(Objects::nonNull).max(LocalDate::compareTo).orElse(LocalDate.MIN);
  for(var entry:bench.entrySet()){
   var day=entry.getKey();if(lots.isEmpty()||day.isBefore(beginning)||day.isBefore(from)||day.isAfter(to))continue;
   var benchFx=fx("USD",base,day,prices);if(benchFx==null)continue;
   double total=0;boolean aligned=true;
   for(var l:lots){var price=l.kind.equals("Cash")?BigDecimal.ONE:prices.get(l.symbol).get(day);var rate=fx(l.currency,base,day,prices);if(price==null||rate==null){aligned=false;break;}total+=value(l.quantity,price,rate).doubleValue();}
   if(!aligned||total<=0)continue;double market=entry.getValue().multiply(benchFx).doubleValue();
   if(series.isEmpty()){initial=total;firstBench=market;peak=total;prev=total;}
   peak=Math.max(peak,total);series.add(new Statistics.Point(day.toString(),100*total/initial,100*market/firstBench,total/peak-1,total/prev-1));prev=total;
  }
  var top=complete?positions.stream().map(Position::weight).sorted(Comparator.reverseOrder()).limit(5).mapToDouble(Double::doubleValue).sum():null;
  return new View(positions,complete?subtotal:null,subtotal,allCosts?profit:null,series.size()>1?series.getLast().daily():null,top,asOf,fixture?"Teaching fixture":"Alpha Vantage · raw daily close",!complete?"Incomplete":fixture?"Historical fixture":asOf.isBefore(today.minusDays(4))?"Stale":"End of day",series,Statistics.summarize(series));
 }
}
