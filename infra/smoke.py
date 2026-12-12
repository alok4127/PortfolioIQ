"""Exercise a disposable PortfolioIQ deployment using only the standard library."""
import csv
import io
import json
import sys
from decimal import Decimal
from http.cookiejar import CookieJar
from pathlib import Path
from urllib.error import HTTPError
from urllib.request import build_opener, HTTPCookieProcessor, Request
from uuid import uuid4


def client(base):
    browser = build_opener(HTTPCookieProcessor(CookieJar()))

    def request(path, payload=None, expected=200):
        headers = {"Content-Type": "application/json", "X-PortfolioIQ": "1"}
        data = None if payload is None else json.dumps(payload).encode()
        try:
            response = browser.open(Request(base + path, data=data, headers=headers), timeout=20)
        except HTTPError as error:
            response = error
        with response:
            body = response.read().decode()
            assert response.status == expected, (path, response.status, body[:300])
            if response.headers.get_content_type() == "text/html" and expected == 200:
                policy = response.headers.get("Content-Security-Policy", "")
                directives = [part.strip() for part in policy.split(";")]
                assert "connect-src 'self' wss://ws-feed.exchange.coinbase.com" in directives, policy
            if response.headers.get_content_type() == "application/json":
                return json.loads(body, parse_float=Decimal)
            return body

    return request


def main(base):
    owner, other = client(base), client(base)
    assert owner("/api/health")["status"] == "UP"
    assert 'id="root"' in owner("/analytics/performance")
    assert isinstance(owner("/api/market-data/trades")["trades"], list)
    for user in (owner, other):
        assert user("/api/session/register", {"username": "qa_" + uuid4().hex,
                    "password": uuid4().hex})["signedIn"]
    config = {"name": "Workflow test", "currency": "USD", "benchmark": "IQ100", "sample": False}
    pid = owner("/api/portfolios", config)["id"]
    root = f"/api/portfolios/{pid}"
    other(root, expected=404)
    assert pid not in [p["id"] for p in other("/api/portfolios")]
    fixture = Path(__file__).resolve().parents[1] / "datasets" / "fixtures"
    rows = (fixture / "holdings.csv").read_text().strip()
    invalid = owner(root + "/imports", {"csv": rows + "\nBAD,1,2,2025-12-31", "commit": True})
    assert invalid["errors"] and not owner(root + "/valuation")["holdings"]
    for commit in (False, True):
        result = owner(root + "/imports", {"csv": rows, "commit": commit})
        assert result["committed"] == commit and not result["errors"]
    assert owner(root + "/imports", {"csv": rows, "commit": True})["duplicate"]
    assert len(owner(root + "/imports")) == 1
    prices = list(csv.DictReader((fixture / "prices.csv").read_text().splitlines()))[-1]
    expected_value = sum(Decimal(row["quantity"]) * Decimal(prices.get(row["symbol"], "1"))
                         for row in csv.DictReader(io.StringIO(rows)))
    view = owner(root + "/valuation")
    assert view["total"] == expected_value and abs(sum(h["weight"] for h in view["holdings"]) - 1) < Decimal("1e-12")
    assert owner(root + "/risk")["metrics"]["observations"] >= 20
    assert owner(root + "/performance")["series"][-1]["day"] == view["asOf"]
    for _ in range(2):
        owner(root + "/snapshots", {})
    snapshots = owner(root + "/snapshots")
    assert len(snapshots) == 1
    saved = root + "/snapshots/" + str(snapshots[0]["id"])
    trade = {"requestId": str(uuid4()), "side": "BUY", "symbol": "ARC", "quantity": "1",
             "price": "110", "fee": "1", "date": view["asOf"]}
    assert owner(root + "/trades", trade)["saved"]
    assert owner(root + "/trades", trade)["alreadySaved"]
    assert owner(root + "/valuation")["total"] != expected_value
    assert owner(saved)["valuation"]["total"] == expected_value
    other(saved, expected=404)
    other(root + "/report", expected=404)
    assert "Teaching fixture" in owner(root + "/report")
    assert any(row["event"] == "Report exported" for row in owner(root + "/audit"))
    print("PASS: account isolation, import rollback and replay, valuation, risk, performance, snapshots, trades and export")


if __name__ == "__main__":
    main(sys.argv[1].rstrip("/"))
