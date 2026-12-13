"""Verify actual persistence, forced restart and restoration using disposable H2 files."""
import base64
import os
from pathlib import Path
import re
import shutil
import subprocess
import tempfile
import time
from urllib.request import urlopen
from urllib.error import HTTPError
from uuid import uuid4
from smoke import client

ROOT = Path(__file__).resolve().parents[1]
JAR = ROOT / "backend/target/portfolioiq-1.0.0-exec.jar"
JAVA = str(Path(os.environ["JAVA_HOME"]) / "bin/java") if "JAVA_HOME" in os.environ else "java"


TEST_KEY = base64.b64encode(os.urandom(32)).decode()

class WriteUnavailable(RuntimeError):
    pass

def start(directory, log_name, *, test_receiver=None):
    log = directory / log_name
    env = dict(os.environ, PORTFOLIO_SECURITY_KEY=TEST_KEY, PORTFOLIO_ALERT_URL="", PORTFOLIO_ALERT_TOKEN="", PORT="0", BIND_ADDRESS="127.0.0.1", COOKIE_SECURE="false",
               ALPHA_VANTAGE_API_KEY="", ALPACA_API_KEY="", ALPACA_API_SECRET="",
               PORTFOLIO_REQUIRE_MFA="false",
               DATABASE_URL="jdbc:h2:workspace:./workspace;MODE=PostgreSQL;DATABASE_TO_LOWER=TRUE;NON_KEYWORDS=DAY;WRITE_DELAY=0")
    if test_receiver is not None:
        port, token = test_receiver
        env.update(PORTFOLIO_ALERT_URL=f"https://127.0.0.1:{int(port)}/events", PORTFOLIO_ALERT_TOKEN=token)
    with log.open("wb") as output:
        server = subprocess.Popen([JAVA, "-jar", str(JAR)], cwd=directory, env=env,
                                  stdout=output, stderr=subprocess.STDOUT)
    try:
        deadline = time.monotonic() + 60
        while server.poll() is None and time.monotonic() < deadline:
            logs = log.read_text(errors="replace")
            match = re.search(r"Tomcat started on port (\d+)", logs)
            if match:
                base = "http://127.0.0.1:" + match.group(1)
                try:
                    with urlopen(base + "/api/health", timeout=2) as response:
                        if response.status == 200:
                            return server, base
                except HTTPError as failure:
                    if failure.code == 503 and "Started PortfolioApplication" in logs:
                        raise WriteUnavailable("Database returned HTTP 503 after startup")
                except OSError:
                    pass
            time.sleep(.25)
        raise RuntimeError(log.read_text(errors="replace")[-3000:])
    except Exception:
        stop(server, forced=True)
        raise


def stop(server, forced=False):
    if server and server.poll() is None:
        if forced:
            server.kill()
        else:
            server.terminate()
        server.wait(timeout=20)


def verify():
    # A persistent, disposable database and a separate restored copy.
    with tempfile.TemporaryDirectory(prefix="portfolioiq-recovery-", ignore_cleanup_errors=True) as name:
        directory = Path(name)
        restored = directory / "restored"
        restored.mkdir()
        server = None
        username = "restart_" + uuid4().hex[:16]
        credentials = {"username": username, "password": uuid4().hex}
        try:
            server, base = start(directory, "first.log")
            user = client(base)
            assert user("/api/session/register", credentials)["signedIn"]
            config = {"name": "Persistent test", "currency": "USD", "benchmark": "IQ100", "sample": True}
            pid = user("/api/portfolios", config)["id"]
            value = user(f"/api/portfolios/{pid}/valuation")["total"]
            stop(server, forced=True)
            # Simulate the next day's launch without modifying the original archive.
            backups = directory / "data" / "backups"
            initial = next(backups.glob("*.piq"))
            initial.rename(directory / "initial.piq")
            with (directory / "workspace.mv.db").open("r+b"):
                pass # establish OS-level write access before opening H2
            try:
                server, base = start(directory, "restart.log")
            except WriteUnavailable as problem:
                # Preserve the failed database and exercise recovery separately.
                print("FAIL: original database reopened without write readiness", flush=True)
                shutil.copyfile(directory / "workspace.mv.db", restored / "workspace.mv.db")
                server, base = start(restored, "restore.log")
                user = client(base)
                assert user("/api/session/login", credentials)["signedIn"]
                assert user(f"/api/portfolios/{pid}/valuation")["total"] == value
                user("/api/portfolios", dict(config, name="After restore"))
                print("PASS: isolated copy preserved records and accepted writes", flush=True)
                raise problem
            user = client(base)
            assert user("/api/session/login", credentials)["signedIn"]
            assert user(f"/api/portfolios/{pid}/valuation")["total"] == value
            user("/api/portfolios", dict(config, name="After restart"))
            print("PASS: forced restart retained records and accepted a new write", flush=True)
            stop(server)
            shutil.copy2(directory / "workspace.mv.db", restored / "workspace.mv.db")
            server, base = start(restored, "restore.log")
            user = client(base)
            assert user("/api/session/login", credentials)["signedIn"]
            assert user(f"/api/portfolios/{pid}/valuation")["total"] == value
            assert any(row["name"] == "After restart" for row in user("/api/portfolios"))
            user("/api/portfolios", dict(config, name="After restore"))
            print("PASS: separate backup restored and accepted a new write", flush=True)
            stop(server)
            encrypted = next(backups.glob("*.piq"))
            assert username.encode() not in encrypted.read_bytes()
            destination = directory / "recovered"
            def recover(key, target):
                return subprocess.run([JAVA, "-jar", str(JAR), "--restore-local", str(encrypted), str(target)],
                                      cwd=directory, env=dict(os.environ, PORTFOLIO_SECURITY_KEY=key),
                                      capture_output=True, text=True, timeout=45)
            invalid = recover(base64.b64encode(os.urandom(32)).decode(), destination)
            assert invalid.returncode != 0 and not destination.exists()
            result = recover(TEST_KEY, destination)
            assert result.returncode == 0, result.stderr[-900:]
            assert recover(TEST_KEY, destination).returncode != 0
            server, base = start(destination, "restored-encrypted.log")
            user = client(base)
            assert user("/api/session/login", credentials)["signedIn"]
            assert user(f"/api/portfolios/{pid}/valuation")["total"] == value
            user("/api/portfolios", dict(config, name="New encrypted restore write"))
            print("PASS: scheduled local archive restored, rejected wrong key and refused overwrite", flush=True)
        finally:
            stop(server)


if __name__ == "__main__":
    verify()
