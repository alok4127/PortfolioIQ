package io.portfolioiq.api;
import io.portfolioiq.domain.*;
import io.portfolioiq.analytics.*;
import io.portfolioiq.application.*;
import jakarta.servlet.http.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.bind.annotation.*;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.http.*;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.util.*;
import java.time.*;
import java.math.*;
import java.security.*;
import java.nio.charset.StandardCharsets;
import static io.portfolioiq.api.SessionApi.*;
@RestController @RequestMapping("/api")
public class PortfolioApi {
 final JdbcTemplate db;final Analytics analytics;final PortfolioRepository portfolios;final ObjectMapper json;
 public PortfolioApi(JdbcTemplate db,Analytics analytics,PortfolioRepository portfolios,ObjectMapper json){this.db=db;this.analytics=analytics;this.portfolios=portfolios;this.json=json;}
 Map<String,Object> access(long id,HttpServletRequest r,boolean write){
  if(write)require(r);
  var rows=db.queryForList("select * from portfolio where id=? and (owner_id=?"+(write?"":" or owner_id is null")+")"+(write?" for update":""),id,owner(r));if(rows.isEmpty())throw denied();return rows.getFirst();
 }
 void log(long id,String event,String detail){db.update("insert into audit_log(portfolio_id,event,detail) values(?,?,?)",id,event,detail);}
 @GetMapping("/health") public Object health(){db.queryForObject("select 1",Integer.class);return Map.of("status","UP");}
 @GetMapping("/portfolios") public Object list(HttpServletRequest r){return db.queryForList("select p.*, coalesce((select max(created_at) from audit_log a where a.portfolio_id=p.id),p.created_at) as updated_at from portfolio p where owner_id=? or owner_id is null order by case when owner_id is null then 1 else 0 end,id",owner(r));}
 @GetMapping("/portfolios/{id}") public Object one(@PathVariable long id,HttpServletRequest r){return access(id,r,false);}
 record Config(String name,String currency,String benchmark,boolean sample){}
 void validate(Config c){if(c.name()==null||c.name().isBlank()||c.name().length()>80||!Set.of("USD","INR").contains(Objects.toString(c.currency(),""))||!Set.of("IQ100","SPY").contains(Objects.toString(c.benchmark(),""))||("SPY".equals(c.benchmark())&&!"USD".equals(c.currency())))throw bad("Choose a name, supported currency and compatible benchmark");}
 @PostMapping("/portfolios") @Transactional public Object create(@RequestBody Config c,HttpServletRequest r){long uid=require(r);validate(c);
  var p=portfolios.saveAndFlush(new Portfolio(uid,c.name().trim(),c.currency(),c.benchmark()));if(c.sample()&&c.benchmark().equals("IQ100"))db.update("insert into holding(portfolio_id,symbol,quantity,average_cost,trade_date) select ?,symbol,quantity,average_cost,trade_date from holding where portfolio_id=(select id from portfolio where owner_id is null)",p.id);
  log(p.id,"Portfolio created",p.name);return Map.of("id",p.id);}
 @PatchMapping("/portfolios/{id}") @Transactional public Object update(@PathVariable long id,@RequestBody Config c,HttpServletRequest r){var p=access(id,r,true);validate(c);if(!p.get("benchmark").equals(c.benchmark())&&db.queryForObject("select count(*) from holding where portfolio_id=?",Integer.class,id)>0)throw bad("Switch data source on an empty portfolio");db.update("update portfolio set name=?,currency=?,benchmark=? where id=?",c.name().trim(),c.currency(),c.benchmark(),id);log(id,"Settings updated",c.name().trim());return Map.of("id",id);}
 Map<String,Map<String,Object>> catalog(){var map=new LinkedHashMap<String,Map<String,Object>>();for(var row:db.queryForList("select * from instrument order by symbol"))map.put((String)row.get("symbol"),row);return map;}
 @GetMapping("/instruments/search") public Object search(@RequestParam(defaultValue="")String q){return catalog().values().stream().filter(i->(i.get("symbol")+" "+i.get("name")).toLowerCase().contains(q.toLowerCase())).toList();}
 HoldingInput.Valid valid(HoldingInput input,Map<String,Object> p,Map<String,Map<String,Object>> cat){return input.validate(cat.get(Objects.toString(input.symbol(),"").trim().toUpperCase(Locale.ROOT)),(String)p.get("currency"),(String)p.get("benchmark"));}
 void insert(long id,HoldingInput.Valid h){db.update("insert into holding(portfolio_id,symbol,quantity,average_cost,trade_date) values(?,?,?,?,?)",id,h.symbol(),h.quantity(),h.cost(),h.date());}
 @PostMapping("/portfolios/{id}/holdings") @Transactional public Object add(@PathVariable long id,@RequestBody HoldingInput input,HttpServletRequest r){var p=access(id,r,true);var h=valid(input,p,catalog());insert(id,h);log(id,"Holding added",h.symbol()+" × "+h.quantity());return Map.of("ok",true);}
 long holdingOwner(long hid,HttpServletRequest r){var ids=db.queryForList("select h.portfolio_id from holding h join portfolio p on p.id=h.portfolio_id where h.id=? and p.owner_id=?",Long.class,hid,require(r));if(ids.isEmpty())throw denied();return ids.getFirst();}
 @PatchMapping("/holdings/{hid}") @Transactional public Object edit(@PathVariable long hid,@RequestBody HoldingInput input,HttpServletRequest r){long id=holdingOwner(hid,r);var h=valid(input,access(id,r,true),catalog());db.update("update holding set symbol=?,quantity=?,average_cost=?,trade_date=? where id=?",h.symbol(),h.quantity(),h.cost(),h.date(),hid);log(id,"Holding revised",h.symbol()+" × "+h.quantity());return Map.of("ok",true);}
 @DeleteMapping("/holdings/{hid}") @Transactional public Object remove(@PathVariable long hid,HttpServletRequest r){long id=holdingOwner(hid,r);access(id,r,true);String sym=db.queryForObject("select symbol from holding where id=?",String.class,hid);db.update("delete from holding where id=?",hid);log(id,"Holding removed",sym);return Map.of("ok",true);}
 record ImportRequest(String csv,Map<String,String> mapping,boolean commit){}
 static String hash(String s){try{return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(s.getBytes(StandardCharsets.UTF_8)));}catch(Exception ex){throw new IllegalStateException(ex);}}
 @PostMapping("/portfolios/{id}/imports") @Transactional public Object imports(@PathVariable long id,@RequestBody ImportRequest req,HttpServletRequest r)throws Exception{
  var p=access(id,r,true);var rows=CsvTable.parse(req.csv());var keys=List.of("symbol","quantity","average_cost","trade_date");var mapping=req.mapping()==null?Map.<String,String>of():req.mapping();var cols=keys.stream().map(k->rows.getFirst().indexOf(mapping.getOrDefault(k,k))).toList();
  if(cols.get(0)<0||cols.get(1)<0)throw bad("Map both symbol and quantity");
  String checksum=hash(req.csv()+"\n"+cols);var old=db.queryForList("select * from import_job where portfolio_id=? and checksum=?",id,checksum);
  if(!old.isEmpty())return Map.of("duplicate",true,"job",old.getFirst(),"errors",List.of(),"preview",List.of());
  var taken=new HashSet<>(db.queryForList("select symbol from holding where portfolio_id=?",String.class,id));var cat=catalog();
  var errors=new ArrayList<Object>();var preview=new ArrayList<HoldingInput.Valid>();
  for(int i=1;i<rows.size();i++){var row=rows.get(i);try{if(row.size()!=rows.getFirst().size())throw new IllegalArgumentException("Column count differs from header");var fields=cols.stream().map(n->n<0?"":row.get(n)).toList();var h=valid(new HoldingInput(fields.get(0),fields.get(1),fields.get(2),fields.get(3)),p,cat);
   if(!taken.add(h.symbol()))throw new IllegalArgumentException("Duplicate symbol in file or portfolio");preview.add(h);
  }catch(IllegalArgumentException e){errors.add(Map.of("row",i+1,"message",e.getMessage()));}}
  if(req.commit()&&errors.isEmpty()){for(var h:preview)insert(id,h);db.update("insert into import_job(portfolio_id,checksum,row_count) values(?,?,?)",id,checksum,preview.size());log(id,"CSV imported",preview.size()+" holdings");}
  return Map.of("committed",req.commit()&&errors.isEmpty(),"errors",errors,"preview",preview,"headers",rows.getFirst());
 }
 @GetMapping("/portfolios/{id}/imports") public Object jobs(@PathVariable long id,HttpServletRequest r){access(id,r,false);return db.queryForList("select * from import_job where portfolio_id=? order by id desc",id);}
 @GetMapping("/imports/{job}") public Object job(@PathVariable long job,HttpServletRequest r){var rows=db.queryForList("select j.* from import_job j join portfolio p on p.id=j.portfolio_id where j.id=? and p.owner_id=?",job,require(r));if(rows.isEmpty())throw denied();return rows.getFirst();}
 @GetMapping("/portfolios/{id}/audit") public Object audit(@PathVariable long id,HttpServletRequest r){access(id,r,false);return db.queryForList("select * from audit_log where portfolio_id=? order by id desc limit 150",id);}
 @GetMapping("/portfolios/{id}/{view:valuation|allocation|performance|risk}") public Analytics.View view(@PathVariable long id,@RequestParam(required=false)LocalDate from,@RequestParam(required=false)LocalDate to,HttpServletRequest r){if(from!=null&&to!=null&&from.isAfter(to))throw bad("Start date must precede end date");return analytics.calculate(access(id,r,false),from==null?LocalDate.MIN:from,to==null?LocalDate.MAX:to);}
 @GetMapping("/portfolios/{id}/snapshots") public Object snapshots(@PathVariable long id,HttpServletRequest r){access(id,r,false);return db.queryForList("select id,as_of,version,created_at from snapshot where portfolio_id=? order by id desc",id);}
 @GetMapping("/portfolios/{id}/snapshots/{sid}") public Object snapshot(@PathVariable long id,@PathVariable long sid,HttpServletRequest r)throws Exception{access(id,r,false);var rows=db.queryForList("select payload from snapshot where portfolio_id=? and id=?",String.class,id,sid);if(rows.isEmpty())throw denied();return json.readTree(rows.getFirst());}
 @PostMapping("/portfolios/{id}/snapshots") @Transactional public Object save(@PathVariable long id,HttpServletRequest r)throws Exception{var p=access(id,r,true);return storeSnapshot(id,p);}
 public Object storeSnapshot(long id,Map<String,Object> p)throws Exception{var v=analytics.calculate(p,LocalDate.MIN,LocalDate.MAX);if(v.total()==null)throw bad("A complete valuation is required");var payload=json.writeValueAsString(Map.of("portfolio",p,"valuation",v,"version","1.0"));var fp=hash(payload);if(db.queryForObject("select count(*) from snapshot where portfolio_id=? and fingerprint=?",Integer.class,id,fp)==0)db.update("insert into snapshot(portfolio_id,as_of,version,payload,fingerprint) values(?,?,?,?,?)",id,v.asOf(),"1.0",payload,fp);return Map.of("saved",true);}
 static String cell(Object v){String s=v==null?"":v.toString();if(v instanceof String&&s.stripLeading().matches("^[=+@\\-].*"))s="'"+s;return "\""+s.replace("\"","\"\"")+"\"";}
 @GetMapping("/portfolios/{id}/report") public ResponseEntity<String> report(@PathVariable long id,HttpServletRequest r){var p=access(id,r,false);var v=analytics.calculate(p,LocalDate.MIN,LocalDate.MAX);
  var out=new StringBuilder("Portfolio,Base currency,Source,As of,Total,Unrealized P&L\r\n");out.append(String.join(",",cell(p.get("name")),cell(p.get("currency")),cell(v.source()),cell(v.asOf()),cell(v.total()),cell(v.pnl()))).append("\r\nSymbol,Quantity,Price,Value in base currency,Source,As of\r\n");
  for(var h:v.holdings())out.append(String.join(",",cell(h.symbol()),cell(h.quantity()),cell(h.price()),cell(h.value()),cell(h.source()),cell(h.asOf()))).append("\r\n");
  out.append("Method,Fixed current basket price return on common observation dates. Excludes dividends fees and external flows.\r\n");if(p.get("owner_id")!=null)log(id,"Report exported","CSV");return ResponseEntity.ok().header("Content-Disposition","attachment; filename=portfolioiq-report.csv").contentType(MediaType.parseMediaType("text/csv;charset=UTF-8")).body(out.toString());
 }
 @ExceptionHandler(IllegalArgumentException.class) @ResponseStatus(HttpStatus.BAD_REQUEST) public Object invalid(IllegalArgumentException e){return Map.of("message",e.getMessage());}
 @ExceptionHandler(org.springframework.dao.DuplicateKeyException.class) @ResponseStatus(HttpStatus.CONFLICT) public Object conflict(){return Map.of("message","This holding already exists");}
}
