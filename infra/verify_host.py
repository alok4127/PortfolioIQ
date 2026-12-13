"""Read-only checks on a deployed HTTPS + Compose host. Never print keys, trades or accounts."""
import argparse
from datetime import datetime, timezone
import json
import math
from pathlib import Path
import subprocess
import time
from urllib.parse import urlsplit
from urllib.request import HTTPRedirectHandler, build_opener

ROOT = Path(__file__).resolve().parents[1]
EXPECTED = {"SPY", "AAPL", "IBM", "MSFT"}


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


def read_api(origin, path):
    with build_opener(NoRedirect).open(origin + "/api/" + path, timeout=12) as response:
        if response.status != 200 or response.headers.get_content_type() != "application/json":
            raise ValueError("Unexpected service response")
        return json.loads(response.read(262144))


def fresh_equities(data, now):
    if data.get("status") != "Latest reported IEX trades":
        return False
    rows = data.get("trades", [])
    if len(rows) != len(EXPECTED) or {r["symbol"] for r in rows} != EXPECTED:
        return False
    for row in rows:
        stamp = datetime.fromisoformat(row["time"].replace("Z", "+00:00"))
        price = row["price"]
        if type(price) not in (int, float) or not math.isfinite(price) or price <= 0:
            return False
        if not -5 <= (now - stamp).total_seconds() <= 60:
            return False
    return True


def command(*args):
    return subprocess.run(args, check=True, cwd=ROOT, capture_output=True, text=True, timeout=20).stdout.strip()


def sql_truth(sql):
    return command("docker", "compose", "-f", "docker-compose.yml", "-f", "compose.https.yml",
                   "exec", "-T", "db", "psql", "-X", "-U", "portfolioiq", "-d", "portfolioiq",
                   "-At", "-v", "ON_ERROR_STOP=1", "-c", sql) == "t"


def recent_archive(folder):
    now = time.time()
    for path in folder.glob("portfolioiq-*.dump.gpg"):
        if path.is_symlink() or not path.is_file():
            continue
        info = path.stat()
        if info.st_size > 0 and 0 <= now - info.st_mtime <= 26 * 3600:
            return True
    return False


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("origin", help="Exact PortfolioIQ HTTPS origin")
    parser.add_argument("--backup-directory", type=Path, required=True)
    args = parser.parse_args()
    parsed = urlsplit(args.origin)
    if parsed.scheme != "https" or not parsed.hostname or parsed.username is not None or args.origin != "https://" + parsed.netloc:
        parser.error("Supply an HTTPS origin without credentials, path, query or fragment")
    checks = [
        ("Write readiness", lambda: read_api(args.origin, "health").get("status") == "UP"),
        ("All four IEX symbols have recent trades", lambda: fresh_equities(
            read_api(args.origin, "market-data/trades"), datetime.now(timezone.utc))),
        ("Webhook delivery in the past day and no overdue retries", lambda: sql_truth(
            "select exists(select 1 from alert_delivery where delivered_at >= now()-interval '24 hours') "
            "and not exists(select 1 from alert_delivery where delivered_at is null and next_attempt < now()-interval '2 minutes')")),
        ("Passkey sign-in in the past day", lambda: sql_truth(
            "select exists(select 1 from account_event where event='Signed in with passkey' and created_at >= now()-interval '24 hours')")),
        ("Backup timer enabled and active", lambda: command("systemctl", "is-enabled", "portfolioiq-backup.timer") == "enabled"
         and command("systemctl", "is-active", "portfolioiq-backup.timer") == "active"),
        ("Backup service succeeded and a recent archive exists", lambda:
            command("systemctl", "show", "-p", "Result", "--value", "portfolioiq-backup.service") == "success"
            and recent_archive(args.backup_directory)),
    ]
    passed = True
    for label, check in checks:
        try:
            ok = check()
        except (OSError, subprocess.SubprocessError, ValueError, KeyError, TypeError, AttributeError, OverflowError):
            ok = False
        print("PASS" if ok else "UNVERIFIED", label)
        passed = passed and ok
    return 0 if passed else 1


if __name__ == "__main__":
    raise SystemExit(main())
