# PortfolioIQ

Compare a portfolio with a benchmark, inspect allocation and drawdown, and export a dated valuation. The recorded Core Growth portfolio uses fictional holdings and a historical teaching dataset.

[Watch the recorded demo](https://alokramtekeportfolio.vercel.app/assets/demos/portfolioiq.webm) · [Full-size screenshot](https://alokramtekeportfolio.vercel.app/assets/demos/portfolioiq.webp) · [Portfolio](https://alokramtekeportfolio.vercel.app/#portfolioiq) · [Automated checks](https://github.com/alok4127/PortfolioIQ/actions/workflows/ci.yml)

[![Core Growth portfolio, benchmark returns and allocation using historical demo data](https://alokramtekeportfolio.vercel.app/assets/demos/portfolioiq.webp)](https://alokramtekeportfolio.vercel.app/assets/demos/portfolioiq.webm)

## Explore the implementation

The bundled series has 237 dates. Open **Performance** and choose **View chart data** to check the observations behind the comparison. Save a snapshot before editing holdings to preserve the original valuation.

The calculation uses adjacent prices to compute returns. Volatility uses the sample standard deviation scaled by the square root of 252. Beta requires at least 20 return observations and a benchmark with measurable variance.

```mermaid
flowchart TD
    A[Holdings] --> C[Value positions by date]
    B[Historical prices] --> C
    C --> D[Align benchmark dates]
    D --> E[Calculate risk and returns]
    E --> F[Interactive charts]
    E --> G[Saved valuation]
```

[Calculations](backend/src/main/java/io/portfolioiq/analytics/Statistics.java) · [Known-return tests](backend/src/test/java/io/portfolioiq/analytics/StatisticsTest.java) · [Portfolio workflow](backend/src/test/java/io/portfolioiq/api/PortfolioWorkflowTest.java)

## Run on Windows

Open the entire **Portfolio IQ** folder in VS Code. In its PowerShell terminal run:

```powershell
.\Start-PortfolioIQ.cmd
```

Open **http://localhost:8090/overview** after Spring reports that it has started. Leave the terminal running. Ctrl+C stops the app. The packaged app requires Java 21 or later. Building from a fresh source checkout also requires Maven 3.9 and Node.js 22 with npm. After editing the source, rebuild with `powershell -ExecutionPolicy Bypass -File .\Start-PortfolioIQ.ps1 -Rebuild`.

Local data persists under `data/`. Run one local server per H2 database file. If another copy is running, open its dashboard or close its terminal before restarting. For containers, use PostgreSQL.

## Try the full demo

1. Open **Overview**. Read the source and observation date above the valuation. Open **Performance** to compare historical price returns, select a period, or expand **View chart data** for the observations behind the chart.
2. Choose **Sign in / register**, register, and create a USD portfolio with **IQ Composite**. Leave the demo holdings checkbox clear for this import.
3. Open **Imports**, download the sample CSV, upload it, preview five positions, then commit. The import is atomic. A repeated file with the same mapping returns the existing import.
4. Open **Allocation** and select a sector to see its positions. In **Risk analysis**, inspect the return window and change the hypothetical non-cash price shock.
5. Open the portfolio detail page to book a dated simulation trade against the portfolio cash balance. Under **Reports**, save a snapshot and export the CSV. Snapshots retain their original values after subsequent edits.

## Deploy with PostgreSQL

On Windows, start Docker Desktop and double-click **Check-Docker.cmd** to run the full HTTP workflow against a temporary PostgreSQL stack. This check requires Python 3 and Docker Compose. It picks a free loopback port, generates a database password, and removes its own test containers and volume when finished.

On a Docker Compose host, copy `.env.example` to `.env` and set a unique `POSTGRES_PASSWORD`. Keep this file private. Run:

```sh
docker compose up --build -d --wait
```

The local deployment serves the dashboard on port 8090. PostgreSQL persists in the `portfolio_data` volume. The database readiness endpoint is `/api/health`. Back up PostgreSQL using your host's backup facility or pg_dump.

For a public HTTPS deployment, point a hostname at the server, allow inbound TCP 80 and 443, and add `DOMAIN=your.actual.hostname` to `.env`. Start the included gateway:

```sh
docker compose -f docker-compose.yml -f compose.https.yml up --build -d --wait
```

Open your hostname over HTTPS. The gateway proxies to Spring, stores certificates in a named volume and enables secure session cookies on the app. Keep one app replica with the current scheduler and in-memory HTTP sessions. Restarting the app requires signing in again.

## Data and calculations

| Item | Convention |
| --- | --- |
| Teaching data | `datasets/fixtures/prices.csv` supplies IQ100, four model equities and dated USD/INR rates. Cash is valued at face value. |
| External data | Set the server-side `ALPHA_VANTAGE_API_KEY` and create a USD portfolio benchmarked to SPY. The adapter requests compact raw daily closes for SPY, AAPL, IBM and MSFT. Inspect **Market data** for the observation date, last successful fetch and provider response status. Use a provider entitlement covering your intended display and retention. |
| Refresh | The server checks every 15 minutes for symbols due after 24 hours, spaces calls, retries an I/O failure once and retains prior observations on failure. Provider portfolios show incomplete values until prices arrive. Observations remain in the database. |
| Valuation | Each holding uses its latest available close and same-date FX. The portfolio date is the oldest contributing date. Missing prices or FX suppress the total and weights. Average-cost P&L requires a recorded cost and any acquisition-date FX. Purchases incorporate fees into the weighted average cost. |
| Performance | Current quantities are held constant across common observation dates, beginning at the latest supplied acquisition date. The portfolio and benchmark start at 100. Missing days are skipped. These are price returns. Raw closes can jump at splits, and dividends are excluded. Realized investor returns, external-flow TWR and IRR are outside this model. |
| Risk | Daily sample volatility uses 252 sessions per year. Drawdown follows the running peak. Beta and Pearson correlation require at least 20 aligned returns and usable variance. Concentration includes cash. The shock scenario holds cash and FX constant. |
| Precision | Monetary valuation uses decimal arithmetic. Holdings and unit costs support six decimal places. Trade settlement uses half-even rounding to six places. Charts and statistical series use floating point. |

## Architecture and verification

The React/TypeScript workspace calls same-origin Spring Boot REST endpoints. Spring enforces ownership, validates imports, writes audit events, and runs the valuation and market-data services. Flyway initializes PostgreSQL or the local H2 database. The Docker build embeds the Vite bundle and fixtures in the executable JAR.

```sh
npm ci --prefix frontend
npm test --prefix frontend
npm run build --prefix frontend
mvn -B -f backend/pom.xml verify
python infra/test_jar.py
```

The packaged HTTP test starts a disposable database, registers two users, tests cross-account denial, checks atomic imports and known fixture valuations, books a trade, verifies snapshot history and exports a report. GitHub Actions also runs the HTTP checks against a fresh PostgreSQL Compose deployment. The HTTP test creates accounts and portfolios, so use a disposable deployment for that check.


### Intraday market watch

Overview and Market data stream BTC-USD and ETH-USD trades directly from Coinbase Exchange in the browser. The feed requires internet access and displays the exchange trade time. The sparklines accumulate up to 60 timestamped trade samples per symbol while the panel is open, at most one sample per second. If disconnected, the panel retains the last observation and reconnects with backoff. For the US equities panel, supply ALPACA_API_KEY and ALPACA_API_SECRET in the server environment (or Compose .env). The server checks Alpaca IEX for SPY, AAPL, IBM and MSFT up to once per 15 seconds while the US equities panel is expanded. Matched USD holdings show a position estimate. Historical analytics and reports continue to use dated closes.
