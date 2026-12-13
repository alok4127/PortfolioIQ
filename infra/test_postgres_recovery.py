"""Disposable PostgreSQL Compose restart and restore checks."""
import argparse
import os
import tempfile
import time
from urllib.request import urlopen
from backup_postgres import backup
from pathlib import Path
import subprocess
from uuid import uuid4
from smoke import client

ROOT = Path(__file__).resolve().parents[1]


def verify(base, command):
    def compose(*args, **kwargs):
        return subprocess.run([*command, *args], cwd=ROOT, check=True, **kwargs)

    user = client(base)
    credentials = {"username": "recovery_" + uuid4().hex[:16], "password": uuid4().hex}
    assert user("/api/session/register", credentials)["signedIn"]
    config = {"name": "Persistent recovery test", "currency": "USD", "benchmark": "IQ100", "sample": True}
    pid = user("/api/portfolios", config)["id"]
    value = user(f"/api/portfolios/{pid}/valuation")["total"]
    compose("restart", "db", "app")
    compose("up", "-d", "--wait", "--wait-timeout", "180")
    user = client(base)
    assert user("/api/session/login", credentials)["signedIn"]
    assert user(f"/api/portfolios/{pid}/valuation")["total"] == value
    user("/api/portfolios", dict(config, name="After PostgreSQL restart"))
    print("PASS: PostgreSQL restart retained portfolio records and accepted a write", flush=True)

    restored = "piq_restore_" + uuid4().hex[:12]
    compose("exec", "-T", "db", "createdb", "-U", "portfolioiq", restored)
    try:
        with tempfile.TemporaryDirectory(prefix="piq-drill-") as directory:
            recipient=os.environ["BACKUP_TEST_RECIPIENT"]
            archive=backup(recipient,Path(directory),command)
            with archive.open("rb") as encrypted:
                header=encrypted.read(5)
            if header==b"PGDMP":
                raise RuntimeError("Expected encrypted archive")
            decrypt=subprocess.Popen(["gpg","--batch","--decrypt",str(archive)],stdout=subprocess.PIPE)
            try:
                result=subprocess.run([*command,"exec","-T","db","pg_restore","-U","portfolioiq",
                                       "--exit-on-error","--single-transaction","-d",restored],cwd=ROOT,stdin=decrypt.stdout)
            finally:
                decrypt.stdout.close()
                exit_code=decrypt.wait()
            assert exit_code==0 and result.returncode==0
        sql = f"select count(*) from portfolio where id={int(pid)} and private_name is not null and exists (select 1 from holding where portfolio_id={int(pid)} and private_data is not null and quantity is null)"
        count = compose("exec", "-T", "db", "psql", "-U", "portfolioiq", "-d", restored, "-Atc", sql,
                        capture_output=True, text=True).stdout.strip()
        assert count == "1"
        compose("exec", "-T", "db", "psql", "-U", "portfolioiq", "-d", restored,
                "-v", "ON_ERROR_STOP=1", "-c", "update readiness_probe set checked=1-checked where id=1")
        container="piq_verify_"+uuid4().hex[:12]
        compose("run","-d","--no-deps","--name",container,"-p","127.0.0.1::8090",
                "-e","DATABASE_URL=jdbc:postgresql://db:5432/"+restored,"app")
        try:
            port=subprocess.check_output(["docker","port",container,"8090/tcp"],text=True).strip()
            assert port.startswith("127.0.0.1:") and port.split(":")[1].isdigit()
            target="http://"+port
            deadline=time.monotonic()+120
            while time.monotonic()<deadline:
                try:
                    with urlopen(target+"/api/health",timeout=3) as health:
                        if health.status==200:
                            break
                except OSError:
                    time.sleep(1)
            else:
                raise RuntimeError("Restored service did not become writable")
            recovered=client(target)
            assert recovered("/api/session/login",credentials)["signedIn"]
            assert recovered(f"/api/portfolios/{pid}/valuation")["total"]==value
            recovered("/api/portfolios",dict(config,name="After encrypted restore"))
            print("PASS: verified sign-in, valuation and writes after encrypted restore",flush=True)
        finally:
            subprocess.run(["docker","rm","-f",container],check=True)
    finally:
        compose("exec", "-T", "db", "dropdb", "-U", "portfolioiq", restored)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("base")
    parser.add_argument("--disposable", action="store_true", required=True,
                        help="Confirm the Compose stack contains disposable test data")
    args = parser.parse_args()
    verify(args.base, ["docker", "compose"])
