package io.portfolioiq.api;

import jakarta.servlet.http.HttpServletRequest;
import java.net.URI;
import java.util.*;
import java.util.concurrent.atomic.AtomicReference;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.transaction.annotation.Transactional;
import static io.portfolioiq.api.SessionApi.*;

@RestController
@RequestMapping("/api/session/passkeys")
class Passkeys {
    private final JdbcTemplate db;
    private final SessionApi sessions;
    private final String configuredOrigin;
    private record Challenge(String value, String origin, String rp, Long owner, String handle, long expires) {}
    private record Removal(String id) {}

    Passkeys(JdbcTemplate db, SessionApi sessions, @Value("${PORTFOLIO_ORIGIN:}") String configuredOrigin) {
        this.db = db;
        this.sessions = sessions;
        this.configuredOrigin = configuredOrigin;
        if (!configuredOrigin.isBlank()) {
            var uri = URI.create(configuredOrigin);
            if (!"https".equals(uri.getScheme()) || uri.getHost()==null || uri.getUserInfo()!=null ||
                    !configuredOrigin.equals("https://" + uri.getRawAuthority()))
                throw new IllegalStateException("PORTFOLIO_ORIGIN must be an exact HTTPS origin");
        }
    }

    @GetMapping
    public Object list(HttpServletRequest req) {
        return db.queryForList("select credential as id,created_at from passkey where account_id=? order by created_at",require(req));
    }

    @PostMapping("/remove")
    @Transactional
    public Object remove(@RequestBody Removal body,HttpServletRequest req) {
        requireRecent(req);
        long owner = require(req);
        if (db.update("delete from passkey where account_id=? and credential=?",owner,body.id()) != 1) throw denied();
        sessions.event(owner,"Passkey removed");
        return sessions.revoke(req);
    }

    @PostMapping("/{operation:register|login}/options")
    public Object options(@PathVariable String operation, HttpServletRequest req) {
        sessions.throttle(req);
        boolean create = operation.equals("register");
        if (create) requireRecent(req);
        String origin = configuredOrigin.isBlank() ? "http://localhost:" + req.getLocalPort() : configuredOrigin;
        if (!origin.equals(req.getHeader("Origin"))) throw bad("Use the configured HTTPS site or the local launcher for passkeys");
        String rp = URI.create(origin).getHost();
        Long owner = create ? require(req) : null;
        String handle = WebAuthn.encode(Authenticator.randomBytes(32));
        var challenge = new Challenge(WebAuthn.encode(Authenticator.randomBytes(32)),origin,rp,owner,handle,System.currentTimeMillis()+120000);
        req.getSession(true).setAttribute("passkeyChallenge",new AtomicReference<>(challenge));
        if (!create) return Map.of("challenge",challenge.value(),"rpId",rp,"userVerification","required","timeout",90000);
        var user = sessions.account(owner);
        var excluded = db.queryForList("select credential from passkey where account_id=?",String.class,owner)
                .stream().map(key -> Map.of("type","public-key","id",key)).toList();
        if (excluded.size()>=10) throw bad("Remove an old passkey before adding another");
        return Map.of("challenge",challenge.value(),"rp",Map.of("name","PortfolioIQ","id",rp),
                "user",Map.of("name",user.get("username"),"displayName",user.get("username"),"id",handle),
                "pubKeyCredParams",List.of(Map.of("type","public-key","alg",-7)),
                "authenticatorSelection",Map.of("residentKey","required","requireResidentKey",true,"userVerification","required"),
                "attestation","none","timeout",90000,"excludeCredentials",excluded);
    }

    private static ResponseStatusException rejected() {
        return new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Could not verify passkey. Start again.");
    }

    @PostMapping("/{operation:register|login}/finish")
    public Object finish(@PathVariable String operation,@RequestBody WebAuthn.Credential credential, HttpServletRequest req) {
        sessions.throttle(req);
        var session = req.getSession(false);
        if (session==null || !(session.getAttribute("passkeyChallenge") instanceof AtomicReference<?> ref)
                || !(ref.getAndSet(null) instanceof Challenge c) || c.expires()<System.currentTimeMillis()
                || !c.origin().equals(req.getHeader("Origin")) || operation.equals("register")!=(c.owner()!=null)) throw rejected();
        if (c.owner()!=null) {
            requireRecent(req);
            if (!c.owner().equals(require(req))) throw rejected();
            WebAuthn.Verified result;
            try { result=WebAuthn.verify(credential,c.value(),c.origin(),c.rp(),null,c.handle()); }
            catch (Exception invalid) { throw rejected(); }
            if (db.queryForObject("select count(*) from passkey where credential=?",Integer.class,credential.id())!=0) throw rejected();
            db.update("insert into passkey(credential,account_id,public_key,sign_count,backup_eligible,handle) values(?,?,?,?,?,?)",
                    credential.id(),c.owner(),result.publicKey(),result.count(),result.eligible(),c.handle());
            sessions.event(c.owner(),"Passkey enrolled");
            return Map.of("ok",true);
        }
        var rows=db.queryForList("select * from passkey where credential=?",credential.id());
        if(rows.isEmpty()) throw rejected();
        var row=rows.getFirst();
        long id=((Number)row.get("account_id")).longValue();
        var account=sessions.account(id);
        long previous=((Number)row.get("sign_count")).longValue();
        WebAuthn.Verified result;
        try {
            result=WebAuthn.verify(credential,c.value(),c.origin(),c.rp(),(String)row.get("public_key"),(String)row.get("handle"));
            if (!row.get("backup_eligible").equals(result.eligible()) || (previous!=0 || result.count()!=0) && result.count()<=previous)
                throw rejected();
        } catch (Exception invalid) {
            sessions.event(id,"Failed passkey verification");
            throw rejected();
        }
        if(db.update("update passkey set sign_count=? where credential=? and account_id=? and sign_count=?",
                result.count(),credential.id(),id,previous)!=1) throw rejected();
        sessions.establishPasskey(req,account);
        sessions.event(id,"Signed in with passkey");
        return sessions.state(req);
    }
}
