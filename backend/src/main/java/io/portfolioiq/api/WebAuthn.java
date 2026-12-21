package io.portfolioiq.api;

import tools.jackson.core.StreamReadFeature;
import tools.jackson.databind.json.JsonMapper;
import tools.jackson.databind.ObjectMapper;
import java.math.BigInteger;
import java.nio.ByteBuffer;
import java.security.*;
import java.security.spec.*;
import java.util.*;
import static java.nio.charset.StandardCharsets.UTF_8;

/** Narrow WebAuthn profile: discoverable, user-verified ES256 credentials, none attestation. */
final class WebAuthn {
    private static final ObjectMapper JSON = JsonMapper.builder().enable(StreamReadFeature.STRICT_DUPLICATE_DETECTION)
            .enable(tools.jackson.databind.DeserializationFeature.FAIL_ON_TRAILING_TOKENS).build();
    record Response(String clientDataJSON, String attestationObject, String authenticatorData,
                    String signature, String userHandle) {}
    record Credential(String id, String rawId, String type, Response response) {}
    record Verified(String publicKey, long count, boolean eligible) {}

    static String encode(byte[] data) { return Base64.getUrlEncoder().withoutPadding().encodeToString(data); }
    private static void check(boolean valid) {
        if (!valid) throw new IllegalArgumentException("Invalid passkey response");
    }
    private static byte[] decode(String s) {
        check(s != null && !s.isEmpty() && s.length() <= 32768);
        byte[] data = Base64.getUrlDecoder().decode(s);
        check(encode(data).equals(s));
        return data;
    }

    static Verified verify(Credential credential, String challenge, String origin, String rp,
                           String storedKey, String handle) throws Exception {
        boolean create = storedKey == null;
        check("public-key".equals(credential.type()) && credential.id().equals(credential.rawId()));
        byte[] id = decode(credential.id());
        check(id.length <= 1023);
        Response response = credential.response();
        byte[] client = decode(response.clientDataJSON());
        var data = JSON.readTree(client);
        check((create ? "webauthn.create" : "webauthn.get").equals(data.path("type").stringValue()));
        check(origin.equals(data.path("origin").stringValue()) && challenge.equals(data.path("challenge").stringValue()));
        check(!data.has("topOrigin") && (!data.has("crossOrigin") || data.path("crossOrigin").isBoolean() && !data.path("crossOrigin").booleanValue()));
        byte[] auth;
        if (create) {
            var buffer = ByteBuffer.wrap(decode(response.attestationObject()));
            var attestation = (Map<?,?>)read(buffer, 0);
            check(!buffer.hasRemaining() && "none".equals(attestation.get("fmt")) && Map.of().equals(attestation.get("attStmt")));
            auth = (byte[])attestation.get("authData");
        } else {
            check(handle.equals(response.userHandle()));
            auth = decode(response.authenticatorData());
        }
        var digest = MessageDigest.getInstance("SHA-256");
        var buffer = ByteBuffer.wrap(auth);
        check(MessageDigest.isEqual(digest.digest(rp.getBytes(UTF_8)), Arrays.copyOf(auth,32)));
        buffer.position(32);
        int flags = buffer.get() & 255;
        boolean eligible = (flags & 8) != 0;
        check((flags & 5) == 5 && ((flags & 64) != 0) == create && (eligible || (flags & 16) == 0));
        long count = Integer.toUnsignedLong(buffer.getInt());
        var factory = KeyFactory.getInstance("EC");
        if (create) {
            buffer.position(buffer.position() + 16);
            check(Short.toUnsignedInt(buffer.getShort()) == id.length);
            byte[] actual = new byte[id.length];
            buffer.get(actual);
            check(MessageDigest.isEqual(actual,id));
            var cose = (Map<?,?>)read(buffer,0);
            check(cose.size() == 5 && Integer.valueOf(2).equals(cose.get(1)) && Integer.valueOf(-7).equals(cose.get(3))
                    && Integer.valueOf(1).equals(cose.get(-1)));
            byte[] x = (byte[])cose.get(-2), y = (byte[])cose.get(-3);
            check(x.length == 32 && y.length == 32);
            var params = AlgorithmParameters.getInstance("EC");
            params.init(new ECGenParameterSpec("secp256r1"));
            var spec = params.getParameterSpec(ECParameterSpec.class);
            var point = new ECPoint(new BigInteger(1,x), new BigInteger(1,y));
            var curve = spec.getCurve();
            var prime = ((ECFieldFp)curve.getField()).getP();
            var px = point.getAffineX();
            var py = point.getAffineY();
            check(px.compareTo(prime)<0 && py.compareTo(prime)<0 &&
                    py.pow(2).mod(prime).equals(px.pow(3).add(curve.getA().multiply(px)).add(curve.getB()).mod(prime)));
            storedKey = encode(factory.generatePublic(new ECPublicKeySpec(point,spec)).getEncoded());
        } else {
            var verifier = Signature.getInstance("SHA256withECDSA");
            verifier.initVerify(factory.generatePublic(new X509EncodedKeySpec(decode(storedKey))));
            verifier.update(auth);
            verifier.update(digest.digest(client));
            check(verifier.verify(decode(response.signature())));
        }
        if ((flags & 128) != 0) check(read(buffer,0) instanceof Map);
        check(!buffer.hasRemaining());
        return new Verified(storedKey,count,eligible);
    }

    // Definite-length CBOR subset used by none attestation and EC2 keys. Bound all allocations.
    private static Object read(ByteBuffer b,int depth) {
        check(depth <= 4);
        int tag = b.get() & 255, kind = tag >> 5, n = tag & 31;
        if (tag == 244 || tag == 245) return tag == 245;
        if (n == 24) n = b.get() & 255;
        else if (n == 25) n = Short.toUnsignedInt(b.getShort());
        else check(n < 24);
        if (kind == 0) return n;
        if (kind == 1) return -1-n;
        if (kind == 2 || kind == 3) {
            check(n <= b.remaining());
            byte[] bytes = new byte[n];
            b.get(bytes);
            return kind == 2 ? bytes : new String(bytes, UTF_8);
        }
        check(kind == 5 && n <= 32);
        var fields = new HashMap<Object,Object>();
        for(int i=0;i<n;i++) {
            var key = read(b,depth+1);
            check((key instanceof String || key instanceof Integer) && fields.put(key,read(b,depth+1)) == null);
        }
        return fields;
    }
}
