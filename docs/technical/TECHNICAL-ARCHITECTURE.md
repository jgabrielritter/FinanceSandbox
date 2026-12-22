# Technical Architecture

Status: implemented for Phase 1 (foundation) and Phase 2 (Personal Finance MVP). Also built for the app release: the API server (`server/`), the app's synced client (`src/services/sync/`), sign-in and account screens, and the Tauri 2 app shell (`src-tauri/`, [APP-SHELL.md](APP-SHELL.md)), built and tested on Linux; iPhone, iPad, Mac and Windows builds still need their own machines. Accounts are on when the build has a server address (`VITE_API_URL`); without one the app is guest-only. Sections marked **Planned** describe intended structure that is not built.

Finance Sandbox ships as **installed apps** (iPhone and iPad, Mac, Windows), with the React UI inside a native shell, and our own Node server with Postgres for accounts and sync. There is no public website. See [BACKEND-DECISION.md](BACKEND-DECISION.md).

Source of truth for product intent: `docs/finance-sandbox/` (unchanged copies of the supplied documents). This document records how the current code realises them.

## 1. Stack and why

| Concern | Choice | Reasoning |
|---|---|---|
| UI | React 19 + TypeScript (strict, `noUncheckedIndexedAccess`) | Requested stack; strict typing matters for money code. |
| Build | Vite 8 | Fast dev server, static output that any host can serve. |
| Styling | Tailwind CSS v4 with CSS-variable design tokens (`src/index.css`) | Tokens defined once, mapped into Tailwind via `@theme inline`; light/dark flip in one place. |
| Routing | React Router 7 (data router, lazy routes, one route loader) | Feature pages are code-split; the dashboard is in the app chunk. The lesson route's loader fetches that module's lesson text alongside the page code. See §6. |
| State | A single immutable `AppState` held by `SimulationApi`, read with `useSyncExternalStore` | No state library needed; immutability gives atomic commits for free. |
| Persistence | `StateRepository` interface; `LocalStorageRepository` on the device, `InMemoryRepository` in tests, `DocumentSession` on the server | One interface, so the server runs the same engine over a Postgres row. |
| Sync (signed-in learners) | `SyncedSimulation`: a local preview engine plus a command outbox, sent with `fetch` | Our own engine already decides every result, so a sync library would add nothing it needs. See §3 and BACKEND-DECISION.md §5. |
| Server | Node 20+ on `node:http`, Postgres 16 via `postgres` (porsager; Unlicense, no dependencies of its own) | About ten literal routes did not justify a web framework (non-negotiable 14). The driver gives tagged-template queries that are parameterized by construction. |
| App shell | Tauri 2 (`src-tauri/`, Rust) with seven app commands and no plugins; `keyring` (MIT or Apache-2.0) for the OS credential store | One shell for iOS and iPadOS, macOS and Windows using the system web views. Plugins were not needed for three small jobs: a file store, the session item and the platform name. See BACKEND-DECISION.md §8 and [APP-SHELL.md](APP-SHELL.md). |
| Fonts | Self-hosted via `@fontsource` (IBM Plex Sans, Source Serif 4) | No third-party font requests; works offline. |
| Tests | Vitest + jsdom + Testing Library + axe-core; fast-check; Playwright + `@axe-core/playwright` | Unit, integration, UI and real-browser accessibility coverage. fast-check (MIT, dev-only, one dependency: `pure-rand`, MIT; nothing ships to the browser) generates random inputs and shrinks failures to minimal counterexamples; writing a generator and shrinker by hand would be more code to trust than the money logic it checks. |
| Lint | ESLint 9 flat config, typescript-eslint, react-hooks, jsx-a11y | Includes three project rules: no `Math.random` (deterministic simulations), no direct ledger imports from UI code, and no browser globals in `src/domain` or `src/services` (they must also run on a server). |

