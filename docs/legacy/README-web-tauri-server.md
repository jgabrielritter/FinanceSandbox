> **Legacy.** This was the repository README while the product was a React web app with a Tauri
> shell and a Node/Postgres server. Those projects (`src/`, `src-tauri/`, `server/`, `render.yaml`)
> are kept for reference and for the conformance vectors the Swift engine is tested against, but
> they are **not** the shipping app. The shipping app is the native iPhone and iPad app in
> `apple/`; see the root [README](../../README.md). Moved here on 2026-12-26 unchanged below this note.

# Finance Sandbox

A financial education and simulation platform. Learners study short lessons, then practise with a simulated financial identity: bank accounts, a budget, a credit card, a student loan and a retirement account, all backed by one double-entry ledger. **Everything is simulated. No real money, bank or brokerage accounts, or market data are used.**

This repository contains Phase 1 (foundation) and the Personal Finance MVP from Phase 2. Product documents are in `docs/finance-sandbox/` and remain the source of truth.

Finance Sandbox will ship as installed apps for iPhone and iPad, Mac and Windows, not as a website. **iPhone and iPad are the primary platforms.** On iPhone, iPad and Mac the app is moving to a native Swift/SwiftUI client in [`apple/`](apple/README.md) ([architecture](docs/migration/swift-migration-architecture.md), [roadmap](docs/development/swift-migration-roadmap.md)); until it reaches parity, the shipping app everywhere, and the app on Windows for good, is the React UI inside a native shell (Tauri 2, `src-tauri/`), and accounts and sync come from our own server (`server/`, Node and Postgres). Learners can use the app as a guest, saving on the device, or sign in with an emailed code. Signing in saves their simulation to their account and syncs it across devices, with changes made offline sent later. Accounts are on when the app is built with a server address (`VITE_API_URL`). See [the backend decision](docs/technical/BACKEND-DECISION.md).

## What works today

- **First-run setup** (`/welcome`): name, experience, a focus area, the fictional starting accounts, an emergency-fund target and guided or independent mode. Ends on a recommended first lesson; can be skipped, and re-run from Settings.
- **Dashboard**: net worth, available cash, monthly income and expenses, accounts, cash-flow chart, recent activity, savings goal, learning path, recommendations, skills.
- **Banking simulator**: deposits, transfers, cash withdrawals, purchases, bill payments (immediate or scheduled), credit-card and loan payments, cancelling scheduled payments, reversals, and the balanced ledger entries behind every transaction. The credit card has monthly statements with a minimum payment, due date, utilization and history.
- **Simulation clock**: advance time to receive payroll, settle scheduled bills, earn savings interest and be charged card interest or a late fee when a statement isn't paid.
- **Investing simulator** (`/simulations/investing`): a brokerage account funded from checking, seven fictional funds and companies with synthetic daily prices, market and limit orders that fill as the clock advances, holdings, gains, allocation, plain-language observations, dividends and money market interest, and the account's value over time. See [INVESTING.md](docs/technical/INVESTING.md).
- **Budgeting simulator**: monthly plans, planned vs. actual from the ledger, utilisation status, custom categories.
- **Learn**: four modules, fifteen lessons (managing a first paycheck; everyday banking; credit cards and utilization; what you own when you invest; building a diversified portfolio) with an interactive take-home pay calculator, a payoff comparison, knowledge checks and "Explain" overlays.
- **Challenge: Managing Your First Paycheck**: build a plan for a $65,000 salary, run it through a simulated month in isolated challenge accounts, get scored feedback, retry and compare attempts. Unfinished plans save automatically as a draft and pick up where you left off.
- **Challenge: Pay Down a Credit Card**: choose how much and when to pay on an $1,800 balance, run three statement cycles, and see the interest, fees, utilization and cash cushion that result.
- **Challenge: Build a Diversified Portfolio**: invest $25,000 for a moderate risk profile, decide in advance what to do in a market drop, run a scripted year and compare holding, rebalancing and selling.
- **My Progress** and **Settings** (learning mode, theme, motion, text size, export, reset).

Planned divisions (Trading, Real Estate, Corporate Finance, Credit & Retirement) are listed in the app with their roadmap phase; they are not built.

## Requirements

