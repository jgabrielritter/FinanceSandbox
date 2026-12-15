# Finance Sandbox

A financial education and simulation platform. Learners study short lessons, then practise with a simulated financial identity: bank accounts, a budget, a credit card, a student loan and a retirement account, all backed by one double-entry ledger. **Everything is simulated. No real money, bank or brokerage accounts, or market data are used.**

This repository contains Phase 1 (foundation) and the Personal Finance MVP from Phase 2. Product documents are in `docs/finance-sandbox/` and remain the source of truth.

## What works today

- **First-run setup** (`/welcome`): name, experience, a focus area, the fictional starting accounts, an emergency-fund target and guided or independent mode. Ends on a recommended first lesson; can be skipped, and re-run from Settings.
- **Dashboard**: net worth, available cash, monthly income and expenses, accounts, cash-flow chart, recent activity, savings goal, learning path, recommendations, skills.
- **Banking simulator**: deposits, transfers, cash withdrawals, purchases, bill payments (immediate or scheduled), credit-card and loan payments, cancelling scheduled payments, reversals, and the balanced ledger entries behind every transaction. The credit card has monthly statements with a minimum payment, due date, utilization and history.
- **Simulation clock**: advance time to receive payroll, settle scheduled bills, earn savings interest and be charged card interest or a late fee when a statement isn't paid.
- **Budgeting simulator**: monthly plans, planned vs. actual from the ledger, utilisation status, custom categories.
- **Learn**: two modules, eight lessons (managing a first paycheck; credit cards and utilization) with an interactive take-home pay calculator, a payoff comparison, knowledge checks and "Explain" overlays.
- **Challenge: Managing Your First Paycheck**: build a plan for a $65,000 salary, run it through a simulated month in isolated challenge accounts, get scored feedback, retry and compare attempts. Unfinished plans save automatically as a draft and pick up where you left off.
- **Challenge: Pay Down a Credit Card**: choose how much and when to pay on an $1,800 balance, run three statement cycles, and see the interest, fees, utilization and cash cushion that result.
- **My Progress** and **Settings** (learning mode, theme, motion, text size, export, reset).

Planned divisions (Investing, Trading, Real Estate, Corporate Finance, Credit & Retirement) are listed in the app with their roadmap phase; they are not built.

## Requirements

- Node.js 22 (see `.nvmrc`) and npm.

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

The unit suite includes property-based tests (fast-check) for the ledger, money, card statements and the data upgrade. They use a new random seed each run; a failure prints a seed to replay it (see docs/technical/TESTING-STRATEGY.md §1).

## Build and deploy

```bash
npm run build
```

The output in `dist/` is a static single-page app. Deploy it to any static host and configure a fallback so unknown paths serve `index.html` (for example, a `/* /index.html 200` rewrite), otherwise deep links such as `/simulations/budget` will 404 on refresh. `npm run preview` serves the build locally.

## Environment variables

None for the app. It makes no network requests and has no API keys. Tests read optional `FC_SEED`, `FC_PATH` and `FC_RUNS` to replay or lengthen property tests. State is stored in the browser's localStorage under `finance-sandbox:state:v1` (data saved by an earlier version is upgraded on load, and the earlier copy is kept under `finance-sandbox:state:backup`); use **Settings → Your data** to export or delete either.

## Project structure

```
src/domain     Pure financial logic: money, ledger, processor, budget, learning, scenarios
src/services   AppState, operations, SimulationApi (the backend boundary), selectors
src/data       Storage repositories
src/ui         Design-system components and charts
src/features   Pages
src/app        Shell, routing, providers
e2e            Playwright tests
tooling        Build checks (bundle budget)
docs           Product documents, technical specifications, development notes
```

## Documentation

- Technical: [architecture](docs/technical/TECHNICAL-ARCHITECTURE.md), [data model](docs/technical/DATA-MODEL.md), [simulation engine](docs/technical/SIMULATION-ENGINE.md), [ledger](docs/technical/LEDGER-SPECIFICATION.md), [API](docs/technical/API-SPECIFICATION.md), [testing](docs/technical/TESTING-STRATEGY.md), [design system](docs/technical/DESIGN-SYSTEM.md), [backend decision (proposed)](docs/technical/BACKEND-DECISION.md)
- Development: [roadmap](docs/development/IMPLEMENTATION-ROADMAP.md), [log](docs/development/DEVELOPMENT-LOG.md), [known issues](docs/development/KNOWN-ISSUES.md), [MVP acceptance criteria](docs/development/MVP-ACCEPTANCE-CRITERIA.md)

## Disclaimer

Finance Sandbox is for education. Scenarios, institutions, payees, prices and the tax estimate are fictional or simplified and are not financial, tax or investment advice.
