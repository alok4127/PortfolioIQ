package io.portfolioiq.api;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;
import javax.crypto.Cipher;
import javax.crypto.Mac;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.SecretKeySpec;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.time.Instant;
import java.util.Base64;
import java.util.HexFormat;

@Component
public class Authenticator {
    private static final SecureRandom RANDOM = new SecureRandom();
    private static final String BASE32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
    private final byte[] key;
    final boolean required;

    Authenticator(@Value("${PORTFOLIO_SECURITY_KEY:}") String encoded,
                  @Value("${PORTFOLIO_REQUIRE_MFA:false}") boolean required) {
        this.required = required;
        key = encoded.isBlank() ? null : Base64.getDecoder().decode(encoded);
        if (key != null && key.length != 32) throw new IllegalStateException("PORTFOLIO_SECURITY_KEY must be 32 bytes in base64");
        if (required && key == null) throw new IllegalStateException("MFA enforcement requires PORTFOLIO_SECURITY_KEY");
    }

    public static void verifyLegacyKey(byte[] master,long account,String token) {
        try {
            var original = new Authenticator(Base64.getEncoder().encodeToString(master),false);
            original.decrypt(account,token);
        } catch (Exception mismatch) {
            throw new IllegalStateException("Existing authenticator could not be opened. Restore the original encryption key.");
        }
    }

    boolean configured() { return key != null; }

    static byte[] randomBytes(int count) {
        byte[] bytes = new byte[count];
        RANDOM.nextBytes(bytes);
        return bytes;
    }

    String newSecret() {
        byte[] bytes = randomBytes(20);
        StringBuilder text = new StringBuilder();
        int buffer = 0, bits = 0;
        for (byte b : bytes) {
            buffer = (buffer << 8) | (b & 255);
            bits += 8;
            while (bits >= 5) {
                text.append(BASE32.charAt((buffer >> (bits - 5)) & 31));
                bits -= 5;
            }
        }
        return text.toString();
    }

    static byte[] decodeBase32(String secret) {
        ByteBuffer bytes = ByteBuffer.allocate(secret.length() * 5 / 8);
        int buffer = 0, bits = 0;
        for (char c : secret.toCharArray()) {
            int digit = BASE32.indexOf(c);
            if (digit < 0) throw new IllegalArgumentException("Invalid authenticator secret");
            buffer = (buffer << 5) | digit;
            bits += 5;
            if (bits >= 8) {
                bytes.put((byte)(buffer >> (bits - 8)));
                bits -= 8;
            }
        }
        return bytes.array();
    }

    static String code(String secret, long step) throws Exception {
        Mac mac = Mac.getInstance("HmacSHA1");
        mac.init(new SecretKeySpec(decodeBase32(secret), "HmacSHA1"));
        byte[] digest = mac.doFinal(ByteBuffer.allocate(8).putLong(step).array());
        int offset = digest[digest.length - 1] & 15;
        int value = ByteBuffer.wrap(digest, offset, 4).getInt() & 0x7fffffff;
        return String.format(java.util.Locale.ROOT, "%06d", value % 1000000);
    }

    long matchingStep(String secret, String supplied, long previous) throws Exception {
        if (supplied == null || !supplied.matches("[0-9]{6}")) return -1;
        long current = Instant.now().getEpochSecond() / 30;
        for (long step = current - 1; step <= current + 1; step++) {
            if (step > previous && MessageDigest.isEqual(code(secret, step).getBytes(StandardCharsets.US_ASCII),
                    supplied.getBytes(StandardCharsets.US_ASCII))) return step;
        }
        return -1;
    }

    String encrypt(long owner, String secret) throws Exception {
        byte[] nonce = randomBytes(12);
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.ENCRYPT_MODE, new SecretKeySpec(key, "AES"), new GCMParameterSpec(128, nonce));
        cipher.updateAAD(ByteBuffer.allocate(8).putLong(owner).array());
        byte[] encrypted = cipher.doFinal(secret.getBytes(StandardCharsets.US_ASCII));
        return Base64.getEncoder().encodeToString(ByteBuffer.allocate(nonce.length + encrypted.length).put(nonce).put(encrypted).array());
    }

    String decrypt(long owner, String encrypted) throws Exception {
        if (!configured()) throw new IllegalStateException("Authenticator encryption key unavailable");
        ByteBuffer bytes = ByteBuffer.wrap(Base64.getDecoder().decode(encrypted));
        byte[] nonce = new byte[12];
        bytes.get(nonce);
        byte[] payload = new byte[bytes.remaining()];
        bytes.get(payload);
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.DECRYPT_MODE, new SecretKeySpec(key, "AES"), new GCMParameterSpec(128, nonce));
        cipher.updateAAD(ByteBuffer.allocate(8).putLong(owner).array());
        return new String(cipher.doFinal(payload), StandardCharsets.US_ASCII);
    }

    static String recoveryCode() { return HexFormat.of().formatHex(randomBytes(16)); }
    static String recoveryDigest(String code) throws Exception {
        return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(code.getBytes(StandardCharsets.US_ASCII)));
    }
}
