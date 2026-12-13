"""Run the actual pre-push scanner against disposable Git objects."""
import subprocess
import sys
import tempfile
from pathlib import Path

scanner = Path(__file__).with_name('scan_secrets.py').resolve()

def verify():
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as name:
        folder = Path(name)
        def git(*args):
            return subprocess.check_output(["git", *args], cwd=folder, text=True).strip()
        def commit(value):
            (folder / "sample.txt").write_text(value, encoding="utf8")
            git("add","sample.txt")
            git("-c","user.name=Test","-c","user.email=test@example.invalid","commit","-q","-m","fixture")
            return git("rev-parse","HEAD")
        def check(local, remote, expected):
            result = subprocess.run([sys.executable, str(scanner), "--pre-push"], cwd=folder,
                input=f"refs/heads/main {local} refs/heads/main {remote}\n", text=True, capture_output=True)
            assert result.returncode == expected, result.stderr
            assert "not-a-real" not in result.stderr
        git("init","-q")
        clean=commit("public")
        check(clean,"0"*40,0)
        commit("PORTFOLIO_ALERT_TOKEN="+"not-a-real-credential")
        final=commit("clean again")
        check(final,clean,1)
        check("0"*40,final,0)
        print("PASS: pre-push scan rejected an intermediate secret without exposing its value")

if __name__=="__main__":
    verify()
