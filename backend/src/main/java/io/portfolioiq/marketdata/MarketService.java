package io.portfolioiq.marketdata;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.web.bind.annotation.*;
import java.time.*;
import java.util.*;
@Service class MarketService {
 final AlphaVantage adapter;final JdbcTemplate db;final TransactionTemplate tx;
 MarketService(AlphaVantage a,JdbcTemplate db,TransactionTemplate tx){adapter=a;this.db=db;this.tx=tx;}
 @Scheduled(initialDelay=15000,fixedDelay=900000) public void refresh(){
  if(!adapter.configured())return;
  var symbols=db.queryForList("select symbol from provider_status where attempted_at is null or attempted_at<? order by symbol",String.class,OffsetDateTime.now().minusHours(24));
  for(var sym:symbols){
   db.update("update provider_status set attempted_at=current_timestamp where symbol=?",sym);
   try{var data=fetch(sym);tx.executeWithoutResult(s->{for(var e:data.entrySet()){
    if(db.update("update price set close=? where symbol=? and day=?",e.getValue(),sym,e.getKey())==0)db.update("insert into price values(?,?,?)",sym,e.getKey(),e.getValue());
   }db.update("update provider_status set succeeded_at=current_timestamp,status='Available' where symbol=?",sym);});}
   catch(Exception ex){String status=ex instanceof IllegalStateException?ex.getMessage():"Refresh failed; previous observations retained";db.update("update provider_status set status=? where symbol=?",status,sym);if(status.contains("quota")||status.contains("rate limit")){db.update("update provider_status set attempted_at=current_timestamp,status=? where symbol<>?",status,sym);break;}}
   try{Thread.sleep(15000);}catch(InterruptedException e){Thread.currentThread().interrupt();return;}
  }
 }
 SortedMap<LocalDate,java.math.BigDecimal> fetch(String s)throws Exception{try{return adapter.load(s);}catch(java.io.IOException ex){Thread.sleep(2000);return adapter.load(s);}}
}
@RestController @RequestMapping("/api/market-data") class MarketApi {
 final MarketService service;MarketApi(MarketService s){service=s;}
 @GetMapping public Object status(){return Map.of("configured",service.adapter.configured(),"instruments",service.db.queryForList("select i.*,s.status,s.succeeded_at,s.attempted_at,(select max(day) from price p where p.symbol=i.symbol) as as_of from instrument i left join provider_status s on s.symbol=i.symbol order by i.symbol"));}
 @GetMapping("/{symbol}") public Object history(@PathVariable String symbol,@RequestParam(required=false) LocalDate from,@RequestParam(required=false) LocalDate to){return service.db.queryForList("select p.*,i.source from price p join instrument i on i.symbol=p.symbol where p.symbol=? and p.day>=? and p.day<=? order by day",symbol,from==null?LocalDate.of(1900,1,1):from,to==null?LocalDate.of(9999,12,31):to);}
}
