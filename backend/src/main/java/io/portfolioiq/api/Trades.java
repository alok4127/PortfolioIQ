package io.portfolioiq.api;
import io.portfolioiq.application.HoldingInput;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import java.math.*;
import java.sql.Date;
import java.util.*;
import static io.portfolioiq.api.SessionApi.bad;
@RestController @RequestMapping("/api/portfolios/{id}/trades")
public class Trades {
 final org.springframework.jdbc.core.JdbcTemplate db;
 final PortfolioApi api;
 Trades(PortfolioApi api,org.springframework.jdbc.core.JdbcTemplate db){this.api=api;this.db=db;}
 record Order(String requestId,String side,String symbol,String quantity,String price,String fee,String date){}
 @GetMapping public Object list(@PathVariable long id,HttpServletRequest r){api.access(id,r,false);return db.queryForList("select * from trade_record where portfolio_id=? order by id desc",id);}
 @PostMapping @Transactional public Object book(@PathVariable long id,@RequestBody Order o,HttpServletRequest r){
  var p=api.access(id,r,true);var requestId=UUID.fromString(o.requestId()).toString();
  if(db.queryForObject("select count(*) from trade_record where portfolio_id=? and request_id=?",Integer.class,id,requestId)>0)return Map.of("alreadySaved",true);
  if(!List.of("BUY","SELL").contains(o.side())||o.date()==null||o.date().isBlank()||o.price()==null||!o.price().matches("[0-9]{1,12}(\\.[0-9]{1,6})?")||o.fee()==null||!o.fee().matches("[0-9]{1,12}(\\.[0-9]{1,6})?"))throw bad("Supply side, price, fee and trade date");
  var catalog=api.catalog();var h=api.valid(new HoldingInput(o.symbol(),o.quantity(),o.price(),o.date()),p,catalog);if(catalog.get(h.symbol()).get("kind").equals("Cash"))throw bad("Select an equity or ETF");
  var fee=new BigDecimal(o.fee());var amount=h.quantity().multiply(h.cost());if(h.cost().signum()<=0)throw bad("Price must be positive");
  var rows=db.queryForList("select * from holding where portfolio_id=? and symbol=?",id,h.symbol());var existing=rows.isEmpty()?null:rows.getFirst();
  var prior=db.queryForObject("select max(trade_date) from trade_record where portfolio_id=? and symbol=?",Date.class,id,h.symbol());
  if(prior!=null&&h.date().isBefore(prior.toLocalDate())||existing!=null&&existing.get("trade_date") instanceof Date d&&h.date().isBefore(d.toLocalDate()))throw bad("Enter trades in chronological order");
  BigDecimal previous=existing==null?BigDecimal.ZERO:(BigDecimal)existing.get("quantity");
  BigDecimal q=o.side().equals("BUY")?previous.add(h.quantity()):previous.subtract(h.quantity());if(q.signum()<0)throw bad("Sell quantity exceeds the position");
  BigDecimal basis=existing==null?BigDecimal.ZERO:(BigDecimal)existing.get("average_cost");
  if(o.side().equals("BUY")&&basis!=null)basis=previous.multiply(basis).add(amount).add(fee).divide(q,6,RoundingMode.HALF_EVEN);
  var cashSymbol="CASH-"+catalog.get(h.symbol()).get("currency");
  var cash=db.queryForList("select * from holding where portfolio_id=? and symbol=?",id,cashSymbol);
  var balance=cash.isEmpty()?BigDecimal.ZERO:(BigDecimal)cash.getFirst().get("quantity");
  var next=balance.add(o.side().equals("BUY")?amount.negate():amount).subtract(fee).setScale(6,RoundingMode.HALF_EVEN);
  if(next.signum()<0)throw bad("Insufficient settlement cash. Add a cash holding before buying.");
  upsert(id,cashSymbol,next,BigDecimal.ONE,h.date());upsert(id,h.symbol(),q,basis,h.date());
  db.update("insert into trade_record(portfolio_id,request_id,symbol,side,quantity,unit_price,fee,trade_date) values(?,?,?,?,?,?,?,?)",id,requestId,h.symbol(),o.side(),h.quantity(),h.cost(),fee,h.date());
  api.log(id,"Trade recorded",o.side()+" "+h.quantity()+" "+h.symbol());return Map.of("saved",true);
 }
 void upsert(long id,String symbol,BigDecimal q,BigDecimal basis,java.time.LocalDate date){if(q.signum()==0){db.update("delete from holding where portfolio_id=? and symbol=?",id,symbol);return;}
 if(q.precision()-q.scale()>12||basis!=null&&basis.precision()-basis.scale()>12)throw bad("Position exceeds supported precision");
 if(db.update("update holding set quantity=?,average_cost=?,trade_date=? where portfolio_id=? and symbol=?",q,basis,date,id,symbol)==0)api.insert(id,new HoldingInput.Valid(symbol,q,basis,date));}
}
