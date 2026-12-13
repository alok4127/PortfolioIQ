"""Create an encrypted PostgreSQL dump with the operator's GPG public key."""
import argparse
import re
from datetime import datetime, timezone
from pathlib import Path
import subprocess
import tempfile

ROOT = Path(__file__).resolve().parents[1]


def backup(recipient, directory, command=("docker", "compose")):
    if not re.fullmatch(r"(?:[a-fA-F0-9]{40}|[a-fA-F0-9]{64})", recipient):
        raise ValueError("Provide the full GPG recipient fingerprint")
    directory.mkdir(parents=True, exist_ok=True)
    stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%S%fZ")
    target = directory / f"portfolioiq-{stamp}.dump.gpg"
    with tempfile.NamedTemporaryFile(dir=directory, prefix=".backup-", suffix=".partial", delete=False) as temporary:
        partial = Path(temporary.name)
    try:
        dump = subprocess.Popen([*command, "exec", "-T", "db", "pg_dump",
                                 "-U", "portfolioiq", "-d", "portfolioiq", "-Fc"],
                                cwd=ROOT, stdout=subprocess.PIPE)
        try:
            encryption = subprocess.run(["gpg", "--batch", "--yes", "--recipient", recipient,
                                         "--encrypt", "--output", str(partial)],
                                        stdin=dump.stdout, check=False)
        finally:
            dump.stdout.close()
            code = dump.wait()
        if code or encryption.returncode or not partial.stat().st_size:
            raise RuntimeError("Database dump or encryption failed")
        partial.replace(target)
        return target
    finally:
        partial.unlink(missing_ok=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--recipient", required=True, help="GPG backup-key fingerprint")
    parser.add_argument("--directory", type=Path, required=True)
    args = parser.parse_args()
    print(backup(args.recipient, args.directory.resolve()))
