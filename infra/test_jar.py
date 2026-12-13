"""Start the packaged app on an ephemeral port and verify it against an empty database."""
import base64
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile
import time
from urllib.request import urlopen
from smoke import main


def verify():
    root = Path(__file__).resolve().parents[1]
    jar = root / "backend/target/portfolioiq-1.0.0-exec.jar"
    java = str(Path(os.environ["JAVA_HOME"]) / "bin/java") if "JAVA_HOME" in os.environ else "java"
    env = dict(os.environ, PORTFOLIO_SECURITY_KEY=base64.b64encode(os.urandom(32)).decode(), PORTFOLIO_ALERT_URL="", PORTFOLIO_ALERT_TOKEN="", PORTFOLIO_REQUIRE_MFA="false", PORTFOLIO_ORIGIN="", PORT="0", BIND_ADDRESS="127.0.0.1", ALPHA_VANTAGE_API_KEY="",
               ALPACA_API_KEY="", ALPACA_API_SECRET="", COOKIE_SECURE="false",
               DATABASE_URL="jdbc:h2:mem:smoke;MODE=PostgreSQL;DATABASE_TO_LOWER=TRUE;NON_KEYWORDS=DAY")
    (root / ".local").mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(dir=root / ".local", ignore_cleanup_errors=True) as temp:
        log = Path(temp) / "server.log"
        with log.open("wb") as output:
            server = subprocess.Popen([java, "-jar", str(jar)], cwd=temp, env=env, stdout=output,
                                      stderr=subprocess.STDOUT)
            try:
                deadline = time.monotonic() + 60
                while time.monotonic() < deadline and server.poll() is None:
                    match = re.search(r"Tomcat started on port (\d+)", log.read_text(errors="replace"))
                    if match:
                        base = "http://127.0.0.1:" + match.group(1)
                        with urlopen(base + "/api/portfolios", timeout=5) as response:
                            if response.read().strip() != b"[]":
                                break
                    time.sleep(.25)
                else:
                    raise RuntimeError(log.read_text(errors="replace")[-3000:])
                main(base)
                if len(sys.argv) > 1 and sys.argv[1] == "--browser":
                    subprocess.run(["node",str(root / "infra/browser_check.mjs"),sys.argv[2],str(Path(temp)/"profile"),
                                    base.replace("127.0.0.1","localhost"),str(root/".local/visual")],check=True,timeout=120)
                elif len(sys.argv) > 1:
                    screenshot = Path(temp) / "overview.png"
                    subprocess.run([sys.argv[1], "--headless", "--disable-gpu", "--no-first-run",
                                    "--user-data-dir=" + str(Path(temp) / "browser"), "--window-size=1440,1080",
                                    "--virtual-time-budget=5000", "--hide-scrollbars",
                                    "--screenshot=" + str(screenshot), base + "/overview"],
                                   check=True, timeout=40)
                    deadline = time.monotonic() + 25
                    while time.monotonic() < deadline:
                        if screenshot.exists() and screenshot.read_bytes().endswith(b"IEND\xaeB`\x82"):
                            break
                        time.sleep(.25)
                    else:
                        raise RuntimeError("Browser did not produce a complete screenshot")
                    (root / "docs").mkdir(exist_ok=True)
                    (root / "docs/overview.png").write_bytes(screenshot.read_bytes())
            finally:
                server.terminate()
                server.wait(timeout=20)


if __name__ == "__main__":
    verify()
