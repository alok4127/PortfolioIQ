"""Scan the outgoing Git objects or an explicit source manifest. Never print matches."""
from pathlib import Path
import re
import subprocess
import sys

SECRET = re.compile(rb"""(?mx)
    -----BEGIN[ ](?:[A-Z0-9]+[ ])*PRIVATE[ ]KEY-----
    |(?:github_pat_|gh[pousr]_|sk-proj-|AKIA|ASIA)[a-zA-Z0-9_-]{16,}
    |(?:xox[baprs]-|AIza)[A-Za-z0-9_-]{24,}
    |(?:postgres(?:ql)?|https?)://[^/\s:@]+:[^/\s@]+@
    |^\s*(?:export\s+)?(?:PORTFOLIO_SECURITY_KEY|PORTFOLIO_ALERT_TOKEN|ALPACA_API_(?:KEY|SECRET)|ALPHA_VANTAGE_API_KEY|POSTGRES_PASSWORD)[ \t]*=[ \t]*["']?[^\s$"']{6,}
    """)
BLOCKED = re.compile(r"(^|/)(?:\.env(?:\..+)?|data/.*|security\.key|[^/]+\.(?:mv\.db|pem|p12|pfx|gpg|dump|zip|piq|partial|trace\.db))$",re.I)

def scan(name, data):
    if (BLOCKED.search(name) and Path(name).name != ".env.example") or SECRET.search(data):
        raise SystemExit("Potential secret or private file. Review " + name)

def git(*args):
    return subprocess.check_output(["git", *args])

def pre_push(lines):
    seen=set()
    for line in lines:
        _, local, _, remote=line.split()
        if set(local)=={"0"}:
            continue
        if not re.fullmatch("[a-f0-9]{40,64}",local) or not re.fullmatch("[a-f0-9]{40,64}",remote):
            raise SystemExit("Unexpected Git revision")
        revision=local if set(remote)=={"0"} else remote+".."+local
        for sha in git("rev-list",revision).decode().splitlines():
            scan("commit "+sha,git("show","-s","--format=%B",sha))
            for item in git("ls-tree","-r","-z",sha).split(b"\0"):
                if not item:
                    continue
                entry, raw=item.split(b"\t",1)
                _,kind,blob=entry.decode().split()
                if kind!="blob" or (blob,raw) in seen:
                    continue
                seen.add((blob,raw))
                scan(raw.decode(errors="replace"),git("cat-file","blob",blob))
    print("PASS: scanned",len(seen),"outgoing file revisions")

if __name__=="__main__":
    if sys.argv[1:]==["--pre-push"]:
        pre_push(sys.stdin)
    elif sys.argv[1:]==["--tracked"]:
        names=[n.decode() for n in git("ls-files","-z").split(b"\0") if n]
        for name in names:
            scan(name,Path(name).read_bytes())
        print("PASS: scanned",len(names),"tracked files")
    else:
        raise SystemExit("Use --tracked or --pre-push")
