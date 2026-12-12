package io.portfolioiq.api;
import jakarta.servlet.http.*;
import jakarta.servlet.*;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.filter.OncePerRequestFilter;
import org.springframework.stereotype.Component;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.http.HttpStatus;
import java.util.*;
import java.io.IOException;
import java.security.*;
import javax.crypto.SecretKeyFactory;
import javax.crypto.spec.PBEKeySpec;
import java.util.concurrent.ConcurrentHashMap;
@RestController @RequestMapping("/api/session")
public class SessionApi {
 final JdbcTemplate db;
 final Map<String,Window> attempts=new ConcurrentHashMap<>();
 record Window(long start,int count){}
 record Credentials(String username,String password){}
 public SessionApi(JdbcTemplate db){this.db=db;}
 public static Long owner(HttpServletRequest r){var s=r.getSession(false);return s==null?null:(Long)s.getAttribute("owner");}
 static ResponseStatusException bad(String s){return new ResponseStatusException(HttpStatus.BAD_REQUEST,s);}
 static ResponseStatusException denied(){return new ResponseStatusException(HttpStatus.NOT_FOUND,"Portfolio or record unavailable");}
 static Long require(HttpServletRequest r){var id=owner(r);if(id==null)throw new ResponseStatusException(HttpStatus.UNAUTHORIZED,"Sign in to edit a private workspace");return id;}
 @GetMapping public Map<String,Object> state(HttpServletRequest r){return Map.of("signedIn",owner(r)!=null,"username",owner(r)==null?"Demo visitor":r.getSession().getAttribute("username"));}
 private String hash(String pw,byte[] salt) throws Exception{return Base64.getEncoder().encodeToString(SecretKeyFactory.getInstance("PBKDF2WithHmacSHA256").generateSecret(new PBEKeySpec(pw.toCharArray(),salt,310000,256)).getEncoded());}
 @PostMapping("/{action:login|register}") public Object auth(@PathVariable String action,@RequestBody Credentials body,HttpServletRequest req)throws Exception{
  var now=System.currentTimeMillis();attempts.entrySet().removeIf(e->now-e.getValue().start()>600000);
  var window=attempts.compute(req.getRemoteAddr(),(k,v)->v==null?new Window(now,1):new Window(v.start(),v.count()+1));
  if(window.count()>30)throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS,"Try again in ten minutes");
  var name=Objects.toString(body.username(),"").trim().toLowerCase(Locale.ROOT);var pw=Objects.toString(body.password(),"");
  if(!name.matches("[a-z0-9_.-]{3,40}")||pw.length()<12||pw.length()>128)throw bad("Use a 3–40 character username and a 12–128 character password");
  if(action.equals("register")){var salt=new byte[24];new SecureRandom().nextBytes(salt);try{db.update("insert into account(username,salt,digest) values(?,?,?)",name,Base64.getEncoder().encodeToString(salt),hash(pw,salt));}catch(DuplicateKeyException e){throw bad("Username unavailable");}}
  var rows=db.queryForList("select * from account where username=?",name);
  var salt=rows.isEmpty()?new byte[24]:Base64.getDecoder().decode((String)rows.getFirst().get("salt"));var computed=hash(pw,salt);
  if(rows.isEmpty()||!MessageDigest.isEqual(computed.getBytes(),((String)rows.getFirst().get("digest")).getBytes()))throw new ResponseStatusException(HttpStatus.UNAUTHORIZED,"Invalid credentials");
  var previous=req.getSession(false);if(previous!=null)previous.invalidate();var s=req.getSession(true);s.setAttribute("owner",((Number)rows.getFirst().get("id")).longValue());s.setAttribute("username",name);return state(req);
 }
 @PostMapping("/logout") public Object logout(HttpServletRequest r){var s=r.getSession(false);if(s!=null)s.invalidate();return Map.of("ok",true);}
}
@Component class ApiGuard extends OncePerRequestFilter {
 protected void doFilterInternal(HttpServletRequest req,HttpServletResponse res,FilterChain chain)throws ServletException,IOException{
  res.setHeader("X-Content-Type-Options","nosniff");res.setHeader("Referrer-Policy","same-origin");res.setHeader("X-Frame-Options","DENY");
  res.setHeader("Content-Security-Policy","default-src 'self'; connect-src 'self' wss://ws-feed.exchange.coinbase.com; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'; object-src 'none'; base-uri 'self'");
  if(req.getRequestURI().startsWith("/api/")){res.setHeader("Cache-Control","no-store");
   if(!Set.of("GET","HEAD","OPTIONS").contains(req.getMethod())&&!"1".equals(req.getHeader("X-PortfolioIQ"))){res.sendError(403);return;}
   if(req.getContentLengthLong()>524288){res.sendError(413);return;}
  }chain.doFilter(req,res);
 }
}
