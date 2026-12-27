# Trading Analytics

Full-stack trade analytics: import MT5 trade history, get equity curves, drawdown and per-instrument / per-session performance stats.

**Live demo: <https://mytrading666.duckdns.org>** (click **Try the demo**: read-only, invented sample data, no sign-up).

<p align="center">
  <img src="docs/images/overview.png" width="820" alt="Overview page of the demo account: net profit, key statistics, balance chart and drawdown chart">
</p>

<table>
  <tr>
    <td width="50%"><img src="docs/images/breakdown-session.png" alt="Breakdown by trading session (London, New York AM, New York PM) with a chart and a table"></td>
    <td width="50%"><img src="docs/images/trades.png" alt="Trades table with result, direction and instrument filters"></td>
  </tr>
  <tr>
    <td align="center"><sub>Results by trading session, on the New York clock</sub></td>
    <td align="center"><sub>Every closed trade, filterable and sortable</sub></td>
  </tr>
</table>

The screenshots show the demo account, whose 240 trades are generated from a fixed seed and are not real trading.

> **Status: feature-complete and deployed.** Trades arrive from an MT5 report or a live Expert Advisor through a secured, idempotent API; an analytics engine turns them into equity, drawdown and breakdown statistics; and a React dashboard shows and manages them. The API is hardened (login throttling, size limits, security headers), has a read-only [demo mode](#demo-mode), and runs on a free-tier Azure VM behind automatic HTTPS (see [Deploying](#deploying)). Next up: a browser end-to-end test (see [Roadmap](#roadmap)).

<!-- CI badge: add this line once, with your own GitHub user name:
[![CI](https://github.com/<your-github-user>/trading-analytics/actions/workflows/ci.yml/badge.svg)](https://github.com/<your-github-user>/trading-analytics/actions/workflows/ci.yml) -->

## Stack

| Layer | Tech |
|---|---|
| API | FastAPI, Pydantic v2, SQLAlchemy 2, Alembic (migrations) |
| Database | MySQL 8.4 |
| Web | React 19, TypeScript, Vite, React Router, TanStack Query, hand-built SVG charts |
| Tests | pytest, Vitest + Testing Library, a full-stack Docker smoke test in CI |
| Tooling | Ruff, oxlint, Docker Compose, GitHub Actions |
| Hosting | Azure free tier: one VM running Caddy (automatic HTTPS), the API and the web container, plus managed MySQL |

## Libraries and packages

The exact versions are pinned in [`api/requirements.txt`](api/requirements.txt) and [`web/package.json`](web/package.json) (with its lock file).

**API (Python 3.12)**

| Package | What it is used for |
|---|---|
| FastAPI | web framework; brings Pydantic v2 for request and response validation |
| Uvicorn | the server that runs the API |
| SQLAlchemy | database access (ORM and queries) |
| Alembic | database migrations |
| PyMySQL, cryptography | MySQL driver; `cryptography` is what PyMySQL needs for MySQL 8's default password login |
| pydantic-settings | settings from environment variables |
| PyJWT | signed login tokens |
| openpyxl, defusedxml | reading MT5 Excel reports; `defusedxml` lets openpyxl parse the uploaded files' XML safely |
| python-multipart | file uploads |
| tzdata | the time zone database, so zones such as `America/New_York` work on any system |

Passwords are hashed with `scrypt` and API keys with SHA-256, both from Python's standard library, so there is no extra hashing package.

**API development and tests:** pytest (tests), httpx (HTTP client behind FastAPI's test client), Ruff (linting and formatting).

**Web**

| Package | What it is used for |
|---|---|
| React 19, React DOM | the user interface |
| React Router | pages and links |
| TanStack Query | loading, caching and refreshing data from the API |
| Vite, `@vitejs/plugin-react` | development server and production build |
| TypeScript | typed code |

There is no chart or UI library: the charts and components are written by hand.

**Web development and tests:** Vitest, Testing Library (React, DOM, user-event, jest-dom), jsdom, oxlint.

**Infrastructure:** Docker and Docker Compose, MySQL 8.4, nginx (serves the built web app), Caddy (HTTPS), GitHub Actions (CI), shellcheck (checks the deploy scripts in CI).

## Architecture

```mermaid
flowchart LR
  subgraph Sources["Where trades come from"]
    EA["MT5 + MQL5 reporter EA"]
    XL["MT5 Excel report"]
  end
  Browser["Browser"]

  subgraph VM["Azure VM (Docker Compose)"]
    Caddy["Caddy<br/>automatic HTTPS"]
    Web["Web<br/>React app on nginx"]
    API["FastAPI"]
  end

  DB[("Managed MySQL<br/>TLS, one allowed IP")]

  EA -->|"POST /ingest/trades<br/>per-account API key"| Caddy
  XL -->|"upload in the dashboard"| Browser
  Browser -->|"dashboard host"| Caddy
  Browser -->|"API host, login token"| Caddy
  Caddy --> Web
  Caddy --> API
  API -->|"SQL"| DB
```

In production only Caddy publishes ports (80 and 443). The dashboard and the API have their own host names, so the browser's cross-origin rules (CORS and the content security policy) are exercised exactly as in production. For local use, the Compose file in the repository root starts the same pieces without Caddy.

## Decisions and trade-offs

Why it is built the way it is, and what each choice costs.

**Data and correctness**
- **Trades are idempotent by (account, ticket).** An EA that restarts, or a report imported twice, can never duplicate a trade. The cost is that the ticket (MT5's position identifier) must be trusted as the key, so the EA and the importer both use it.
- **Broker server time is converted explicitly, never guessed.** MT5 reports carry no timezone, and many brokers run on "New York close" time (UTC+2 in winter, UTC+3 in summer, switching on the *US* daylight-saving dates). A fixed European zone is an hour out for a few weeks every year. Everything is stored as UTC; an import with no rule set is refused. The EA uses the same rule, and a test checks the two implementations against each other across four years of clock changes.
- **Money is `DECIMAL` end to end** (Python `Decimal`, strings in the JSON), and over-precise values are rejected instead of rounded.
- **Analytics are pure functions** (trades in, numbers out, no database or web code), so each figure is tested against numbers worked out by hand. They were also cross-checked against the broker's own results block on a real export: all but three figures matched, and the three differences come from the broker counting break-even trades as wins.
- **The equity curve is built from closed trades**, not floating profit. That is simpler and exact, but it understates the drawdown a trader lived through between open and close.

**Security**
- **Two kinds of credential, kept apart.** People log in with email and password (scrypt-hashed, JWT session). Machines, such as the EA, use a per-account API key that can only send trades and import reports. A key cannot read analytics and a login cannot ingest. API keys are stored hashed and shown once.
- **The login does not reveal whether an email exists** (same answer, same timing), is throttled per email and per address, and the API refuses to start in production with a weak secret or a wildcard CORS setting.
- **Read-only demo mode is enforced by the API**, not by hiding buttons: every change route answers 403 for the demo user. The demo data is invented from a fixed seed and deliberately ordinary, because a demo that looks like a money machine would mislead.

**Frontend**
- **Charts are drawn by hand in SVG** instead of using a chart library: full control of tooltips, keyboard reading and a "Show table" view, a colour-blind-checked palette, and no extra dependency. The price is more code to maintain than a library would need.

**Delivery**
- **Managed MySQL, not a database container, in production.** The free VM has about 1 GiB of memory, which cannot also run MySQL comfortably, so the database lives in Azure's managed service and accepts connections only from the VM's address, only over TLS.
- **Two host names (dashboard and API) behind one Caddy.** It keeps the browser setup identical to what the tests cover, and gives the EA a base address with no path.
- **One small server, no failover.** An update restarts the containers for a few seconds. For a personal tool and one trader's EA that is the right size, and the [deploy guide](docs/DEPLOY.md) says what it does and does not cover.
- **Tests are checked by breaking the code on purpose.** For security-relevant code and the deploy scripts, each rule was deliberately broken to confirm a test fails. That found real gaps in the tests themselves, and a dependency that broke the build once is now pinned.

## Quick start (Docker)

Requires Docker with Compose.

```bash
cp .env.example .env        # optional: defaults work for local use
docker compose up --build
```

- Web: http://localhost:8080 (log in with the user you create below)
- API docs: http://localhost:8000/docs
- The login page and the footer show live API and database status.

## Getting trades in

There are two ways in. Both use a per-account API key and both are safe to repeat.

| | Use it to | Endpoint |
|---|---|---|
| MT5 report upload | back-fill history from an Excel export | `POST /import/mt5-report` |
| JSON ingest | send trades live from an EA or script | `POST /ingest/trades` |

The easiest way to try either is the interactive docs at http://localhost:8000/docs: click **Authorize**, paste your key, then **Try it out** on any endpoint.

### 1. Create an account (once)

The key is shown once; only its hash is stored. Type it as one line:

```
docker compose exec api python -m app.cli create-account --email you@example.com --label "IFX Demo" --broker IFX --currency ZAR --server-time ny_close --demo
```

Already have an account? Set its currency and broker clock with
`docker compose exec api python -m app.cli update-account --account-id 1 --currency ZAR --server-time ny_close`.
Revoke a key with `python -m app.cli revoke-api-key <prefix>` (the first 11 characters of the key).

### 2. Import an MT5 report

1. In MT5, open the **History** tab, choose the date range, right-click, **Report**, **Open XML (MS Excel)**. The report must be in English.
2. In the docs page, open **POST /import/mt5-report**, **Try it out**, choose the file and **Execute**. Set `dry_run` to `true` first to preview the counts without saving anything.
   Logged in instead of holding an API key? Use **POST /accounts/{id}/import/mt5-report** the same way.
3. Or from a terminal (PowerShell: use `curl.exe`; `curl` is an alias for something else):

```
curl.exe -X POST "http://localhost:8000/import/mt5-report?dry_run=true" -H "X-API-Key: ta_..." -F "file=@C:\path\to\ReportHistory.xlsx"
```

The response says how many positions were created, updated or unchanged, plus any warnings:

```json
{"positions_in_report": 24, "created": 24, "updated": 0, "unchanged": 0, "dry_run": false,
 "server_time": "ny_close", "report": {"currency": "ZAR", "account_kind": "demo", "margin_mode": "hedge", ...},
 "warnings": []}
```

- Only the **Positions** section (closed positions) is imported. The Orders and Deals sections and the summary are ignored, apart from the report's own *Total Net Profit*, which is used as a cross-check (a mismatch produces a warning).
- Import the same file again, or a newer export that includes older trades, and only new or changed positions are touched.
- Any invalid row rejects the whole file with a list of the offending rows (by spreadsheet row number), so nothing is half-imported.

**Broker server time.** MT5 reports carry no timezone. Times are the broker server's clock, so the importer needs to know how to read it: `ny_close` (New York time + 7 hours, i.e. UTC+2 in winter and UTC+3 in summer, switching on the *US* daylight-saving dates; typical for IFX) or any IANA zone such as `Europe/Athens` or `UTC`. It is stored on the account, or passed per upload as `server_time`. If neither is set the import is refused rather than guessing.

### 3. Send trades live from MT5

`mql5/TradeReporterEA.mq5` is a small Expert Advisor that reports every closed position of the account. It never places or changes orders, so run it on its own chart next to your trading EA; your EA does not need to change. Developers who prefer to embed it can `#include "TradeReporter.mqh"` and call `Init`, `Sync` (from `OnTimer` and on `TRADE_TRANSACTION_DEAL_ADD`) as the example does.

**Set up**
1. Copy the `mql5` folder into MT5 (**File, Open Data Folder**, then `MQL5\Experts\TradingAnalytics\`). Open `TradeReporterEA.mq5` in MetaEditor and press **F7** to compile; it should say 0 errors.
2. In MT5 open **Tools, Options, Expert Advisors**, tick **Allow WebRequest for listed URL** and add `http://127.0.0.1:8000`. MT5 blocks every web call until the address is listed.
3. Make sure **Algo Trading** is switched on in the toolbar, then drag **TradeReporterEA** onto any chart and fill in the inputs: `InpApiKey` (your `ta_...` key) and, if you like, `InpStrategyTag`. Leave `InpTimeMode` on NY-close for IFX.
4. **Try it safely first:** set `InpPreviewOnly` to true. The Experts tab prints the JSON for your newest closed trades and sends nothing, so you can compare it with the MT5 report. Then set it back to false.

**Behaviour**
- Checks every 15 seconds and whenever a deal is added; one record per *fully closed* position (partial closes are reported once the position is finished).
- If the API is down or the key is wrong nothing is lost: it remembers the last position it delivered (terminal global variable `TA_LAST_CLOSE_<login>`) and resumes from there, even after an MT5 restart. Re-sending is harmless because the API ignores duplicates.
- On the very first run it sends the last `InpBackfillDays` (default 7) days. For older history use the report import above.
- A trade the API rejects is logged and skipped so it cannot block the ones after it.
- It does nothing in the Strategy Tester, so backtests never reach your real data.
- Positions are matched with the report importer on the position ticket, so a trade sent by the EA and later found in a report is recognised as the same one. A tag set by the EA is kept when a report without tags is imported.
- Assumptions to know about: hedging accounts only (it warns on netting); exchange fees, if your broker charges any, are added into the commission figure; times are converted with the same NY-close rule as the importer (a test checks the algorithm against the API for four years of daylight-saving changes).
- Treat the key like a password: do not share screenshots of the inputs, and keep saved presets (`*.set`) out of git (they are git-ignored here).

**Or post JSON yourself** (any language or script):

```
curl.exe -X POST http://localhost:8000/ingest/trades -H "X-API-Key: ta_..." -H "Content-Type: application/json" -d "@.github/smoke/trades.json"
# {"received":1,"created":1,"updated":0,"unchanged":0}
```

Timestamps here must already carry a timezone offset (they are stored as UTC), so the sender converts. Sending the same trades again returns `"unchanged":1`.

### Ingest design notes

The main choices (idempotency, UTC time, exact money, hashed keys) are in [Decisions and trade-offs](#decisions-and-trade-offs). The ingest-specific details:

- **Retries are safe.** Identical data is a no-op, changed data updates the row, new data is inserted. A concurrent duplicate insert hits the unique constraint and is retried once.
- **One validation path.** The report importer builds the same models the JSON endpoint validates, so both accept and reject exactly the same data.
- **All-or-nothing.** One invalid trade (or report row) rejects the whole request, so a bad batch can't half-apply. The JSON endpoint takes at most 500 trades per request; file imports are not limited by that.
- **Reconciliation.** Imported profit + commission + swap is compared with the report's own total, so missing or misread rows are caught.
- **Untrusted uploads.** 10 MB upload limit, the workbook is checked for abnormal expansion (zip bombs) and opened in read-only mode.
- **Migrations are the source of truth.** Tests build the schema with Alembic, a test fails if migrations drift from the models, and the whole suite also runs against real MySQL in CI.

### Known limitations

- Broker symbols are stored as exported (for example `T100.ifx_m`); the analytics group them under common names (suffixes are stripped and an alias table maps `T100` to `NAS100`).
- Deposits, withdrawals and the starting balance from the report's Deals section are not imported, so the starting balance is entered by hand.
- The balance curve uses closed trades only (no floating profit).
- Only English-language `.xlsx` reports are supported; HTML reports are not.
- There is no public sign-up: accounts are created from the command line. Password reset and refresh tokens are not built, and the login token lives in `sessionStorage`.
- The login throttle is held in the API process's memory: correct for one process, reset by a restart, and it would need a shared store to run several workers.
- One server, no automatic failover (see [Decisions and trade-offs](#decisions-and-trade-offs)).

## Analytics

`api/app/analytics` is a set of pure functions: closed trades in, plain numbers out, with no database or web code, so every metric is tested against figures worked out by hand. See your own numbers now:

```
docker compose exec api python -m app.cli stats --account-id 1
```

It prints the summary (win rate, profit factor, expectancy, streaks, drawdown, recovery factor) and tables by instrument, session and weekday.

**Definitions** (so the numbers can be audited)
- A trade's result is its **net**: profit + commission + swap. A *win* is net above zero, a *loss* below zero, and exactly zero is *break-even*, counted separately. (MT5's own report counts break-even trades as profit trades, so its win rate can differ slightly.)
- The **equity curve** is a closed-trade balance: starting balance plus each position's net result, in order of closing. Floating profit on open positions is not included.
- **Drawdown** is the fall from the highest balance reached so far, with the starting balance as the first peak. The deepest drawdown is reported by amount and by percentage (often the same dip), with the peak and low dates and whether the balance got back to the peak. *Absolute drawdown* is the starting balance minus the lowest balance. *Recovery factor* is net profit divided by the deepest drawdown.
- **Profit factor** is gross profit divided by gross loss; it is left empty (not infinite) when nothing was lost.
- **Weekday, hour and session** use the time the trade was *opened*, on a chosen clock (New York by default). Sessions are half-open hour ranges on that clock (defaults are the kill zones the reporter's EA trades in: London 02-05, New York AM 09-11, New York PM 13-15; trades opened at any other hour are grouped as "Other") and can be replaced.
- **Symbols** are grouped by a common name: the broker suffix is dropped and a small alias table maps known broker names (for example `T100.IFX_M` to `NAS100`). The database keeps the symbol exactly as sent.

**Validation.** The formulas were also checked against the broker's own *Results* block of a real report, using its closing deals: net, gross profit and loss, profit factor, expected payoff, recovery factor, all three drawdown figures, trade count, largest and average loss, and both streaks matched exactly. The only differences were the break-even convention above. The real report is not in this repository.

**Not yet:** a Sharpe-style ratio (MT5's own formula was not reproducible, so it will be added with an explicit definition), and deposits/withdrawals in the equity curve (the starting balance is used instead).

## API and login

Two kinds of caller, two kinds of credential:

| Who | Credential | Can do |
|---|---|---|
| A person (dashboard, `/docs`) | email + password, giving a login token | read their own accounts' analytics |
| A machine (EA, script) | per-account API key | send trades and import reports |

A login token cannot send trades and an API key cannot read analytics, so a leaked EA key cannot be used to browse anything. (People can also *manage* accounts, keys and imports with their login, see below.)

**Log in once** (there is no public sign-up: users are created from the command line with `create-account`, then given a password):

```
docker compose exec api python -m app.cli set-password --email you@example.com
```

It asks for the password twice and needs 10 to 128 characters. Then open http://localhost:8000/docs, click **Authorize**, and enter your email as the *username* with that password. Every request after that uses your token.

| Endpoint | Returns |
|---|---|
| `POST /auth/login` | a login token (valid 8 hours; set `JWT_EXPIRE_MINUTES` to change); `429` after too many failures |
| `GET /auth/me` | who you are, and whether the login is read-only |
| `GET /auth/options` | whether a demo login is on offer (no login needed) |
| `POST /auth/demo` | a one-hour read-only demo token, only when the demo is switched on |
| `GET /accounts` | your accounts, with trade count and last close |
| `GET /accounts/{id}/summary` | win rate, profit factor, expectancy, streaks, drawdown, recovery factor |
| `GET /accounts/{id}/equity-curve` | balance after every trade, with running peak and drawdown |
| `GET /accounts/{id}/breakdown?by=instrument\|session\|weekday\|hour&tz=...` | the same statistics per group |
| `GET /accounts/{id}/trades` | paged list; filter by `symbol`, `direction`, `result`, dates; sort by `close_time`, `open_time`, `profit`, `net` |

### Managing accounts and keys (login)

Everything the command line does for accounts is also available with a login, which is what the dashboard uses. Only the first user and account need the command line.

| Endpoint | Does |
|---|---|
| `POST /accounts` | create an account (label, broker, currency, starting balance, demo flag, broker server time); labels are unique per person, ignoring capitals |
| `PATCH /accounts/{id}` | change some settings; only the fields you send change, unknown fields are refused |
| `GET /accounts/{id}/api-keys` | list keys (label, prefix, created, revoked); the secret is never shown again |
| `POST /accounts/{id}/api-keys` | issue a key for an EA or script; **the secret is in this response only** (at most 10 active keys per account) |
| `DELETE /accounts/{id}/api-keys/{key_id}` | revoke a key; it stops working immediately |
| `POST /accounts/{id}/import/mt5-report` | import an MT5 report with a login; same rules as `/import/mt5-report` (`dry_run`, `server_time`) |

Other people's accounts and keys answer `404`, the same as ones that do not exist. To change the email you log in with: `python -m app.cli update-user --email old@example.com --new-email new@example.com`.

The analytics endpoints accept `closed_from` (inclusive) and `closed_until` (exclusive), written with a timezone such as `2026-03-01T00:00:00Z`. For a period, the starting balance is the balance at that moment, so drawdown and return are right for that window. Money is returned as strings with 2 decimals (`"-1234.50"`) and ratios as fractions with 4 (`"0.2500"` is 25%), so nothing is lost to floating point.

**Security decisions**
- Passwords are hashed with scrypt (standard library, cost stored in each hash so it can be raised later) and are never logged or echoed.
- A wrong password and an unknown email give the same answer and take the same time, so emails cannot be discovered.
- Tokens are signed (HS256) and must carry an expiry; unsigned, tampered, expired and wrong-key tokens are rejected (all tested).
- Another user's account answers `404`, exactly like one that does not exist.
- The signing secret has a development default, but the app **refuses to start** with `ENVIRONMENT` set to anything other than `development` unless `JWT_SECRET` is a random value of 32+ characters (see `.env.example`).
- **Brute-force protection:** five wrong passwords for one email (or twenty from one address) inside 15 minutes lock that email (or address) out with `429` and a `Retry-After`. The email is counted whether or not it exists, so the lock reveals nothing; a locked login is refused before any password hashing, so it costs almost nothing; a correct login clears that email's count. Limits are `LOGIN_MAX_FAILURES_PER_EMAIL`, `LOGIN_MAX_FAILURES_PER_IP` and `LOGIN_WINDOW_SECONDS`. The counters live in the API process's memory, which is right for one process; several workers would each count alone (move the counters to the database or Redis if you ever scale out). Behind a reverse proxy set `TRUST_PROXY_HEADERS=true` so the caller's address is read from the proxy's `X-Forwarded-For` (never turn that on without a proxy, callers could invent it).
- **Size limits:** request bodies over 1 MB are refused with `413` (uploads of reports get 11 MB), both by the declared `Content-Length` and by counting bytes as they arrive, before the app reads them. The `413` still carries CORS headers so the browser can show it.
- **Headers:** every answer carries `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Cache-Control: no-store` and a strict `Content-Security-Policy` (not on the interactive docs, which load from a CDN); outside development also `Strict-Transport-Security`. The web container serves the dashboard with its own policy: scripts and styles only from its own address, API calls only to `API_ORIGIN`.
- **Start-up checks:** outside development the app refuses a default or short `JWT_SECRET` and a `*` in `CORS_ORIGINS`.
- Not done yet: refresh tokens, password reset, and an `httpOnly` cookie session (the token currently lives in `sessionStorage`).

## Demo mode

A public demo needs a way to look around without an account and without anyone's real trades. Demo mode is a **read-only user** with a made-up account:

```
docker compose exec api python -m app.cli seed-demo       # 240 invented trades, safe to repeat
# then start the API with DEMO_ENABLED=true (in .env, or the environment)
```

- The sample trades are generated from a fixed seed (always the same figures), open only inside the three kill zones in New York time (so daylight saving is right), and end on the most recent weekday so "last 30 days" is never empty. Running `seed-demo` again later moves the dates forward without adding trades. The result is deliberately ordinary: roughly 42% wins, a profit factor near 1, a drawdown of about 10%.
- The login page then shows **Try the demo**, which asks `POST /auth/demo` for a one-hour token. No password exists for that user (`demo@demo.invalid`, an address that can never belong to anyone), the endpoint is rate limited per address, and it answers `404` unless the demo is switched on **and** seeded.
- A read-only user can read everything of its own and is refused with `403` on **every** change: creating accounts, editing them, issuing or revoking keys, importing. The dashboard hides those controls and shows a banner, but the refusal is enforced by the API, not by the page. `seed-demo` refuses to touch an existing user that is not read-only.

## Deploying

A free, always-on setup with automatic HTTPS: either Azure's free account (a small VM plus Azure's managed MySQL, free for 12 months) or Oracle Cloud Always Free (everything on one VM); any Ubuntu server works. One command (`deploy/bootstrap.sh`) installs Docker, writes the settings with generated secrets, and starts the stack behind Caddy, which gets the HTTPS certificates; a nightly backup is scheduled and, if you switch it on, every push to `main` that passes CI redeploys the site. The step-by-step guide, including the free DuckDNS names and the EA's new address, is in [`docs/DEPLOY.md`](docs/DEPLOY.md). The pieces live in `deploy/`.

## The dashboard

Open http://localhost:8080 and log in with the email and password you set (see [API and login](#api-and-login)).

- **Accounts:** your accounts with trade count, starting balance and last close; create a new one (name, currency, starting balance, demo flag, broker server time).
- **An account has five tabs** (Overview, Trades, Breakdown, Import, Settings). One period filter (all time, 12 months, 90 days, 30 days) scopes the first three. The period lives in the address (`?period=90`), so the tabs carry it along and a link can be shared. While new figures load, the previous ones stay on screen, dimmed.
- **Overview:** net profit, return, win rate, profit factor, expectancy, average win and loss, max drawdown and average holding time, plus a balance chart and a drawdown chart.
- **Trades:** every closed trade, 50 to a page, newest first. Filter by result (wins, losses, break-even), direction and instrument; sort by opened, closed, profit or net. Times are UTC; costs are commission plus swap; hover an instrument to see the broker's own symbol.
- **Breakdown:** group the results by instrument, trading session, weekday or hour of day, and chart net profit, win rate, profit factor or trade count. Session, weekday and hour use the time each trade was **opened**, on a clock you choose (New York by default). The same numbers are always in a table below the chart.
- **Import:** choose an MT5 report (.xlsx) and the broker's server time, then **Check the file**: the API validates it and says how many positions are new, updated or already saved, without saving anything. **Import** is offered only after a check, and only for that file and that server time. A report with invalid rows is refused whole, and the first rows with problems are listed. Importing the same file again is safe.
- **Settings:** rename the account or change its broker, currency, starting balance, server time or demo flag (only what you change is sent). **API keys** for the reporter EA or scripts: create one (the secret is shown **once**, with a copy button; only a short prefix is shown afterwards) and revoke keys you no longer use, after a confirmation.
- **Charts** are drawn by hand in SVG (no chart library): hairline grid, a tooltip that follows the mouse or touch, and arrow-key reading for keyboard users. The line charts have a 2px line with a faint wash, an end label and a **Show table** view of the same numbers. Colors come from one colour-blind-checked palette with a dark theme that follows your system setting.

How it talks to the API: `src/api/http.ts` is one small request function (token in, `ApiError` out); `src/auth` holds the login token (in `sessionStorage`, so it ends with the tab) and logs out when the API says the token is no longer valid; `src/api/queries.ts` wraps each endpoint in a TanStack Query hook. Money stays a string until the moment it is drawn or formatted. The API must list the web address in `CORS_ORIGINS` (Compose already does for `http://localhost:8080`; use `localhost`, not `127.0.0.1`).

## Local development

Run only the database in Docker, and the API and web app on your machine for fast reloads.

```bash
# 1. Database (exposed on localhost:3307)
docker compose up -d db

# 2. API  (Python 3.12+)
cd api
python -m venv .venv && source .venv/bin/activate      # Windows: .venv\Scripts\activate
pip install -r requirements-dev.txt
export DATABASE_URL="mysql+pymysql://trading:trading@localhost:3307/trading"
uvicorn app.main:app --reload

# 3. Web  (Node 22+), in another terminal
cd web
npm install
npm run dev                                             # http://localhost:5173
# (the API's CORS_ORIGINS defaults to this address; VITE_API_URL points the web app at the API)
```

## Tests and checks

```bash
# API
cd api && ruff check . && ruff format --check . && pytest

# Web
cd web && npm run lint && npm test && npm run build
```

API tests run on in-memory SQLite by default, so they need no running database. To run the same suite against MySQL (as CI does), use a **separate, throwaway database**: the tests wipe and rebuild it.

```bash
docker compose up -d db
docker compose exec db mysql -uroot -proot -e "CREATE DATABASE IF NOT EXISTS trading_test"

cd api
# bash:        TEST_DATABASE_URL="mysql+pymysql://root:root@localhost:3307/trading_test" pytest -q
# PowerShell:  $env:TEST_DATABASE_URL="mysql+pymysql://root:root@localhost:3307/trading_test"; pytest -q
```

(`root:root` are the default local credentials from `docker-compose.yml`; adjust if you changed them in `.env`.)

CI also builds the full Docker Compose stack against a fresh MySQL, then through the live API: creates an account, sends a trade twice, and imports a sample MT5 report twice to prove idempotency. The sample report (`api/tests/fixtures/mt5_sample_report.xlsx`) is synthetic; regenerate it with `python -m tests.mt5_builder`.

> **Never commit real trading history.** `.gitignore` excludes `*.xlsx` outside the test fixtures. Keep your own exports outside the repo.

## Roadmap

- [x] **Phase 0:** foundations (repo, Compose, CI, health checks)
- [x] **Phase 1a:** data model, migrations, secured idempotent ingest API, CLI
- [x] **Phase 1b:** MT5 Excel report importer
- [x] **Phase 1c:** MQL5 reporter EA that posts closed trades
- [x] **Phase 2:** analytics engine (equity, drawdown, expectancy, breakdowns) and a `stats` CLI command
- [x] **Phase 3a:** login + read endpoints over the analytics
- [x] **Phase 3b:** manage accounts and API keys, and import reports, with a login
- [x] **Phase 4a:** React dashboard: login, accounts, overview with balance and drawdown charts
- [x] **Phase 4b:** account tabs, trades table (filters, sorting, paging) and breakdown charts
- [x] **Phase 4c:** import page (check, then import), account settings and API key management
- [ ] **Phase 5:** backtester *(stretch)*
- [ ] **Phase 6:** real-time updates *(stretch)*
- [x] **Phase 7a:** hardening: login throttling, request size limits, security headers, start-up checks
- [x] **Phase 7b:** read-only demo mode with invented sample data
- [x] **Phase 7c:** free-tier deploy on Azure (VM plus managed MySQL, Caddy HTTPS, nightly backups, optional CI deploy); first live deploy done, see `docs/DEPLOY.md`
- [ ] **Phase 7d:** browser end-to-end test (login, import, overview)
- [ ] **Phase 8:** portfolio polish (screenshots, architecture diagram and decisions section done; a short screen recording is still to do)

## Disclaimer

For analysis and education only. Not financial advice.