- Node.js 22 (see `.nvmrc`) and npm.
- PostgreSQL 16, only for the API server and its tests.
- Rust (stable) and the platform's build tools, only for the app shell (see [the app shell](docs/technical/APP-SHELL.md)).

## Local development

```bash
npm install
```

```bash
npm run dev
```

Open the URL Vite prints (default http://localhost:5173).

## Checks

```bash
npm run check
```

Runs typecheck, lint, unit/integration/UI tests and the production build. The build fails if the JavaScript a learner downloads up front grows past its budget (see docs/technical/TECHNICAL-ARCHITECTURE.md §6). End-to-end tests (desktop and mobile Chromium, with accessibility scans):

```bash
npm run test:e2e
```

If Playwright's Chromium is not installed on your machine, install it once with `npx playwright install chromium`.

The same tests in WebKit, the engine on iPhone, iPad and Mac (Mac, iPad and iPhone viewports):

```bash
npx playwright install --with-deps webkit
npm run test:e2e:webkit
```

CI runs all of these, the server tests against PostgreSQL 16 and the app shell tests on every pull request into `main` and every push to `main` ([CI](docs/development/ci.md)).

The unit suite includes property-based tests (fast-check) for the ledger, money, card statements and the data upgrade. They use a new random seed each run; a failure prints a seed to replay it (see docs/technical/TESTING-STRATEGY.md §1).

## Build

```bash
npm run build
```

The output in `dist/` is the app's front end. The native shell packages it; it is not deployed as a website. `npm run preview` serves it in a browser.

## App shell

The installed app is the same front end in a Tauri 2 window, which keeps the simulation in files and the session in the OS keychain ([the app shell](docs/technical/APP-SHELL.md)). Open it on the dev server:

```bash
npm run app:dev
```

Build the app and its installer for this computer (`src-tauri/target/release/bundle/`):

```bash
npm run app:build
```

Both read `VITE_API_URL` and allow the app to connect to that server only. The shell's own tests:

```bash
npm run test:app
```

On Linux with Xvfb, tauri-driver and WebKitWebDriver, the built app can be driven against the real server:

```bash
TEST_DATABASE_URL=postgres://user:password@localhost:5432/postgres npm run test:e2e:app
```

The **App shell** workflow in GitHub Actions builds and tests it on macOS and Windows when started by hand. It also builds the iPhone and iPad app for the iOS Simulator.

### iPhone and iPad in Xcode

The Xcode project is in `src-tauri/gen/apple`. On a Mac with Xcode, add the iOS Rust targets once (`rustup target add aarch64-apple-ios aarch64-apple-ios-sim`), then:

```bash
npm run ios:dev
```

Xcode opens on the project. Pick an iPhone or iPad simulator and press Run, and keep the terminal open while you work. Details, including running on your own device, are in [the app shell](docs/technical/APP-SHELL.md).

## API server

Needs PostgreSQL 16. Locally:

```bash
createdb finance_sandbox
```

```bash
npm run server:build
```

```bash
DATABASE_URL=postgres://localhost:5432/finance_sandbox AUTH_CODE_SECRET="$(openssl rand -base64 48)" npm run server:start
```

The server applies pending migrations on start; `npm run server:migrate` applies them without starting. With the development mailer, sign-in codes are printed to the server log.

Integration tests run against a real Postgres. Each test file creates and drops its own database, so point `TEST_DATABASE_URL` at a role that may create databases:

```bash
TEST_DATABASE_URL=postgres://user:password@localhost:5432/postgres npm run test:server
```

`npm run check` does not need Postgres. It typechecks and lints the server, but does not run these tests.

To try accounts in a browser, start the server with `ALLOWED_ORIGINS=http://localhost:5173`, then run the app with the server's address:

```bash
VITE_API_URL=http://127.0.0.1:8787 npm run dev
```

Browser tests for accounts build the app with a server address and run it against the real server, on a throwaway database:

```bash
TEST_DATABASE_URL=postgres://user:password@localhost:5432/postgres npm run test:e2e:account
```

## Environment variables

The app reads one, at build time: `VITE_API_URL`, the API server's address. Without it the build is guest-only and makes no network requests. The app has no API keys.

The server reads:

| Variable | Required | Meaning |
|---|---|---|
| `DATABASE_URL` | yes | Postgres connection string |
| `AUTH_CODE_SECRET` | yes | At least 32 characters; key for hashing sign-in codes. Changing it invalidates codes in flight. |
| `PORT`, `HOST` | no | Default `8787` and `127.0.0.1` |
| `ALLOWED_ORIGINS` | no | Comma-separated app web-view origins allowed to call the API: `tauri://localhost` (Mac, iPhone, iPad) and `http://tauri.localhost` (Windows) for the installed app, `http://localhost:5173` for development |
| `TRUST_PROXY` | no | `true` only behind a proxy you run, to take the client address from `X-Forwarded-For` for rate limits |
| `SESSION_TTL_DAYS` | no | Days a session lasts without use. Default `90`. |
| `MAILER` | in production | `log` (development: prints codes to the log; refused in production), `resend` or `postmark` |
| `MAIL_FROM`, `RESEND_API_KEY`, `POSTMARK_SERVER_TOKEN` | with a real mailer | Sender address and provider key |

With `NODE_ENV=production` the server also requires `ALLOWED_ORIGINS` and a real mailer. The full list, start-up checks, health endpoints and logging are in [production configuration](docs/release/production-configuration.md).

Tests read optional `FC_SEED`, `FC_PATH` and `FC_RUNS` to replay or lengthen property tests. In the installed app, guest state, its backup and each account's synced copy are files in the app's data folder, and the session is in the OS keychain (see [the app shell](docs/technical/APP-SHELL.md)). In a browser, guest state is stored in localStorage under `finance-sandbox:state:v1` (data saved by an earlier version is upgraded on load, and the earlier copy is kept under `finance-sandbox:state:backup`); use **Settings → Your data** to export or delete either. A signed-in learner's session and synced copy are under `finance-sandbox:session:v1` and `finance-sandbox:sync:v1:<user id>`; signing out removes both.

## Project structure

```
src/domain     Pure financial logic: money, ledger, processor, budget, learning, scenarios
src/services   AppState, operations, SimulationApi (the backend boundary), selectors
src/data       Storage repositories
src/ui         Design-system components and charts
src/features   Pages
src/app        App frame, routing, providers
server         API server (Node, Postgres): migrations, source, integration tests
src-tauri      The installed app's native shell (Tauri 2, Rust): file store, keychain, configuration, icons
e2e            Playwright tests, and the installed-app test (e2e/app)
tooling        Build checks (bundle budget), the Tauri wrapper that sets the server address
docs           Product documents, technical specifications, development notes
```

## Documentation

- Technical: [architecture](docs/technical/TECHNICAL-ARCHITECTURE.md), [data model](docs/technical/DATA-MODEL.md), [simulation engine](docs/technical/SIMULATION-ENGINE.md), [ledger](docs/technical/LEDGER-SPECIFICATION.md), [API](docs/technical/API-SPECIFICATION.md), [testing](docs/technical/TESTING-STRATEGY.md), [design system](docs/technical/DESIGN-SYSTEM.md), [backend and app release decision](docs/technical/BACKEND-DECISION.md), [app shell](docs/technical/APP-SHELL.md)
- Development: [roadmap](docs/development/IMPLEMENTATION-ROADMAP.md), [log](docs/development/DEVELOPMENT-LOG.md), [known issues](docs/development/KNOWN-ISSUES.md), [MVP acceptance criteria](docs/development/MVP-ACCEPTANCE-CRITERIA.md), [CI](docs/development/ci.md), [Phase 2.5 baseline](docs/development/phase-2-5-baseline.md) and [log](docs/development/phase-2-5-implementation-log.md), [hosting and email options](docs/development/hosting-and-email-options.md), [security review](docs/development/security-review-phase-2-5.md)
- Release: [beta acceptance checklist](docs/release/beta-acceptance-checklist.md), [application identity and signing](docs/release/application-identity-and-signing.md), [production configuration](docs/release/production-configuration.md), [deploying on Render](docs/release/deploy-render.md), [tester install guide](docs/release/tester-install-guide.md)
- Product: [audience and age policy decision](docs/product/audience-and-age-policy-decision.md)

## Disclaimer

Finance Sandbox is for education. Scenarios, institutions, payees, prices and the tax estimate are fictional or simplified and are not financial, tax or investment advice.
