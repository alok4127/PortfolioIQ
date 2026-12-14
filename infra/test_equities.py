from datetime import datetime, timezone, timedelta
from unittest import TestCase, main
from verify_equities import SYMBOLS, observations


class Freshness(TestCase):
    def test_requires_complete_recent_uncached_trades(self):
        now = datetime.now(timezone.utc)
        rows = [dict(symbol=s, time=now.isoformat(), price=100, cached=False) for s in SYMBOLS]
        self.assertEqual(set(observations(dict(trades=rows), now)), SYMBOLS)
        for patch in (dict(cached=True), dict(price=0), dict(price=float('nan')),
                      dict(time=(now-timedelta(seconds=60)).isoformat()),
                      dict(time=(now+timedelta(seconds=6)).isoformat())):
            with self.assertRaises(ValueError):
                observations(dict(trades=[dict(rows[0], **patch), *rows[1:]]), now)
        for invalid in (rows[1:], rows + rows):
            with self.assertRaises(ValueError):
                observations(dict(trades=invalid), now)


if __name__ == "__main__":
    main()