Dependencies deliberately **not** added: a state-management library, a chart library (charts are small SVG components), a UI kit, a date library, any market-data or banking API. App runtime dependencies are `react`, `react-dom`, `react-router`, the two font packages and `@tauri-apps/api` (its IPC call only, loaded inside the installed app). The server adds one: `postgres`. It is never bundled into the app (`tooling/bundleBudget.ts` would catch it).

## 2. Layering

```
src/
  domain/      Pure TypeScript. No React, no I/O, no clock, no randomness.
    core/        money (integer cents, basis points, rounding), dates, Result, fingerprint
    ledger/      account model, double-entry ledger, transaction processor, system accounts
    holdings/    share positions and cost basis (used by the retirement account)
    identity/    financial snapshot, net worth, cash flow, goals (read models)
    budget/      budget plans and planned-vs-actual view
    paycheck/    take-home pay estimate
    lending/     amortization
    learning/    curriculum (catalogue), lessons/ (text and checks per module, loaded on demand),
                 explanations, exercise definition/simulation/evaluation, progress
    scenarios/   fictional seed profile and synthetic price data
  data/        StateRepository interface and implementations (localStorage, in-memory, the shell's files): saved text
               plus one backup slot; the device stores for a signed-in learner's synced copy and session;
               tauriBridge.ts (the shell's commands)
  services/    AppState shape, operations (pure state transitions), SimulationApi, selectors,
               migrations/ (versioned upgrades of saved data, with a real old-release fixture),
               simulationClient.ts (the methods screens may call), sync/ (synced client, outbox,
               HTTP transport, and the command table shared with the server), account/ (sign-in,
               the guest-or-account switch, the server's account routes), http.ts (one JSON request)
  platform/    Platform adapters: device family, file save/share, app lifecycle (resume → sync), haptics.
               Used by app/ and features/ only; domain and services may not import it (lint).
               See docs/architecture/ios-platform-architecture.md
  app/         Providers, router, application shell (sidebar from 1024 pt, tab bar and top bar below)
  ui/          Design-system components (no business logic)
  features/    Pages composed from ui/ components and SimulationApi calls
  test/        Test setup and helpers
e2e/           Playwright specs (desktop + mobile)
tooling/       Build-time checks (bundle budget); tauri.mjs (adds the server's address to the shell's CSP)
src-tauri/     The installed app's shell (Tauri 2, Rust): file store, session in the OS keychain, platform,
               capabilities, CSP, icons. See APP-SHELL.md.
server/
  migrations/  Postgres schema as numbered SQL files
  src/         API server: config, auth (email codes, sessions), learner documents,
               command list and sync, HTTP plumbing. Imports src/domain and src/services.
  test/        Integration tests against a real Postgres (npm run test:server)
```

Rules enforced by code review and lint:

1. **The UI never calculates authoritative balances or posts to the ledger.** `src/features`, `src/ui` and `src/app` cannot import `domain/ledger/ledger` or `domain/ledger/processor` (ESLint `no-restricted-imports`). They call `SimulationApi` methods and read derived values through `services/selectors`.
2. **The domain is deterministic.** Time comes in as arguments (`PostingContext.today`, `recordedAt`). `Math.random` is banned by lint.
3. **All money is integer cents.** Rates are integer basis points. See `LEDGER-SPECIFICATION.md`.

## 3. Request flow

```
Component ──calls──▶ SimulationApi.transfer(input, idempotencyKey)
                         │  builds a FinancialCommand
                         ▼
                   processCommand(ledger, command, ctx)   (domain, pure)
                         │  validate → build balanced draft → check funds → post
                         ▼
                   new AppState (or DomainError)
                         │  commit = replace state, persist via StateRepository, notify subscribers
                         ▼
Component ◀──useAppState(selector)── re-render with derived values
```

On start-up, `SimulationApi` reads the saved text, parses it and runs `migrate()` (services/migrations) before verifying the ledger. Saved data is only replaced once a copy is in the backup slot, and is never replaced when it comes from a newer release or an upgrade fails (DATA-MODEL §7).

