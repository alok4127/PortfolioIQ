"""Build and verify a separate, disposable PostgreSQL deployment on loopback."""
import base64
import os
from pathlib import Path
import secrets
import subprocess
from smoke import main


def verify():
    root = Path(__file__).resolve().parents[1]
    project = "portfolioiq-check-" + secrets.token_hex(6)
    env = dict(os.environ, PORTFOLIO_SECURITY_KEY=base64.b64encode(os.urandom(32)).decode(), PORTFOLIO_ALERT_URL="", PORTFOLIO_ALERT_TOKEN="", PORTFOLIO_REQUIRE_MFA="false", HOST_PORT="0", POSTGRES_PASSWORD=secrets.token_hex(32),
               ALPACA_API_KEY="", ALPACA_API_SECRET="", ALPHA_VANTAGE_API_KEY="",
               COOKIE_SECURE="false")
    command = ["docker", "compose", "-p", project, "-f", "docker-compose.yml"]

    def compose(*args, capture=False, check=True):
        return subprocess.run([*command, *args], env=env, cwd=root, check=check,
                              stdout=subprocess.PIPE if capture else None, text=True)

    compose("config", "--quiet")
    if subprocess.run(["docker", "info", "--format", "{{.ServerVersion}}"]).returncode:
        raise SystemExit("Docker engine unavailable. Wait for Docker Desktop to show Engine running and retry.")
    try:
        compose("up", "--build", "-d", "--wait", "--wait-timeout", "180")
        address = compose("port", "app", "8090", capture=True).stdout.strip()
        host, port = address.rsplit(":", 1)
        if host != "127.0.0.1" or not port.isdigit():
            raise RuntimeError("Expected a loopback-only Docker port")
        main("http://" + address)
    except Exception:
        compose("logs", "--tail", "60", check=False)
        raise
    finally:
        compose("down", "--volumes", "--rmi", "local")


if __name__ == "__main__":
    verify()
