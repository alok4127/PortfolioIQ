package io.portfolioiq.infrastructure;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.core.io.ClassPathResource;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;
import java.nio.charset.StandardCharsets;
import java.sql.Date;
import java.math.BigDecimal;
import java.util.*;
@Component
public class Seed implements ApplicationRunner {
 private final JdbcTemplate db;
 public Seed(JdbcTemplate db){this.db=db;}
 @Transactional public void run(ApplicationArguments args) throws Exception {
  if(db.queryForObject("select count(*) from instrument",Integer.class)>0)return;
  for(String[] r:new String[][]{
   {"ARC","Arcadia Systems","Equity","Technology"},{"HLX","Helix Health","Equity","Healthcare"},{"NTH","Northline Industries","Equity","Industrials"},{"VRD","Verdant Energy","Equity","Energy"},{"IQ100","IQ Composite","Index","Diversified"},{"USDINR","USD to INR","FX","Currency"},
   {"CASH-USD","US dollar","Cash","Cash"},{"CASH-INR","Indian rupee","Cash","Cash"},{"SPY","SPDR S&P 500 ETF Trust","ETF","Diversified"},{"AAPL","Apple Inc.","Equity","Technology"},{"MSFT","Microsoft Corporation","Equity","Technology"},{"IBM","International Business Machines","Equity","Technology"}}){
   boolean live=List.of("SPY","MSFT","AAPL","IBM").contains(r[0]);
   db.update("insert into instrument values(?,?,?,?,?,?,?,?)",r[0],r[1],r[2],r[3],r[2].equals("Cash")?"Cash":"United States",r[0].endsWith("INR")?"INR":"USD",live?(r[0].equals("SPY")?"NYSE Arca":r[0].equals("IBM")?"NYSE":"NASDAQ"):"Model",live?"Alpha Vantage":r[2].equals("Cash")?"Nominal":"Teaching fixture");
   if(live)db.update("insert into provider_status(symbol,status) values(?,'Awaiting refresh')",r[0]);
  }
  var lines=new ClassPathResource("datasets/fixtures/prices.csv").getContentAsString(StandardCharsets.UTF_8).lines().toList();
  var cols=lines.getFirst().split(",");
  List<Object[]> batch=new ArrayList<>();
  for(var line:lines.subList(1,lines.size())){var fields=line.split(",");for(int j=1;j<cols.length;j++)batch.add(new Object[]{cols[j],Date.valueOf(fields[0]),new BigDecimal(fields[j])});}
  db.batchUpdate("insert into price(symbol,day,close) values(?,?,?)",batch);
  db.update("insert into portfolio(name,currency,benchmark) values('Core Growth','USD','IQ100')");
  long pid=db.queryForObject("select id from portfolio where owner_id is null",Long.class);
  var holdings=new ClassPathResource("datasets/fixtures/holdings.csv").getContentAsString(StandardCharsets.UTF_8).lines().skip(1).toList();
  for(var line:holdings){var f=line.split(",");db.update("insert into holding(portfolio_id,symbol,quantity,average_cost,trade_date) values(?,?,?,?,?)",pid,f[0],new BigDecimal(f[1]),new BigDecimal(f[2]),Date.valueOf(f[3]));}
 }
}
