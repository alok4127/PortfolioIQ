package io.portfolioiq.api;

import jakarta.servlet.http.*;
import org.springframework.web.bind.annotation.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.http.HttpStatus;
import org.springframework.transaction.annotation.Transactional;
import java.util.*;
import java.nio.charset.StandardCharsets;
import java.security.*;
import javax.crypto.SecretKeyFactory;
import javax.crypto.spec.PBEKeySpec;
import java.util.concurrent.ConcurrentHashMap;

@RestController
@RequestMapping("/api/session")
public class SessionApi {
    static final int ITERATIONS = 600000;
    static final long REAUTH_MILLIS = 300000;
    private final JdbcTemplate db;
    private final Authenticator authenticator;
    private final Map<String, Window> attempts = new ConcurrentHashMap<>();
    private final Map<UUID, Device> devices = new ConcurrentHashMap<>();
    private record Device(long owner, long version, String label, HttpSession session) {}

    private void track(HttpServletRequest req, HttpSession session, Map<String,Object> row) {
        String ua = Objects.toString(req.getHeader("User-Agent"), "");
        String browser = ua.contains("Edg/") ? "Edge" : ua.contains("Firefox/") ? "Firefox" :
                ua.contains("Chrome/") ? "Chromium" : ua.contains("Safari/") ? "Safari" : "Browser";
        String platform = ua.contains("Android") ? "Android" : ua.contains("iPhone") ? "iPhone" :
                ua.contains("Windows") ? "Windows" : ua.contains("Macintosh") ? "macOS" :
                ua.contains("Linux") ? "Linux" : "unknown platform";
        var key = UUID.randomUUID();
        var device = new Device(id(row), version(row), browser + " on " + platform, session);
        session.setAttribute("device", new HttpSessionBindingListener() {
            public void valueBound(HttpSessionBindingEvent event) { devices.put(key, device); }
            public void valueUnbound(HttpSessionBindingEvent event) { devices.remove(key, device); }
        });
    }

    @GetMapping("/devices")
    public Object devices(HttpServletRequest req) {
        long owner = require(req);
        var current = req.getSession(false);
        var result = new ArrayList<Map<String,Object>>();
        devices.forEach((key, device) -> {
            if (device.owner() != owner || !Objects.equals(current.getAttribute("sessionVersion"), device.version())) return;
            try {
                long last = (Long)device.session().getAttribute("lastActivity");
                long start = (Long)device.session().getAttribute("createdAt");
                if (System.currentTimeMillis() - last < 900000 && System.currentTimeMillis() - start < 28800000)
                    result.add(Map.of("id", key, "label", device.label(), "last", last, "current", current.getId().equals(device.session().getId())));
            } catch (IllegalStateException expired) { devices.remove(key, device); }
        });
        return result;
    }

    @PostMapping("/devices/{key}/revoke")
    public Object revokeDevice(@PathVariable UUID key, HttpServletRequest req) {
        requireRecent(req);
        long owner = require(req);
        var device = devices.get(key);
        if (device == null || device.owner() != owner || req.getSession(false).getId().equals(device.session().getId()))
            throw denied();
        try { device.session().invalidate(); }
        catch (IllegalStateException expired) { devices.remove(key, device); }
        event(owner, "Device signed out");
        return Map.of("ok", true);
    }
    record Window(long start, int count) {}
    record Credentials(String username, String password, String code) {}
    record Proof(String password, String code) {}
    record Enrollment(String code) {}

    private final SecurityAlerts alerts;
    SessionApi(JdbcTemplate db, Authenticator authenticator, SecurityAlerts alerts) {
        this.alerts = alerts;
        this.db = db;
        this.authenticator = authenticator;
    }

    public static Long owner(HttpServletRequest r) {
        var s = r.getSession(false);
        return s == null ? null : (Long)s.getAttribute("owner");
    }

    static ResponseStatusException bad(String message) { return new ResponseStatusException(HttpStatus.BAD_REQUEST, message); }
    static ResponseStatusException denied() { return new ResponseStatusException(HttpStatus.NOT_FOUND, "Portfolio or record unavailable"); }
    static Long require(HttpServletRequest r) {
        var id = owner(r);
        if (id == null) throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Sign in to edit a private workspace");
        return id;
    }

    static void requireRecent(HttpServletRequest r) {
        require(r);
        Object authenticated = r.getSession(false).getAttribute("authenticatedAt");
        if (!(authenticated instanceof Long when) || System.currentTimeMillis() - when > REAUTH_MILLIS)
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Confirm your password before exporting a private report");
    }

