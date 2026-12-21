"""Check the packaged alert queue over loopback TLS with disposable keys and data."""
import json
import os
from pathlib import Path
from queue import Queue
import secrets
import shutil
import ssl
import subprocess
import tempfile
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from unittest.mock import patch
from smoke import client
from test_recovery import start, stop


def verify():
    token = secrets.token_hex(32)
    events = Queue()

    class Receiver(BaseHTTPRequestHandler):
        def log_message(self, *args):
            pass

        def do_POST(self):
            if self.path != "/events" or self.headers.get("Authorization") != "Bearer " + token:
                self.send_error(403)
                return
            payload = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
            self.send_response(204)
            self.end_headers()
            events.put((self.headers.get("Idempotency-Key"), payload))

    with tempfile.TemporaryDirectory(prefix="portfolioiq-alert-", ignore_cleanup_errors=True) as temp:
        root = Path(temp)
        openssl = shutil.which("openssl")
        if not openssl:
            raise RuntimeError("OpenSSL is required for the temporary TLS certificate")
        subprocess.run([openssl, "req", "-newkey", "rsa:2048", "-nodes", "-x509", "-days", "1",
                        "-subj", "/CN=localhost", "-addext", "subjectAltName=IP:127.0.0.1",
                        "-out", "test.crt", "-keyout", "test.key"], cwd=root, check=True,
                       stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)
        keytool = str(Path(os.environ["JAVA_HOME"]) / "bin/keytool") if os.environ.get("JAVA_HOME") else "keytool"
        subprocess.run([keytool, "-importcert", "-noprompt", "-alias", "local", "-file", "test.crt",
                        "-keystore", "local.p12", "-storepass", "changeit"], cwd=root, check=True)
        tls = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
        tls.minimum_version = ssl.TLSVersion.TLSv1_2
        tls.load_cert_chain(root / "test.crt", root / "test.key")
        with ThreadingHTTPServer(("127.0.0.1", 0), Receiver) as listener:
            listener.socket = tls.wrap_socket(listener.socket, server_side=True)
            threading.Thread(target=listener.serve_forever, daemon=True).start()
            server = None
            try:
                options = "-Djavax.net.ssl.trustStore=local.p12 -Djavax.net.ssl.trustStorePassword=changeit"
                with patch.dict(os.environ, {"JAVA_TOOL_OPTIONS": options}):
                    server, base = start(root, "alerts.log", test_receiver=(listener.server_port, token))
                user = client(base)
                name = "test_" + secrets.token_hex(6)
                user("/api/session/register", {"username": name, "password": secrets.token_hex(18)})
                user("/api/session/logout", {})
                user("/api/session/login", {"username": name, "password": secrets.token_hex(18)}, expected=401)
                key, body = events.get(timeout=50)
                assert set(body) == {"eventId", "accountId", "event", "occurredAt"}
                assert body["event"] == "Failed sign-in" and key == "portfolioiq-" + str(body["eventId"])
                print("PASS: actual queued alert delivered over authenticated loopback HTTPS")
            finally:
                stop(server)
                listener.shutdown()


if __name__ == "__main__":
    verify()
