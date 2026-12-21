"""Fixture tests for release checks. No service credentials or internet required."""
from datetime import datetime, timezone, timedelta
import os
from pathlib import Path
import tempfile
import unittest
from verify_host import fresh_equities, recent_archive


class HostChecks(unittest.TestCase):
    def test_iex(self):
        now = datetime.now(timezone.utc)
        quotes = {"status": "Latest reported IEX trades",
                  "trades": [{"time": now.isoformat(), "symbol": symbol, "price": 12.34}
                             for symbol in ("SPY", "AAPL", "IBM", "MSFT")]}
        self.assertTrue(fresh_equities(quotes, now))
        self.assertFalse(fresh_equities(quotes, now + timedelta(seconds=61)))
        self.assertFalse(fresh_equities(quotes, now - timedelta(seconds=6)))
        self.assertFalse(fresh_equities(dict(quotes, status="Refresh unavailable"), now))
        quotes["trades"].pop()
        self.assertFalse(fresh_equities(quotes, now))

    def test_archives(self):
        with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as directory:
            root = Path(directory)
            (root / "portfolioiq-test.dump.gpg.partial").write_bytes(b"partial")
            archive = root / "portfolioiq-test.dump.gpg"
            archive.touch()
            self.assertFalse(recent_archive(root))
            archive.write_bytes(b"example")
            self.assertTrue(recent_archive(root))
            os.utime(archive, (1000000000,1000000000))
            self.assertFalse(recent_archive(root))


if __name__ == "__main__":
    unittest.main()