`SimulationApi` is the backend boundary. Every method is `async` and returns `ApiResult<T>` (`{ ok: true, value } | { ok: false, error }`), so it can be replaced by an HTTP client without changing callers. See `API-SPECIFICATION.md`.

Screens depend on `SimulationClient` (`services/simulationClient.ts`), the public methods of `SimulationApi`. There are two implementations:
- **Guest:** `SimulationApi` itself, saving on the device. This is what the app runs today.
- **Signed in:** `SyncedSimulation` (`services/sync/`). Each change runs at once on a local `SimulationApi`, which acts as a preview. The change is then queued and sent to the server, which runs it again and keeps the record. The server's reply replaces the preview, and anything still queued is replayed on top. API-SPECIFICATION.md §8 covers retries, refusals and offline use.

`Account` (`services/account/account.ts`) decides which one the screens get. It is plain TypeScript with a subscribe-and-snapshot interface, like `SimulationApi`:
- it restores a saved session at start-up, before the first page renders (`main.tsx`);
- it signs in and handles the guest-progress choice (BACKEND-DECISION.md §6);
- it signs out and deletes the account.

`AccountProvider` hands the current client to `SimulationProvider`. When the client changes, the provider is keyed by a generation number, so every page starts over with the new simulation and none keeps reading the old one. Toasts sit outside it and survive the switch.

The sync engine (`syncedSimulation.ts`) and the sign-in page load on demand. A guest never downloads them, and the bundle check enforces this (§6).

## 4. Persistent profile vs. challenge accounts

Implements the "Virtual money: persistent profile plus isolated challenge accounts" recommendation from `06-Roadmap-and-Open-Decisions.md`.

- Every account has `scope: 'profile' | 'challenge' | 'system'`; challenge accounts carry a `challengeId`.
- The ledger rejects a transaction that mixes profile and challenge accounts, or two different challenges (`SCOPE_VIOLATION`).
- Read models take a `ScopeFilter`; dashboard figures use `PROFILE_SCOPE`, so challenge activity never changes net worth.
- Challenge accounts appear in the banking simulator in a separate, collapsed, read-only group labelled "Challenge account · isolated".

## 5. Startup, persistence and integrity

- On load, `SimulationApi` reads the stored state, checks the schema version, runs `verifyOnLoad` (rebuilds the balance projection from posted entries and compares) and reports `restored` / `repaired` status, which the shell surfaces to the learner.
- If stored data is unreadable, the app starts from the fictional seed and shows an error notice rather than crashing.
- `Settings & account → Your data` shows a live reconciliation result and offers JSON export, reset, and delete-all.

## 6. Packaging, server and bundles

The app build (`dist/`) is the front end the native shell (`src-tauri/`, [APP-SHELL.md](APP-SHELL.md)) packages. It is not deployed as a website. `npm run preview` serves it in a browser for testing. Inside the shell, `deviceStores()` picks files and the OS keychain instead of localStorage before the first render.

The server builds separately (`npm run server:build` → `dist-server/`). It runs on any Node 20+ host with Postgres 16, configured by environment variables (README). It applies pending migrations on start. A request runs the learner's commands inside one transaction that holds the learner's row lock (BACKEND-DECISION.md §3).

The bundle sizes below matter less inside an installed app, because the files are local. The budget stays, because start-up time on older iPhones still depends on how much JavaScript is parsed.

What loads when (sizes from the 2026-12-16 build):