    void throttle(HttpServletRequest r) {
        long now = System.currentTimeMillis();
        attempts.entrySet().removeIf(e -> now - e.getValue().start() > 600000);
        var window = attempts.compute(r.getRemoteAddr(), (k, v) -> v == null ? new Window(now, 1) : new Window(v.start(), v.count() + 1));
        if (window.count() > 30) throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS, "Try again in ten minutes");
    }

    static String hash(String password, byte[] salt, int iterations) throws Exception {
        var spec = new PBEKeySpec(password.toCharArray(), salt, iterations, 256);
        try {
            return Base64.getEncoder().encodeToString(SecretKeyFactory.getInstance("PBKDF2WithHmacSHA256").generateSecret(spec).getEncoded());
        } finally { spec.clearPassword(); }
    }

    Map<String,Object> account(long id) { return db.queryForMap("select * from account where id=?", id); }
    private long id(Map<String,Object> row) { return ((Number)row.get("id")).longValue(); }
    private long version(Map<String,Object> row) { return ((Number)row.get("session_version")).longValue(); }
    private int iterations(Map<String,Object> row) { return ((Number)row.get("password_iterations")).intValue(); }

    private boolean verifyPassword(Map<String,Object> row, String password) throws Exception {
        if (password == null || password.length() < 12 || password.length() > 128) return false;
        byte[] salt = Base64.getDecoder().decode((String)row.get("salt"));
        return MessageDigest.isEqual(hash(password, salt, iterations(row)).getBytes(StandardCharsets.US_ASCII),
                ((String)row.get("digest")).getBytes(StandardCharsets.US_ASCII));
    }

    private void upgrade(Map<String,Object> row, String password) throws Exception {
        if (iterations(row) >= ITERATIONS) return;
        byte[] salt = Authenticator.randomBytes(24);
        db.update("update account set salt=?,digest=?,password_iterations=? where id=? and password_iterations=?",
                Base64.getEncoder().encodeToString(salt), hash(password, salt, ITERATIONS), ITERATIONS, id(row), iterations(row));
    }

    void event(long id, String event) {
        alerts.record(id,event);
    }

    private boolean factor(Map<String,Object> row, String code, boolean allowRecovery) throws Exception {
        String secret = (String)row.get("mfa_secret");
        if (secret == null) return true;
        if (code == null) return false;
        long id = id(row);
        if (allowRecovery && code.matches("[a-f0-9]{32}")) {
            boolean used = db.update("delete from recovery_code where account_id=? and digest=?", id, Authenticator.recoveryDigest(code)) == 1;
            if (used) event(id, "Recovery code used");
            return used;
        }
        long step = authenticator.matchingStep(authenticator.decrypt(id, secret), code, ((Number)row.get("mfa_last_step")).longValue());
        return step >= 0 && db.update("update account set mfa_last_step=? where id=? and mfa_last_step<?", step, id, step) == 1;
    }

    void establishPasskey(HttpServletRequest req, Map<String,Object> row) {
        establish(req,row,authenticator.required && row.get("mfa_secret")==null);
    }

    void establish(HttpServletRequest req, Map<String,Object> row, boolean pending) {
        var previous = req.getSession(false);
        if (previous != null) previous.invalidate();
        var session = req.getSession(true);
        session.setAttribute(pending ? "pendingOwner" : "owner", id(row));
        session.setAttribute("username", row.get("username"));
        session.setAttribute("sessionVersion", version(row));
        session.setAttribute("authenticatedAt", System.currentTimeMillis());
        session.setAttribute("createdAt", System.currentTimeMillis());
        session.setAttribute("lastActivity", System.currentTimeMillis());
        if (!pending) track(req, session, row);
    }

    @GetMapping
    public Map<String,Object> state(HttpServletRequest r) {
        var session = r.getSession(false);
        Long owner = owner(r);
        boolean pending = session != null && session.getAttribute("pendingOwner") != null;
        boolean mfa = owner != null && account(owner).get("mfa_secret") != null;
        Long alert = owner == null ? 0L : db.queryForObject(
                "select coalesce(max(id),0) from account_event where account_id=? and (event like 'Failed %' or event='Recovery code used')",
                Long.class, owner);
        return Map.of("signedIn", owner != null, "username", owner == null && !pending ? "Demo visitor" : session.getAttribute("username"),
                "mfaEnabled", mfa, "mfaConfigured", authenticator.configured(), "securityAlert", alert,
                "enrollmentRequired", pending, "recoverySignIn", session != null && Boolean.TRUE.equals(session.getAttribute("recoverySignIn")));
    }

    @PostMapping("/{action:login|register}")
    public Object auth(@PathVariable String action, @RequestBody Credentials body, HttpServletRequest req) throws Exception {
        throttle(req);
        String name = Objects.toString(body.username(), "").trim().toLowerCase(Locale.ROOT);
        String password = Objects.toString(body.password(), "");
        if (!name.matches("[a-z0-9_.-]{3,40}") || password.length() < 12 || password.length() > 128)
            throw bad("Use a 3-40 character username and a 12-128 character password");
        if (action.equals("register")) {
            byte[] salt = Authenticator.randomBytes(24);
            try {
                db.update("insert into account(username,salt,digest,password_iterations) values(?,?,?,?)",
                        name, Base64.getEncoder().encodeToString(salt), hash(password, salt, ITERATIONS), ITERATIONS);
            } catch (DuplicateKeyException e) { throw bad("Username unavailable"); }
        }
        var rows = db.queryForList("select * from account where username=?", name);
        if (rows.isEmpty()) {
            hash(password, new byte[24], ITERATIONS);
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Invalid credentials");
        }
        var row = rows.getFirst();
        if (!verifyPassword(row, password)) {
            event(id(row), "Failed sign-in");
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Invalid credentials");
        }
        if (!factor(row, body.code(), true)) {
            if (body.code() != null && !body.code().isBlank()) event(id(row), "Failed second factor");
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Authenticator or recovery code required or invalid");
        }
        upgrade(row, password);
        boolean pending = authenticator.required && row.get("mfa_secret") == null;
        establish(req, row, pending);
        if (row.get("mfa_secret") != null && body.code() != null && body.code().matches("[a-f0-9]{32}")) req.getSession(false).setAttribute("recoverySignIn", true);
        event(id(row), pending ? "MFA enrollment sign-in" : "Signed in");
        return state(req);
    }

    private Long enrollmentOwner(HttpServletRequest r) {
        var session = r.getSession(false);
        Long owner = owner(r);
        if (owner == null && session != null) owner = (Long)session.getAttribute("pendingOwner");
        if (owner == null) throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Sign in first");
        return owner;
    }

    @PostMapping("/mfa/setup")
    public Object setup(@RequestBody Proof proof, HttpServletRequest r) throws Exception {
        throttle(r);
        long id = enrollmentOwner(r);
        if (!authenticator.configured()) throw bad("Authenticator encryption requires a configured server key");
        var row = account(id);
        if (row.get("mfa_secret") != null && !Boolean.TRUE.equals(r.getSession(false).getAttribute("recoverySignIn"))) throw bad("Authenticator already enrolled");
        if (!verifyPassword(row, proof.password())) {
            event(id, "Failed authenticator setup");
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Invalid password");
        }
        var secret = authenticator.newSecret();
        var session = r.getSession(false);
        session.setAttribute("enrollmentSecret", secret);
        session.setAttribute("enrollmentExpires", System.currentTimeMillis() + 600000);
        return Map.of("secret", secret);
    }

    @PostMapping("/mfa/confirm")
    @Transactional(rollbackFor = Exception.class)
    public Object confirm(@RequestBody Enrollment body, HttpServletRequest r) throws Exception {
        throttle(r);
        long id = enrollmentOwner(r);
        var session = r.getSession(false);
        String secret = (String)session.getAttribute("enrollmentSecret");
        Object expires = session.getAttribute("enrollmentExpires");
        if (secret == null || !(expires instanceof Long until) || until < System.currentTimeMillis()) throw bad("Start authenticator setup again");
        long step = authenticator.matchingStep(secret, body.code(), -1);
        if (step < 0) throw bad("Invalid authenticator code");
        if (db.update("update account set mfa_secret=?,mfa_last_step=?,session_version=session_version+1 where id=? and session_version=? and (mfa_secret is null or ?=true)",
                authenticator.encrypt(id, secret), step, id, session.getAttribute("sessionVersion"), Boolean.TRUE.equals(session.getAttribute("recoverySignIn"))) != 1) throw bad("Authenticator already enrolled");
        db.update("delete from recovery_code where account_id=?", id);
        var codes = new ArrayList<String>();
        for (int i = 0; i < 8; i++) {
            String code = Authenticator.recoveryCode();
            db.update("insert into recovery_code(account_id,digest) values(?,?)", id, Authenticator.recoveryDigest(code));
            codes.add(code);
        }
        event(id, "Authenticator enrolled; other sessions revoked");
        establish(r, account(id), false);
        return Map.of("recoveryCodes", codes);
    }

    @PostMapping("/reauth")
    public Object reauth(@RequestBody Proof proof, HttpServletRequest r) throws Exception {
        throttle(r);
        var row = account(require(r));
        if (!verifyPassword(row, proof.password()) || !factor(row, proof.code(), false)) {
            event(id(row), "Failed reauthentication");
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Invalid password or authenticator code");
        }
        r.getSession(false).setAttribute("authenticatedAt", System.currentTimeMillis());
        event(id(row), "Identity confirmed");
        return Map.of("ok", true);
    }

    @PostMapping("/revoke")
    @Transactional
    public Object revoke(HttpServletRequest r) {
        requireRecent(r);
        long id = require(r);
        db.update("update account set session_version=session_version+1 where id=?", id);
        var updated = account(id);
        r.getSession(false).setAttribute("sessionVersion", version(updated));
        track(r, r.getSession(false), updated);
        event(id, "Other sessions revoked");
        return Map.of("ok", true);
    }

    @GetMapping("/activity")
    public Object activity(@RequestParam(defaultValue="9223372036854775807") long before, HttpServletRequest r) {
        return db.queryForList("select id,event,created_at from account_event where account_id=? and id<? order by id desc limit 100", require(r), before);
    }

    @PostMapping("/touch")
    public Object touch(HttpServletRequest r) {
        require(r);
        r.getSession(false).setAttribute("lastActivity", System.currentTimeMillis());
        return Map.of("ok", true);
    }

    @PostMapping("/logout")
    public Object logout(HttpServletRequest r) {
        var s = r.getSession(false);
        if (s != null) {
            Long id = owner(r);
            if (id != null) event(id, "Signed out");
            s.invalidate();
        }
        return Map.of("ok", true);
    }
}
