"""Check two independent PortfolioIQ IEX polls during active US trading."""
import argparse
from datetime import datetime, timezone
import json
import math
import time
from urllib.request import urlopen

SYMBOLS = {"SPY", "AAPL", "IBM", "MSFT"}


def observations(feed, now):
    result = {}
    for row in feed["trades"]:
        symbol = row["symbol"]
        price = row["price"]
        stamp = datetime.fromisoformat(row["time"].replace("Z", "+00:00"))
        if symbol in result or row.get("cached") is not False:
            raise ValueError("Duplicate or cached observation")
        if type(price) not in (float, int) or not math.isfinite(price) or price <= 0:
            raise ValueError("Invalid price")
        if not -5 <= (now - stamp).total_seconds() < 60:
            raise ValueError("Observation outside freshness window")
        result[symbol] = stamp
    if set(result) != SYMBOLS:
        raise ValueError("Incomplete IEX coverage. Check server credentials and feed status.")
    return result


def verify(base):
    def sample():
        with urlopen(base.rstrip("/") + "/api/market-data/trades", timeout=10) as response:
            return observations(json.load(response), datetime.now(timezone.utc))
    first = sample()
    time.sleep(16)
    second = sample()
    if first == second or any(second[s] < first[s] for s in SYMBOLS):
        raise ValueError("Trade times regressed or the feed did not advance")
    print("PASS: all four IEX symbols recent and feed advancing")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("base", nargs="?", default="http://localhost:8090")
    verify(parser.parse_args().base)