| Loaded | Contents | Size |
|---|---|---|
| First page | `react-*.js`: React, React DOM, scheduler, React Router. Named in `vite.config.ts` so its hash changes only on a dependency upgrade; an app release re-downloads only the app chunk. | 311 kB (98 kB gzip) |
| First page | `index-*.js`: everything else the first page imports (domain, services, app frame, dashboard, curriculum catalogue, the account controller and HTTP client, the shell's store classes). Kept as one chunk by a `$initial` group rather than cut into shared chunks. | 202 kB (63 kB gzip) |
| Opening a page | Each feature page other than the dashboard (route `lazy`). | 1–19 kB each |
| Opening a lesson | That module's text and knowledge checks (`domain/learning/lessons/*`), fetched by the lesson route's loader in parallel with the page code. | 1–8 kB each |
| First submission | The exercise's month or statement simulation and its scoring (`SimulationApi` imports them on demand). | 6–8 kB each |
| Signed in | The sync engine (`syncedSimulation.ts`), loaded by `createAccount` when a session starts | 11 kB (3 kB gzip) |
| Signing in | The sign-in page | 8 kB (3 kB gzip) |
| Installed app only | The shell's IPC bridge (`tauriBridge.ts` and `@tauri-apps/api/core`), loaded by `deviceStores()` when the app runs in the shell | 0.5 kB |

`tooling/bundleBudget.ts` fails the build if any chunk is over 500 kB, the up-front JavaScript is over 170 kB gzip, or a module meant to load on demand (lesson text, exercise simulation and scoring, the sync engine, the sign-in page, the shell's bridge) is reachable from the entry through static imports. Raise the budget deliberately and record why in KNOWN-ISSUES.

When code or content cannot be downloaded (offline, or files replaced by a newer release), a page shows "This page couldn’t load" inside the app shell with Reload and Dashboard actions, and `SimulationApi` returns `UNAVAILABLE` for a check answer or a submission. Nothing in the simulation changes in either case.

## 7. Decisions on open questions

| Open decision (doc 06) | What the MVP does | Recommendation |
|---|---|---|
| Positioning: academy + simulators | Learn and Simulations share one ledger; lessons link to practice and practice links back to explanations. | Keep. |
| Initial audience | Beginner content; guided mode on by default; independent mode in Settings. | Keep; add intermediate tracks with Phase 3. |
| Simulation style: realistic + overlays | Banking UI resembles a bank app; "Explain" overlays follow the What / Why / How / What can go wrong / Try it pattern. | Keep. |
| Initial platform | Decided 2026-12-15: installed apps for iPhone and iPad, Mac and Windows, wrapping this UI. Layouts are tested at 1440×900 and a phone viewport. | The shell's end-to-end test runs the app in WebKitGTK (`npm run test:e2e:app`). Still add Playwright WebKit runs and check on Safari and iPhone. |
| Virtual money | Persistent profile + isolated challenge accounts, enforced in the ledger. | Keep. |
| Market data | No external data. A synthetic price file (`scenarios/marketData.ts`) values two fictional funds and is labelled with provenance. Historical replay is **Planned** for Phase 3 after a licensing review. | Evaluate free/redistributable historical sources (licence terms first) before any integration. |
| Real money | Out of scope; no payment or bank connections exist. | Keep out of scope. |
| Progression | Mastery levels from process-based criteria; reasoning questions and written trade-offs are scored. | Keep. |
| Authentication (Phase 1 item) | Built: emailed sign-in codes, device sessions, sync with an offline outbox, guest import, sign-out and in-app account deletion, from the server to the screens. Guest use remains, and is the only mode when the build has no server address. | The installed app keeps the session in the OS keychain and the simulations in files (APP-SHELL.md). Next: an email provider and hosting (BACKEND-DECISION.md §11). |

## 8. Planned (not built)

- The iPhone and iPad project (`tauri ios init` on a Mac), signing, notarization and store submission. See [APP-SHELL.md](APP-SHELL.md), "Not done yet".
- Brokerage, trading, real-estate, corporate-finance and retirement environments (Phases 3–4). The ledger already supports securities buys/sells, dividends, cost basis and realized gains, which the seed uses for a retirement fund, but there is no trading UI.
- Historical-replay scenario mode.
