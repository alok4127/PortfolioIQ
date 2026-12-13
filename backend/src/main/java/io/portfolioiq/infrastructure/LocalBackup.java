package io.portfolioiq.infrastructure;

import java.io.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.security.*;
import java.sql.*;
import java.time.*;
import java.util.*;
import javax.crypto.*;
import javax.crypto.spec.*;
import org.h2.tools.RunScript;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.event.EventListener;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

@Component
public class LocalBackup {
    private static final org.slf4j.Logger LOG = org.slf4j.LoggerFactory.getLogger(LocalBackup.class);
    private static final byte[] HEADER = "PortfolioIQ/H2/v1".getBytes(StandardCharsets.US_ASCII);
    private final JdbcTemplate db;
    private final Path directory;
    private final String master;

    public LocalBackup(JdbcTemplate db, @Value("${spring.datasource.url}") String url,
                       @Value("${PORTFOLIO_SECURITY_KEY}") String master) {
        this.db = db;
        this.master = master;
        directory = url.startsWith("jdbc:h2:workspace:") ? Path.of("data","backups") : null;
    }

    private static Cipher cipher(int mode, String master, byte[] nonce) throws GeneralSecurityException {
        var mac = Mac.getInstance("HmacSHA256");
        byte[] secret = Base64.getDecoder().decode(master);
        if (secret.length != 32) throw new InvalidKeyException("Expected the original 32-byte security key");
        mac.init(new SecretKeySpec(secret, "HmacSHA256"));
        Arrays.fill(secret,(byte)0);
        var cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(mode, new SecretKeySpec(mac.doFinal(HEADER), "AES"), new GCMParameterSpec(128, nonce));
        cipher.updateAAD(HEADER);
        return cipher;
    }

    @EventListener(ApplicationReadyEvent.class)
    public void onStartup() { scheduled(); }

    @Scheduled(cron="0 30 2 * * *")
    public synchronized void scheduled() {
        if (directory == null) return;
        try {
            Path target = directory.resolve("portfolioiq-"+LocalDate.now()+".piq");
            if (Files.exists(target)) return;
            try (var connection = Objects.requireNonNull(db.getDataSource()).getConnection()) {
                save(connection, master, target);
            }
            LOG.info("Local encrypted backup completed for {}",LocalDate.now());
        } catch (Exception failure) {
            LOG.error("Local backup failed ({}). Check disk space and data/backups permissions.",failure.getClass().getSimpleName());
        }
    }

    public static void save(Connection connection, String master, Path target) throws Exception {
        Files.createDirectories(target.getParent());
        if (Files.exists(target)) throw new FileAlreadyExistsException(target.toString());
        Path partial=Files.createTempFile(target.getParent(), "backup-", ".partial");
        try {
            byte[] nonce=new byte[12];
            new SecureRandom().nextBytes(nonce);
            var encrypt=cipher(Cipher.ENCRYPT_MODE,master,nonce);
            try (var out=new BufferedOutputStream(Files.newOutputStream(partial));
                 var statement=connection.createStatement();
                 var rows=statement.executeQuery("SCRIPT")) {
                out.write(HEADER);
                out.write(nonce);
                while(rows.next()) {
                    byte[] block=encrypt.update((rows.getString(1)+"\n").getBytes(StandardCharsets.UTF_8));
                    if(block!=null)out.write(block);
                }
                out.write(encrypt.doFinal());
            }
            Files.move(partial,target,StandardCopyOption.ATOMIC_MOVE);
        } finally { Files.deleteIfExists(partial); }
    }

    // Authenticate the entire script before creating the destination or executing any SQL.
    public static void restore(Path archive, String master, Path destination) throws Exception {
        if (Files.exists(destination)) throw new FileAlreadyExistsException("Choose a new restore directory");
        byte[] data=Files.readAllBytes(archive);
        if(data.length<HEADER.length+28 || !Arrays.equals(HEADER,Arrays.copyOf(data,HEADER.length)))
            throw new IOException("Invalid archive header");
        byte[] nonce=Arrays.copyOfRange(data,HEADER.length,HEADER.length+12);
        int offset=HEADER.length+12;
        byte[] sql=cipher(Cipher.DECRYPT_MODE,master,nonce).doFinal(data,offset,data.length-offset);
        try {
            String name=destination.toAbsolutePath().normalize().resolve("workspace").toString().replace('\\','/');
            if(name.contains(";"))throw new IOException("Unsupported restore path");
            Files.createDirectory(destination);
            try(var connection=DriverManager.getConnection("jdbc:h2:workspace:"+name+
                    ";NON_KEYWORDS=DAY;MODE=PostgreSQL;DATABASE_TO_LOWER=TRUE;WRITE_DELAY=0","sa","");
                var reader=new InputStreamReader(new ByteArrayInputStream(sql),StandardCharsets.UTF_8)) {
                RunScript.execute(connection,reader);
                try(var check=connection.createStatement()) {
                    if(check.executeUpdate("update readiness_probe set checked=1-checked where id=1")!=1)
                        throw new SQLException("Restore is not writable");
                }
            }
        } finally { Arrays.fill(sql,(byte)0); }
    }
}
