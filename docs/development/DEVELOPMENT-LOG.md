# Development Log

## 2026-12-22 — iOS-first architecture alignment

### Scope

Make iPhone and iPad first-class targets: audit the stack for a production iOS app, decide the architecture, put platform boundaries in place, fix the compact layout, and write the iOS architecture, UX, development, release and testing documents and a revised roadmap.

### Decision

Keep Tauri 2 and the React front end; add native modules (haptics, share sheet, biometrics, notifications) at the edges. No SwiftUI front end now: the financial engine is TypeScript and also runs on the server, and Mac and Windows need the React UI anyway. Triggers for revisiting are in docs/architecture/ios-platform-architecture.md §3. Awaiting product-owner confirmation.

### Work completed

1. `src/platform/`: device family (iPad-as-Mac aware), file save/share (moved from `features/shared/download.ts`), lifecycle (`onResume`), haptics hook. Lint now stops domain and service code importing platform or UI code.
2. Sync resumes when the app is foregrounded, the network returns, or the page is restored; resent changes keep their ids, so nothing posts twice.
3. Compact layout (under 1024 pt): bottom tab bar (Home, Learn, Simulations, Challenges, Progress) and a top bar with the simulation date and Settings (with a dot when a signed-in learner's changes need attention). Replaces the hamburger drawer.
4. Safe areas (`viewport-fit=cover`), tab-bar clearance, toasts above the tab bar, scroll padding above the tab bar, Dynamic Type on iPhone and iPad.
5. CI's iOS Simulator build moved to `macos-26` (Xcode 26 is required for App Store uploads since 2026-04-28). `ITSAppUsesNonExemptEncryption = NO` in Info.plist.
6. Docs: architecture/ios-platform-architecture.md, architecture/platform-compatibility-matrix.md, product/ios-mobile-ux-specification.md, development/ios-development-plan.md, release/app-store-release-plan.md, testing/ios-device-testing-plan.md, roadmap/ios-first-development-roadmap.md.

### Verification results

See the pull request. Nothing was tested on a physical iPhone or iPad.

## 2026-12-22 — Phase 3 follow-ups: retirement plan trading, target mix and rebalancing, time-weighted return

### Scope

The three items INVESTING.md listed as next: trading and contributions in the retirement plan, a target allocation with rebalancing for the learner's own accounts, and a return percentage. Full description: [INVESTING.md](../technical/INVESTING.md) §8–§10.

### Work completed

1. **Retirement plan**: orders, buying power, held-back shares, the portfolio view and the value chart take an account (`brokerage` or `retirement`). The Investing page has a tab for each. The plan offers funds only, takes one-time contributions from checking or savings, and pays its funds' dividends into plan cash. Money cannot come out of the plan.
2. **Target mix and rebalancing** (`src/domain/markets/rebalance.ts`): a target per account, the current share against it, and a Rebalance button that places the sells and buys as one change on a weekday. New synced commands `setTargets` and `rebalance`, with server argument checks; `placeOrder` accepts `account`.
3. **Time-weighted return** on each point of the value history, shown above the chart next to the gain over money added.
4. **Bundle**: the first-paycheck exercise's rules moved to `firstPaycheckRules.ts` (KNOWN-ISSUES #35), and the build now fails if the exercise definitions or the investing screens reach the up-front JavaScript.

### Problems found and fixed

- The time-weighted return first treated a day's deposits as arriving before that day's close, which diluted the day's move by the new cash. Deposits now count as arriving after the previous close and are taken out of the later value.
- The retirement plan's chart started a month before its first posting (the account was opened earlier), drawing a long flat line at $0. The chart now starts at the first posting.
- The clock's message said every dividend went to the brokerage account; it now names each account.

### Verification results

- `npm run typecheck`, `npm run lint`: clean. `npm test`: 404 tests pass. Server tests against Postgres 16: 73 pass.
- `npm run build`: up-front JavaScript 167.9 kB gzip (was 168.9 kB before, 170.5 kB with the new code and no split).
- `e2e/investing.spec.ts` on desktop and phone: 22 pass, including a new plan, target and rebalance flow and axe checks of the plan tab. No sideways scrolling at 1280 px or on an iPhone 13.

## 2026-12-21 — Phase 3: dividends, account value, investing lessons and the portfolio challenge

### Scope

The rest of Phase 3 after the first slice: the parts INVESTING.md listed as next (lessons, a portfolio challenge with a market drop, dividends and money market interest, performance over time). Full description: [INVESTING.md](../technical/INVESTING.md) §4, §6 and §7.

### Work completed

1. **Dividends and money market interest** (`src/domain/markets/distributions.ts`, `payDistributions` in `src/services/investing.ts`): six of the seven instruments pay a fictional yield, monthly or quarterly, on the first weekday on or after the 15th, into brokerage cash through the ledger's `dividend` command. The clock pays them before filling orders, and its message says how much was paid. The Investing page shows dividends received and a year's expected payouts; each investment's page shows its yield, schedule and next payment.
2. **Account value over time** (`src/domain/markets/valueHistory.ts`): a chart of cash plus holdings at each weekday close since the account opened, with money added as a dashed second line. `BalanceLineChart` gained an optional reference series, which also appears in its data table and tooltip.
3. **Lessons**: the Investing division is available, with "What You Own When You Invest" (four lessons) and "Build a Diversified Portfolio" (three lessons), each with a worked example and a knowledge check, and two new skills. Two explanations: dividends and yield, and asset allocation and rebalancing. The "Start investing" focus now starts with the first investing lesson.
4. **Challenge: Build a Diversified Portfolio** (`src/domain/learning/exercises/portfolio*.ts`, `simulatePortfolio.ts`, `evaluatePortfolio.ts`, `src/features/challenges/Portfolio*.tsx`): allocate $25,000 with a live mix summary, choose a drop response, answer reasoning questions; the plan runs through a scripted 2027 with a 24% stock drop in isolated challenge accounts. Five criteria, two gates (selling at the low point, more than half in one company), a comparison of all three responses on scratch ledgers, drafts, attempt history and comparison, five achievements, and a recommendation once the module's lessons are done. Synced as `submitPortfolio`, with a server argument check.
5. **Bundle**: the new exercise's rules (`portfolioRules.ts`) are separate from its scenario text, so saving a draft does not load the exercise. The card paydown exercise got the same split (`cardPaydownRules.ts`), with tests that the rules match each definition.

### Problems found and fixed

- The money market fund's interest, written as a monthly price change of 0.32%, rounded away at a $1.00 price. In the challenge the fund now stays at $1.00 and pays its interest in cash at each month-end, as real money market funds do.
- With the first recovery path the year ended with stocks nearly flat, so all cash beat a 60/40 mix. The recovery is now stronger (stocks end about 8% up), so the scenario does not teach that cash wins over 12 years.
- The up-front JavaScript reached 171.6 kB gzip, over the 170 kB budget, mostly from exercise definitions that draft validation pulled in. Splitting rules from scenario text for both newer exercises brought it to 168.9 kB.
- On a phone, the navigation drawer stays open after advancing time from it. Left as is; the browser test closes it.

### Verification results

| Check | Result |
|---|---|
| `npm run check` | Pass; 37 files, 395 tests; up-front JavaScript 168.9 kB gzip (budget 170 kB) |
| `npm run test:server` (Postgres 16) | 72 passed |
| `npm run test:e2e` (desktop + Pixel 7) | 84 passed |
| `npm run test:e2e:account` | 4 passed |

Screenshots of the portfolio challenge (plan and results) and the Investing page after two months of dividends were reviewed at 1280 wide. Two wording fixes followed: asset class names kept their capitals, and the results no longer say the portfolio "peaked and then fell" when its high came after its low.

## 2026-12-21 — Phase 3: investing simulator, first slice

### Scope

The roadmap's next item that did not wait on the product owner: Phase 3 preparation, taken as far as a working first slice. The licensing question is settled by using fictional instruments with synthetic prices only. Full description: [INVESTING.md](../technical/INVESTING.md).

### Work completed

1. **Market data** (`src/domain/scenarios/marketData.ts`): seven fictional instruments with price models; deterministic, integer-only daily closes from one year before the start onward; anchors kept exactly, so seed-day valuations are unchanged.
2. **Orders** (`src/domain/markets/orders.ts`, `src/services/investing.ts`): market and limit orders, end-of-day fills, weekend queueing, 60-day expiry, cash and shares held back for open orders, rejection when they are gone, idempotent retries. The clock fills open orders each day.
3. **Portfolio view** (`src/domain/markets/portfolio.ts`): holdings, gains, allocation, weighted fund cost and observations.
4. **Saved data**: schema version 3 (`investing`), with a 2 → 3 upgrade.
5. **Sync and server**: four new commands, with argument checks in `server/src/commands.ts`.
6. **Screens** (`src/features/investing/`): the Investing page (account, holdings, allocation, observations, orders, markets), a page per investment with a price chart, an order ticket with a review step, and a transfer dialog. Four new explanations. The Simulations page lists Investing as available.
7. **Tests**: 10 market-data tests, 17 investing tests, 3 upgrade tests, 2 server tests and 8 browser tests (each on desktop and Pixel 7, with axe in light and dark).

### Problems found and fixed

- On a phone the Markets table pushed the page sideways. A screen-reader-only header label is absolutely positioned and escaped the table's scroll container. `ScrollRegion` is now `relative`, which fixes it for every table.
- After a refused order, the ticket's Confirm button was reused by React as the form's submit button, which submitted the form again and hid the error. The footer buttons now have keys. The banking transaction dialog had the same latent bug and has the same fix.

### Verification results

| Check | Result |
|---|---|
| `npm run check` | Pass; 36 files, 359 tests; up-front JavaScript 166.7 kB gzip (budget 170 kB, was 161.5 kB) |
| `npm run test:server` (Postgres 16) | 71 passed |
| `npm run test:e2e` (desktop + Pixel 7) | 72 passed |
| `npm run test:e2e:account` | 4 passed |

Screenshots of the Investing and security pages were reviewed at 1440×900 and on Pixel 7.

## 2026-12-16 — The Tauri 2 app shell

### Scope

Roadmap item 1: the native shell that turns the Vite build into installed apps (BACKEND-DECISION.md §8), with the shell's side of accounts: the session in the OS keychain, simulations in files, and the real platform at sign-in. Full guide: [APP-SHELL.md](../technical/APP-SHELL.md).

### Work completed

1. **`src-tauri/`** (Tauri 2.13, Rust):
   - `store.rs`: one JSON file per document in the app's data folder, written to a temporary file, flushed and renamed, so a save is whole or absent. Names are checked (no way out of the folder) and documents over 16 MB are refused.
   - `session.rs`: the session in Keychain (macOS, iOS) or Credential Manager (Windows) through `keyring` 3. The first session call of an install removes a session left by an earlier install, because iOS keeps keychain items after an app is deleted. Linux development builds use a file only its owner can read.
   - `lib.rs`: seven commands and nothing else. The capability grants only those; there are no plugins.
   - `tauri.conf.json`: a Content Security Policy with no inline code and no other hosts, `freezePrototype`, minimum iOS 16.4 and macOS 13.3 (Tailwind CSS v4 needs WebKit 16.4), and icons generated from `icons/source.svg`.
2. **The app's side** (`src/data/shellStores.ts`, `src/data/tauriBridge.ts`):
   - `ShellRepository`, `ShellSyncStore` and `KeychainSessionStore` implement the existing interfaces.
   - `ShellFiles` queues each file's calls, so saves land in the order they were made.
   - `devicePlatform` tells iPad from iPhone by screen size.
   - `deviceStores()` picks the shell's stores inside the app and localStorage in a browser. The bridge loads only inside the app (0.5 kB), which the bundle check enforces.
3. **`tooling/tauri.mjs`** (`npm run app:dev`, `app:build`): adds the build's `VITE_API_URL` origin to the policy, refusing plain http other than this computer.
4. **Account changes for a keychain that can refuse**:
   - Sign-in saves the session before anything else, so a refusal uploads nothing and leaves the learner a guest.
   - Sign-out always completes on the device.
   - A fresh sign-in removes a synced copy left by a sign-out that could not finish.
5. **Tests**:
   - 11 Rust unit tests (`npm run test:app`).
   - 11 app tests for the shell stores, and 2 more in the account controller.
   - `npm run test:e2e:app`: the built app in its real window on Linux, driven through tauri-driver with a small WebDriver client of our own, against the real server and a throwaway database.
6. **`.github/workflows/app-shell.yml`**: builds and unit-tests the shell on macOS and Windows and uploads unsigned, guest-only installers. It runs only when started by hand.
7. **Docs**: APP-SHELL.md (new), README, TECHNICAL-ARCHITECTURE, BACKEND-DECISION §8 and §11, DATA-MODEL, TESTING-STRATEGY, the roadmap, and KNOWN-ISSUES. Resolved #28 and #29; #26 partly resolved; new #31 to #33.

### Problems found

- **Buttons lost clicks in WebKit.** The end-to-end test stalled on the guest-progress choice: Continue did nothing. Logging the events showed the press landing on the button and the release on the page behind it. The cause was the pressed state: shrinking the button (and, when tried, a filter) puts it on its own compositing layer, and WebKit then missed it on release. Chromium never showed this, so every Playwright test had passed. Pressed buttons now change colour only (`src/ui/Button.tsx`). Confirm on Safari and an iPhone.
- **A removed session came back on Linux.** The startup hook and the commands saw different kernel keyrings, and the persistent keyring kept a key the app had removed. The first-install check moved into the session commands, and Linux development builds now keep the session in a private file. Linux is not a release platform.
- **The keychain can refuse**, unlike localStorage. Without the account changes above, a refused save after an upload would have left the simulation in the account and the learner signed out.

### Verification

- `npm run check`: typecheck, lint, 32 files and 323 tests, build. Up-front JavaScript is 160.6 kB gzip (budget 170).
- `npm run test:app`: 11 Rust tests. `cargo clippy --all-targets`: no warnings.
- `cargo check` for `x86_64-pc-windows-msvc` and `aarch64-apple-darwin` passes, so the keychain code compiles for Windows and macOS. iOS needs Xcode (`xcrun`).
- `npm run test:e2e:app`: passes on Linux (WebKitGTK).
- `npm run test:server` (48), `npm run test:e2e` (54) and `npm run test:e2e:account` (4).
- Mutation checks: skipping the session save before an upload fails the refused-keychain test, and skipping the clear on a fresh sign-in fails the refused-sign-out test.

## 2026-12-15 — Sign-in and account screens

### Scope

Roadmap item 1, second half: learners can sign in, bring their guest simulation to an account, see where their changes stand, sign out and delete their account. A build turns accounts on when it has a server address (`VITE_API_URL`). Without one it stays guest-only, as before.

### Work completed

1. **`Account`** (`src/services/account/account.ts`): which simulation the screens use.
   - Guest: `SimulationApi` on the device.
   - Signed in: `SyncedSimulation`.
   - It restores a saved session before the first page renders.
   - It handles the guest-progress choice: move the guest simulation to a new account, keep it on the device, or replace the account's simulation. A replacement carries the version the learner was shown, so a change made on another device meanwhile is never overwritten unseen.
   - Signing in again as the same account after a session ended keeps the queue and sends it.
   - Signing out, even offline, removes the account's copy and the session from the device.
   - Deleting the account happens only when the server confirms it.
2. **`HttpAccountApi`** (`account/accountApi.ts`): the server's account routes. The request code the sync transport used is now shared (`services/http.ts`), so both sort failures the same way.
3. **Screens**:
   - `/sign-in`: email, then a 6-digit code, with a new code on request. Mistakes in what was typed show on the field; connection problems and rate limits show as a problem with the attempt.
   - the guest-progress choice, with a named confirmation before replacing;
   - Settings → Account;
   - the account and sync line in the navigation;
   - notices above every page for an ended session and for refused changes (a polite live region);
   - a sign-in link on first-run setup;
   - sign-out options on the blocked screens for a signed-in learner.
   - Settings words a reset differently when signed in, because it reaches every device.
4. **Wiring**:
   - `main.tsx` builds the account with `createAccount`;
   - `AccountProvider` keys the simulation provider by a generation number, so every page starts over with the new simulation;
   - the sync engine and the sign-in page load on demand, which the bundle check now enforces.
5. **Tests**:
   - 21 new in the app suite: the controller against an in-process fake account server, and the screens with axe;
   - 6 in `server/test/account.test.ts` with the real HTTP client;
   - a new browser suite, `npm run test:e2e:account` (4 tests, desktop and Pixel 7), runs the built app against the real server on a throwaway database. It covers CORS, a reload, a second device, and colour contrast on every account screen.
6. **Docs updated**: BACKEND-DECISION §6 and §11, TECHNICAL-ARCHITECTURE, API-SPECIFICATION §8, DATA-MODEL §8, TESTING-STRATEGY, README (running with a server, `VITE_API_URL`), the roadmap, and KNOWN-ISSUES #1 and #27 (resolved), plus #29 and #30 (new).

### Problems found

- **Signing out after moving progress led to setup.** The browser suite showed it. After an upload, the guest simulation was reset completely, profile included, so a later sign-out sent the learner through first-run setup again. The guest simulation now starts over with fresh data and keeps the learner's name, setup and display settings. A controller test pins this.
- **Budget-only progress went unnoticed.** Budget edits are not in the audit history, so a guest who had only planned a budget would not have been asked about their simulation. Plans now count when they were edited after the simulation started.
- **The real server's reply had an extra field.** The start of sign-in also returns `sent: true`, which the fake did not. The client now returns only the fields it promises.
- **Test databases were left behind.** Playwright stops its servers with SIGKILL by default, so the helper never dropped its database. It now shuts down gracefully.
- **Mutation checks.**
  - Skipping the clearing of the account's copy on sign-out fails 4 tests.
  - Sending every upload as a plain import, instead of replacing the version the learner saw, fails 1 server test and 2 controller tests.

### Verification

- `npm run check`: typecheck, lint, 31 files and 310 tests, build. Up-front JavaScript is 159.7 kB gzip (budget 170), up from 155.1 kB: the account controller and HTTP client load on every start. The sync engine (3 kB gzip) and the sign-in page (3 kB) load on demand.
- `npm run test:server` against Postgres 16: 48 tests.
- `npm run test:e2e`: 54 tests. `npm run test:e2e:account`: 4 tests.

## 2026-12-15 — The app's synced client and offline outbox

### Scope

Roadmap item 1, first half: the app's side of sync. Screens keep calling the same methods. A signed-in learner's changes go through a device outbox to the server, and the app keeps working with no connection. Sign-in screens are the next step. Until then the app still starts as a guest.

### Work completed

1. **`SimulationClient`** (`src/services/simulationClient.ts`): the public methods of `SimulationApi`, which is what screens, `SimulationProvider` and `App` now depend on. `SimulationApi` gained the sync-state methods with guest answers (`local`, nothing queued).
2. **One command table** (`src/services/sync/commands.ts`): the 29 commands, their argument types, and how each runs on the engine. The server's sync now uses it, and its argument checks are typed against it, so the device and the server cannot disagree about a command. The wire types live in `sync/contract.ts`. The sync reply now includes the backup summary.
3. **`SyncedSimulation`** (`src/services/sync/syncedSimulation.ts`):
   - each change runs at once on a local preview engine and, if it changed something, is queued;
   - the device copy holds the server's document, its version and the outbox, and survives restarts;
   - commands go in batches of 100 with `knownVersion`;
   - the reply replaces the preview and queued changes are replayed on top;
   - refused changes are listed and the preview corrects itself;
   - unknown commands wait for a newer server;
   - retries back off from 1 to 60 seconds, or follow `Retry-After`;
   - an ended session keeps the queue;
   - a new device with no connection shows a "Connect to load your simulation" screen instead of offering to start over.
4. **`HttpTransport`** (`sync/transport.ts`): sorts every failure into try later, signed out or refused, so the outbox never reads HTTP. Uses `fetch` with a 20-second timeout. A 2xx reply that is not a sync reply counts as no connection.
5. **Device store** `LocalStorageSyncStore`, one key per account, until the shell's file store exists.
6. **Backup download** comes from the server for a signed-in learner. Settings and the saved-data screen now say so when the download fails; before, a failed download did nothing.
7. **Tests**: 12 new in the app suite (`transport.test.ts`, plus `syncedApp.test.tsx` with 3 tests), 17 for `SyncedSimulation` against an in-process fake server, and 4 in `server/test/client.test.ts` driving the real client against the real server.
8. **Docs updated**: BACKEND-DECISION §5 and §11, TECHNICAL-ARCHITECTURE, API-SPECIFICATION §8 (client behaviour), DATA-MODEL §8 (the device copy), TESTING-STRATEGY, README, the roadmap, and KNOWN-ISSUES #1, #27 and #28.

### Problems found

- **A repeated money command still saved.** When a form was submitted twice with the same key, the ledger correctly answered `duplicate: true`, but the engine still built a new state with an audit entry and saved it. On its own this only cost a write. With the outbox, the duplicate would have been queued and would have raised the server version for nothing. The engine now returns the unchanged state for a duplicate. Covered by the double-submit test on the device and on the server.
- **Mutation checks.**
  - Removing the `large` text size from the server's settings check makes `client.test.ts` fail with a refused change. This shows that the full-session test catches a client and server that disagree.
  - Disabling the new failed-download message fails its UI test.

### Verification

- `npm run check`: typecheck, lint, 29 files and 289 tests, build. Up-front JavaScript is unchanged at 155.1 kB gzip: the synced client is not in the app bundle until something starts it.
- `npm run test:server` against Postgres 16: 42 tests.
- `npm run test:e2e`: 54 tests.

## 2026-12-15 — App release direction, server schema and API

### Scope

The product owner chose:
- installed apps only (iPhone and iPad, Mac, Windows), with no website;
- the existing React UI wrapped in a native shell;
- our own Node server and Postgres;
- audience not yet decided.

This round turns the Proposed backend record into an accepted architecture, and builds and tests the server side. The app is not connected to it yet.

### Work completed

1. **Decision record accepted** (`docs/technical/BACKEND-DECISION.md`). It covers:
   - the server running the app's own engine;
   - one document per learner plus a command log, with reporting tables deferred until instructor features need them;
   - offline-first sync through a command outbox;
   - guest import;
   - email-code sign-in;
   - Tauri 2 as the recommended shell;
   - the App Store rules that shaped the server (account deletion, sign-in services);
   - what stays open for the audience decision.
2. **Schema** (`server/migrations/0001_initial.sql`): users, identities, sign-in codes, sessions, learner documents, document backups and the command log. The migration runner runs each file once, in a transaction, under an advisory lock, and refuses an applied file that was edited.
3. **Server** (`server/src/`), on `node:http` with the `postgres` driver, the only new runtime dependency:
   - sign-in with HMAC-stored codes and several rate limits;
   - opaque session tokens stored as hashes;
   - document read with upgrade on read;
   - sync, with every command result logged for idempotent retries;
   - import that is checked by the engine's own load path;
   - export and backup download;
   - account deletion;
   - CORS for app origins, gzip, and configuration checked at start-up.
4. **Shared code**: `LocalStorageRepository` moved to its own file, so the repository interface (imported by the server) has no browser types. The no-browser-globals lint rule now covers it.
5. **Tests**: 38 integration tests against a real Postgres, run with `npm run test:server` in a throwaway database per file. They cover:
   - migrations, including concurrent start-up and rollback;
   - the sign-in flow and every limit;
   - session expiry and sign-out;
   - sync retries and conflicts;
   - offline ordering;
   - ten concurrent syncs for one learner;
   - malformed and oversized input;
   - isolation between learners;
   - import rules and refusals (unreadable, newer, unbalanced);
   - upgrade-on-read with a backup;
   - the deletion cascade;
   - CORS.
6. **Docs updated**: BACKEND-DECISION, TECHNICAL-ARCHITECTURE, API-SPECIFICATION §8 (the HTTP contract), DATA-MODEL §8 (server tables), TESTING-STRATEGY, README (server setup and variables), KNOWN-ISSUES #1, #3, #15 and #22–#26, and the roadmap.

### Problems found

- **Double-encoded JSON.** The first smoke run showed every `jsonb` column holding a JSON *string*. postgres.js serializes a parameter it infers as `jsonb`, so pre-serialized text was encoded twice. The server then treated each stored document as unreadable and quietly started a fresh simulation.
  - Fixed by writing `${text}::text::jsonb`.
  - The sync tests now check that the stored value is an object. Putting the bug back fails 8 tests.
- **Calendar dates.** JavaScript accepts `2026-02-30T…` and rolls it over to March, while Postgres refuses it. Timestamps from devices are now checked as real calendar dates, so such a value is a 400 instead of a 500.
- **Sign-in codes after deletion.** Account deletion left pending sign-in codes (keyed by address, not user) until pruning. They are now deleted with the account.
- **Lock check.** Removing the row lock makes the concurrent-sync test fail, so the lock is covered.

## 2026-12-15 — Backend decision started

### Scope

Roadmap item 1 and KNOWN-ISSUES #1: decide how accounts and a server-side ledger should work. This round produces a proposal and evidence, not a backend; the choices that are the product owner's (platform, guest mode, audience age, budget, retention) are listed in BACKEND-DECISION.md §9.

### Work completed

1. **Requirements traced** from the product documents: auth in Phase 1, server-side validation of every financial action, replay protection, least privilege, reset and deletion, and instructor reporting in Phases 5–6.
2. **Measured** a learner's saved document: 27 KiB new; 490 KiB (37 KiB gzip) after six attempts and three simulated years. A transfer with save takes about 1 ms; the maximum 92-day clock jump takes about 16 ms; load verification takes under 1 ms. Exercise attempts are the fastest-growing part (about 19 KiB each).
3. **Checked server portability**: the service layer bundled for Node 22 (148 kB) ran a transfer, an idempotent retry, a clock advance and an exercise submission unchanged.
4. **Guards**: `serverPortability.test.ts` runs a full session in a Node test environment with no DOM, and an ESLint rule rejects browser globals in `src/domain` and `src/services` (checked by planting a `localStorage` call). The shared test setup now skips its DOM-only parts outside jsdom.
5. **Decision record** `docs/technical/BACKEND-DECISION.md`: where the rules run, how learner data is stored, guest mode, and a four-platform comparison with prices from the providers' documentation as of this date.

### Proposal in short

The server runs the existing domain and service code; each learner is a versioned document row plus reporting tables written in the same transaction; guest mode stays, with a one-time import that the server re-verifies; Supabase as the platform, subject to a Deno spike and the Pro plan before real learners.

### Problems found

- The official pricing pages for Supabase and Cloudflare could not be fetched from this environment (hosts not allowed); figures come from the providers' documentation via search and are marked for re-checking before sign-up.
- Firestore's 1 MiB document limit rules out storing a learner as one document there: an active learner would reach it after roughly 50 exercise attempts.

## 2026-12-14 — Bundle split

### Scope

Resolves KNOWN-ISSUES #16: the main JavaScript bundle was 522 kB (165 kB gzip), over Vite's 500 kB warning, because React, the router, the whole domain layer, every lesson's text and the first-paycheck simulation all shipped with the dashboard. Roadmap item 1.

### Work completed

1. **Measured first.** A source-map breakdown of the old bundle: React DOM 202 kB, React Router 91 kB, React and scheduler 11 kB, app code 201 kB (of which the curriculum file 24 kB, and first-paycheck simulation and scoring 15 kB, pulled in only because the dashboard imported the mastery labels from the scoring file).
2. **Lesson text per module.** `curriculum.ts` keeps the catalogue (titles, summaries, objectives, order, practice links and, new, `checkSkill`). Each module's text and knowledge checks moved, unchanged, to `domain/learning/lessons/<module>.ts`, loaded through `lessonContent.ts`. A one-off comparison confirmed the recombined lessons equal the originals exactly. The lesson route has a static loader, so the module's text downloads in parallel with the page code and the page renders complete, with no loading flash.
3. **First-paycheck code on demand.** Mastery labels and the shared result types moved to `exercises/mastery.ts`; `submitFirstPaycheck` now imports the month simulation and scoring on first use, as `submitCardPaydown` already did.
4. **React in its own chunk.** A named Rolldown group puts React, React DOM, scheduler and React Router in `react-*.js` (311 kB, 98 kB gzip). Its hash did not change when app code changed, so returning learners only fetch the app chunk after a release. A second group (`$initial`) keeps the rest of the first page's code in one app chunk (182 kB, 57 kB gzip); without it, Rolldown cut that code into six shared chunks with misleading names.
5. **Failed downloads.** A pathless layout route gives every page an error view inside the shell ("This page couldn’t load", with Reload and Dashboard) and a status while a page opened by URL loads. `SimulationApi` returns a new `UNAVAILABLE` error for a check answer or a submission whose code cannot be downloaded. Before, a failed download during a card submission was an unhandled rejection that left the submit button busy.
6. **Bundle budget.** `tooling/bundleBudget.ts`, a 70-line Vite plugin with no new dependency, fails the build if a chunk passes 500 kB, the up-front JavaScript passes 170 kB gzip, or lesson text or exercise simulation and scoring become reachable from the entry. Each failure mode was triggered once to check the message.
7. **Tests.** 14 curriculum consistency tests, 3 download-failure tests, a lesson-navigation test and one e2e test that blocks a lesson's text chunk and recovers. 256 unit/integration tests and 54 e2e tests pass.

### Result

| | Before | After |
|---|---|---|
| JavaScript before the first page | 522 kB in 1 file (165 kB gzip) | 494 kB in 3 files (156 kB gzip) |
| Re-downloaded after an app-only release | 165 kB gzip | 57 kB gzip |
| Largest chunk | 522 kB | 311 kB |

The first-load saving is modest (9 kB gzip), because most of the size is React and the router. The larger gains are caching across releases and the build check that stops the bundle growing back unnoticed.

### Decisions

- The vendor group names React and the router explicitly instead of matching all of `node_modules`, so a future library used on one page is not added to every page load.
- Lesson content is static content, not simulated state, so the lesson page reads it through the route loader rather than through `SimulationApi`; grading a check answer still happens behind the API.
- The budget (170 kB gzip) leaves room for Phase 3 to start without a fight, while still catching an accidental static import of a large module.
- The rest of the domain layer stays in the app chunk: the dashboard needs the ledger, statements and read models on first paint.

### Problems found and fixed during verification

- Turning on a split group changed how Rolldown chunked the remaining app code (six eager shared chunks); fixed with the `$initial` group.
- Vite warned about an extensionless import in its config; `tooling/` is imported with `.ts`, which the Node tsconfig now allows.
- A suspected bug (a knowledge-check answer carrying over to the next lesson) turned out not to exist: the shell already remounts the page per path. The test stays as a guard.

## 2026-12-14 — Randomised property tests

### Scope

Adds property-based tests for the parts of the app where a wrong number would matter most: the ledger and transaction processor, money arithmetic, the card statement engine and the version 2 data upgrade. Removes "property tests" from the roadmap's next steps.

### Work completed

1. **Dependency**: `fast-check` (MIT, one MIT dependency, `pure-rand`) as a devDependency only. Nothing ships to the browser. `src/domain/testing/property.ts` reads `FC_SEED`, `FC_PATH` and `FC_RUNS` so a failure can be replayed exactly and a long soak run is one command (TESTING-STRATEGY §1).
2. **Ledger** (`ledger.property.test.ts`, 3 properties, 300 runs each): up to 80 random actions per run (every command kind with valid and invalid amounts, exact retries, reused keys with changed content, reversals, double reversals, pending cancellations and clock moves). After every step the ledger must reconcile, debits must equal credits, cash must stay non-negative, card purchases must stay within the limit, sequences and ids must be unique and ordered, idempotency must be consistent and each reversal must mirror one posted original. Separately: a reversal right after a transaction restores every posted balance, and a refused command never changes the ledger it was given (inputs are deep-frozen).
3. **Money** (`money.property.test.ts`, 1,000 runs each): format/parse round trips, half-to-even division checked against BigInt, `allocate` sums exactly and stays within a cent of each share, ratio and interest monotonicity and bounds.
4. **Card statements** (`statements.property.test.ts`, 150 runs each): random cards (opening date, APR including 0%, limit, minimum floor, optional minimum rate, late fee including $0, due days) with random purchases and payment habits, run day by day through the same path as the clock (`src/domain/testing/cardScenario.ts`). Statements must chain and agree with the ledger; interest must follow the grace period, be dated correctly and stay under a highest-balance bound; late fees must post exactly when the minimum was missed; replaying past days must post nothing.
5. **Data upgrade** (`backfill.property.test.ts`): for random version 1 histories, the charges the upgrade backfills equal the charges the clock would have posted, are append-only and match the upgrade notes; histories that already have their charges gain nothing; the runner never throws on random JSON or damaged saves. In the last run 250 histories were checked (none skipped) with 718 backfilled charges.
6. **Totals**: 20 properties in 4 files and 4 regression tests; 238 unit/integration tests pass.

### Defects found and fixed

The statement properties found four defects in the credit module, each now also covered by a fixed regression test in `statements.test.ts` (all four fail on the previous code):

- **Lost interest at the limit**: the processor applied the credit-limit check to issuer interest and fees, so a card at its limit never received the charge. Issuer charges now post past the limit, as real issuers do (LEDGER-SPECIFICATION §4).
- **Two late fees sharing a key**: a card opened mid-month has a carried-in statement and a first full statement in the same month, and both late fees used the same idempotency key, so the second was rejected as a conflict. The carried-in statement's fee key now ends in `:opening`.
- **First-cycle interest decided too early**: when a card opens mid-month, the carried-in statement's due date can fall after the first full cycle closes. Interest was decided at the close, before the learner had a chance to pay in full. It is now decided the day after the later of the close and the previous due date, and dated that day (SIMULATION-ENGINE §6).
- **Zero late fee**: with `lateFee` 0 or a zero minimum, a $0.00 fee was offered to the processor. No fee is posted when min(fee, minimum) is zero.

### Decisions

- **Reversal of a card payment while charges hold the card over its limit** is still refused, now with `CREDIT_LIMIT_EXCEEDED` and a message that says so, rather than "would overdraw the account". Allowing it would let a reversal push a card further past its limit; the case is rare and recorded as KNOWN-ISSUES #21.
- Generators use mostly valid inputs with a few invalid ones, and coverage was checked with temporary statistics: in the ledger property every command kind was both accepted and refused, with 331 successful reversals and pending settlements in a 300-run sample.
- Run counts keep `npm run check` fast (the four property files finish in about 10 s when run in parallel); `FC_RUNS` raises them for a soak. Money ran at 5,000 runs and statements at 1,500 runs without failures.
- Property tests compare the migration with the clock and the statements with the ledger rather than with formulas copied from the code under test.

### Problems found and fixed during verification

- fast-check keeps arrays short unless `size: 'max'` is set, so the first ledger runs exercised only a few actions each.
- A money generator overflowed safe integers; the error was correct (`MoneyError`), so the generator was constrained to realistic proportions.
- Long soak runs hit Vitest's 5-second default; property tests use `PROPERTY_TIMEOUT`, which grows when `FC_RUNS` is set.
- The app tsconfig has no Node types, so the environment is read through `globalThis`.

## 2026-12-14 — Schema migrations for saved data

### Scope

Resolves KNOWN-ISSUES #2 (no schema migrations; unreadable or other-version data was replaced without a copy) and #19 (card charges not backfilled for data saved before the credit module).

### Work completed

1. **Migration runner** (`src/services/migrations/index.ts`): `MIGRATIONS` lists one step per version; `migrate(raw, context)` applies them in order and returns `current`, `migrated` (with each step's notes), `newer`, `unrecognized` or `failed`. It never throws, never modifies its input, and checks that each step produced the version it promised. `checkMigrationChain` verifies the chain covers 1 → `SCHEMA_VERSION`.
2. **Version 2** (`v1ToV2.ts`, `SCHEMA_VERSION` 1 → 2): `learning.drafts` is now required (an empty list is added where missing), and card interest and late fees the clock had skipped are posted. The backfill replays the days a charge could be due (`cardChargeDays`, new in the statement engine) through `postDueCardCharges`, a helper extracted from `advanceClock`, so the clock and the upgrade cannot disagree. A ledger that fails its integrity checks is not backfilled.
3. **Load path** (`SimulationApi.restore`): the repository now hands back saved text and keeps one backup slot (`finance-sandbox:state:backup`). Upgraded and unreadable data are copied to the backup before anything is overwritten. Data from a newer release, or data whose upgrade fails, is never overwritten: the app shows a choice screen instead of any page (download, reload, start fresh) and refuses changes until the learner starts fresh. Load status gained `upgraded` and a typed error `reason` with `blocking`.
4. **UI**: a "Saved data upgraded" notice lists each posting the upgrade added; the unreadable-data notice says where the copy is; Settings → Your data has a "Backup of earlier data" row with Download and a confirmed Delete. "Delete all local data" also removes the backup; a plain reset keeps it. First-run setup is skipped while the choice screen is showing.
5. **Real fixture**: `fixtures/v1-before-card-statements.json` was produced by running the release before the credit module (commit f50af3b) in a temporary worktree: setup, a transfer, one first-paycheck attempt, a saved draft, and the clock moved to Jan 10, 2027, leaving an unpaid November card statement.
6. **Tests**: 12 migration tests, 3 repository tests, 8 service tests (one replaced), 4 UI tests and 2 e2e flows on desktop and mobile. 214 unit/integration tests and 52 e2e tests pass.

### Decisions

- Upgrades run in the service layer on load, not in the repository, so a future server repository only stores text and the same steps can run server-side.
- The upgraded fixture's charges are compared with what the current clock posts for the same learner actions, rather than with numbers derived from the migration code. Both give a $30.00 late fee on Dec 26, 2026 and $3.64 of interest on Dec 31, 2026.
- Backfilled charges keep the dates they were due; their `recordedAt` is the upgrade time, so the history shows when they were added.
- Newer-version data blocks the app instead of starting fresh, because quietly starting over would lose the learner's progress the next time they open the newer release.
- Current-version data missing a required part is treated as unreadable (backed up, fresh start) rather than patched, because a valid version 2 save always has every part.
- One backup slot keeps storage use bounded (localStorage is ~5 MB, KNOWN-ISSUES #3).

### Problems found and fixed during verification

- `tsc --noEmit -p .` checks nothing in this project (the root tsconfig only has references); `npm run typecheck` (`tsc -b`) caught a toast tone that did not exist.
- The Settings backup text first read "saved simulation from 6:29 AM", which suggested the learner saved it then; it now says when the copy was kept.

## 2026-12-14 — Credit Cards & Utilization module

### Scope

Resolves KNOWN-ISSUES #5 (the profile card had no statement cycle) and gives the "Pay down debt" setup focus its own first lesson (#17). Adds the second module and the second exercise of Phase 2.

### Work completed

1. **Statement engine** (`src/domain/credit/statements.ts`): statements derived from the ledger (calendar-month cycles, due 25 days after close), minimum payment, interest on the average daily balance with a grace period, late fee capped at the minimum, utilization, and a payoff projection. Card terms gained three optional fields with defaults, so saved data loads unchanged. Issuer interest and fees are now non-reversible (LEDGER-SPECIFICATION §5).
2. **Profile card**: advancing the clock posts interest when a cycle closes and a late fee after a missed due date, with deterministic idempotency keys. Banking shows a Statement panel for the card: the latest statement and what it means, utilization against the 30% guideline (with a note that no credit score is calculated), the current cycle, minimum-only vs. paying in full, and the statement history. The payment dialog offers "Minimum due", "Statement balance" and "Current balance" amounts. The utilization metric now reads "Current balance ÷ credit limit".
3. **Lessons**: "Reading a credit card statement", "Interest and the minimum-payment trap" (with an interactive payoff comparison) and "Credit utilization", each with a knowledge check and practice link; four new Explain entries; a "Credit management" skill.
4. **Exercise "Pay Down a Credit Card"** (`/challenges/card-paydown`): six steps (brief, read the statement, payment plan, spending and cushion, reasoning, review). The plan runs through three statement cycles in isolated challenge accounts using the same statement engine; results show the criteria, each statement, a day-by-day timeline of real postings, consequences and the minimum-only comparison. Drafts, attempt history, revise and compare work as in the first exercise.
5. **Shared exercise code**: the draft and attempt logic of the first exercise moved into `useExerciseDraft` and `ExerciseParts` (draft status, restored notice, replace dialog, hints, attempt history, compare table, results sections), and both exercises use them. `ExerciseAttempt` is now a union by exercise id with type guards. Challenges lists both exercises; module cards link to their own challenge.
6. **Progress**: achievements "Statement reader", "Grace keeper" and "Debt strategist"; recommendations for an unfinished card plan and for the exercise once its lessons are done (or the debt focus lesson is).
7. **Accessibility**: a `ScrollRegion` component makes wide tables a labelled, focusable region only while they overflow (found by the mobile axe scan).
8. **Tests**: 10 statement tests and 20 exercise tests in the domain, 5 service tests, 3 UI tests, 1 e2e flow on desktop and mobile, and 3 more routes in the axe sweeps.

### Decisions

- Statements are derived, not stored, so they cannot drift from the ledger; only the charges they cause are postings.
- The exercise uses the same statement engine as the learner's card instead of its own arithmetic, so the lessons, the exercise and Banking always agree.
- The page's first-payment preview runs the real simulation on a scratch ledger that is thrown away, rather than repeating the payment rule in the UI.
- Scoring rewards no fees, low interest, low reported utilization and a cash cushion. The cushion criterion keeps "pay everything now" from being an automatic best answer.
- The card exercise's simulation and scoring load on first use to limit the main bundle (still 512 kB; KNOWN-ISSUES #16).

### Problems found and fixed during verification

- Re-running a cycle's interest included the cycle's own interest posting in its average daily balance, which tripped the idempotency check; the posting is now excluded (caught by the idempotency test).
- A scenario with no starting checking balance tried to post a $0 opening balance (caught by the late-fee test).
- Wide statement and comparison tables were not keyboard-scrollable on mobile (axe `scrollable-region-focusable`).
- Screenshot review: the results showed a raw date and month key, and the seed card's history listed an empty "Opening balance" row; both fixed.

### Verification results

| Check | Result |
|---|---|
| `npm run check` (typecheck, lint, Vitest, build) | Pass; 16 files, 188 tests passed. Build warns that the main chunk is 512 kB (162 kB gzip) |
| `npm run test:e2e` (desktop + Pixel 7) | 48 tests passed |

The statement panel, the exercise steps, results, Challenges and the interest lesson were reviewed in screenshots at 1440×900 and 390×844.

## 2026-12-14 — Persistent exercise drafts

### Scope

Resolves KNOWN-ISSUES #12: leaving the "Managing Your First Paycheck" exercise no longer loses an unsubmitted plan.

### Work completed

1. **Domain**: `validateFirstPaycheckSubmission` checks the shape and bounds of a plan and returns a clean copy (plans were not validated before; the API now rejects malformed submissions). `ExerciseDraft`, `buildDraft`, `sameDraftContent` and `sanitizeDrafts` in `learning/drafts.ts`. An unsubmitted draft becomes the first dashboard recommendation.
2. **Service**: `saveExerciseDraft` and `discardExerciseDraft`; submission deletes the draft in the same state change; saving unchanged content writes nothing; drafts that no longer match the exercise are dropped on load with an audit event. `LearningState.drafts` is optional, so existing saved data loads without a schema change.
3. **UI**: the exercise page saves 0.6 s after the last change and immediately when the learner leaves the page or closes the tab, shows "Draft saved at …", restores the plan and step on return with a notice, and asks before discarding or replacing a draft ("Start over", "Revise this plan"). Viewing an older attempt keeps the draft, with "Back to your draft". Challenges shows "Continue your plan". Amount fields now stop at $1,000,000 and custom lines at 12, matching the validator.
4. **Tests**: 25 domain tests, 7 service tests, 5 UI tests (including axe on the notice and dialog) and 1 e2e test on desktop and mobile that reloads immediately after typing.

### Decisions

- Drafts live in `AppState` behind `SimulationApi`, not in a separate storage key, so they move to a backend with everything else and are covered by export and reset.
- Changing steps alone does not create a draft; the first change to the plan does. This avoids "Finish your plan" prompts for learners who only read the brief.
- Draft saves are not audited (the audit log is for consequential actions); discards and load-time drops are.

### Problems found and fixed during verification

- The page moved focus to the step heading on first load, which scrolled the restored-draft notice out of view on mobile. Focus now moves only when the step changes (found in the screenshot review).
- A pending autosave could land after a submission and recreate the draft; saves are now blocked from the moment a submission starts (covered by a UI test that waits past the autosave delay).

### Verification results

| Check | Result |
|---|---|
| `npm run check` (typecheck, lint, Vitest, build) | Pass; 13 files, 148 tests passed |
| `npm run test:e2e` (desktop + Pixel 7) | 40 tests passed |

The restored notice, the confirmation dialog and the Challenges card were reviewed in screenshots at 1440×900 and 390×844.

## 2026-12-14 — First-run onboarding

### Scope

Closes doc 06 §3 MVP item 1 and KNOWN-ISSUES #4. A learner with no setup record is routed to `/welcome` before any app page; the page they asked for is kept and offered afterwards.

### Work completed

1. **Domain**: `FocusArea` and focus options (`src/domain/learning/focus.ts`), each naming a first lesson. `computeRecommendations` puts the focus lesson first until it is completed and no longer repeats a lesson in the list.
2. **Service**: `completeOnboarding` and `skipOnboarding` on `SimulationApi`, backed by pure operations with validation, one atomic state change and audit events. A plain reset keeps the learner's choices and goal target; "delete everything" clears them. `selectPlannedEssentials` supplies the 3- and 6-month emergency-fund suggestions from the profile's own budget.
3. **UI**: a five-step setup page outside the app shell (welcome, about you, focus, starting point, learning mode) plus a summary screen with the recommended first lesson. It reuses the existing form, steps, statement and stamp components; focus moves to each step's heading; errors from the API return the learner to the step that caused them. Settings shows the focus and a "Run setup again" link.
4. **Tests**: 4 service tests, 9 UI tests (4 flows plus axe on each of the 5 steps), 2 e2e tests on desktop and mobile (plus `/welcome` in the axe and overflow sweeps); existing tests skip setup through the API or the "Skip setup" button.

### Problems found and fixed during verification

- The summary heading switched to the re-run wording as soon as setup finished, because "is this a re-run" was read live from the profile. It is now captured once when the page opens (caught by the UI test).
- Suggested emergency-fund targets showed cents; they are now rounded to whole dollars.
- The "Your simulated profile" step label was truncated at desktop width; the step is now "Starting point".

### Verification results

| Check | Result |
|---|---|
| `npm run check` (typecheck, lint, Vitest, build) | Pass; 11 files, 111 tests passed |
| `npm run test:e2e` (desktop + Pixel 7) | 38 tests passed |

Every setup step and the summary were reviewed in screenshots at 1440×900 and 390×844.

## 2026-12-14 — Phase 1 foundation and Personal Finance MVP

### Scope

Built from an empty repository using the seven supplied product documents (copied unchanged into `docs/finance-sandbox/`). Delivered Phase 1 (foundation) and the MVP portion of Phase 2 (Personal Finance). Phases 3+ were intentionally not started; they appear in the app as planned with their phase.

### Work completed

1. **Domain layer** (`src/domain`): integer-cent money and basis-point rates with round-half-even; simulation dates; double-entry ledger with validation, atomic immutable posting, idempotency with request fingerprints, pending/posted/voided lifecycle, compensating reversals, balance projection and reconciliation; transaction processor for 15 command types plus reversal; share positions with average cost; financial snapshot, net worth, cash flow and goals; budgets with ledger-derived actuals; take-home pay and amortization; curriculum (6 divisions, 5 authored lessons, 8 explanations); first-paycheck exercise definition, month simulation and evaluation; progress, achievements and recommendations; fictional seed profile built entirely through the processor.
2. **Service layer**: `SimulationApi` as the backend boundary (async `ApiResult`), pure state operations (clock advance, budgets, categories), storage repositories with load-time verification and repair, memoised selectors.
3. **Design system and shell**: "security paper" visual concept with light and dark themes, self-hosted fonts, tokens, 20+ components, three SVG chart types with table views, responsive shell with desktop rail and mobile drawer, simulation notice, skip link, focus management.
4. **Pages**: Dashboard, Learn (division, lesson), Simulations hub, Banking, Budget, Challenges, First Paycheck exercise (6 steps + results + attempt comparison), My Progress, Settings & account, Not found. Feature pages are lazy-loaded.
5. **Tests**: unit, integration, UI integration with axe (jsdom), Playwright end-to-end on desktop and mobile with axe WCAG 2.2 AA scans in light and dark themes.
6. **Documentation**: seven technical documents, four development documents, README.

### Decisions

- In-browser `SimulationApi` + localStorage instead of a backend for the MVP; the API contract is HTTP-ready. Authentication deferred (recorded in KNOWN-ISSUES #1 and the roadmap).
- No chart, state or UI libraries; charts are small accessible SVG components.
- Balances are always derived from entries; nothing stores a balance on an account.
- Loan payments and trades are not reversible by mirror posting (they change side state).
- The `useAppState` hook subscribes to the whole immutable state and derives during render, so selectors may return fresh arrays without render loops.

### Problems found and fixed during verification

- Render loop (React error #185) when a selector returned a new array from `useSyncExternalStore`'s snapshot — fixed by snapshotting the state object and deriving in render (found by the first screenshot pass).
- Charts scaled text with a fixed `viewBox`, producing oversized labels on wide single-category charts — charts now draw at measured container width.
- Simulation notice strip sat outside any landmark (axe `region`) — now a labelled region.
- Exercise step labels overlapped on mobile — collapsed to "Step n of 6" with 24px targets.
- Some domain messages printed bare numbers (e.g. "102.77") — now formatted as currency.
- Saved data from an unsupported version was silently replaced — the learner now sees a notice (with a test).
- `@axe-core/playwright` pulled a newer `playwright-core` than the pinned test runner, breaking types — pinned via npm `overrides`.
- Seed checking balance originally overdrew during November activity — opening balance raised to $2,640.

### Verification results (this commit)

| Check | Result |
|---|---|
| `npm run typecheck` | Pass, 0 errors |
| `npm run lint` | Pass, 0 errors, 0 warnings |
| `npm test` (Vitest) | 10 files, 98 tests passed |
| `npm run build` | Pass; main chunk ≈ 475 kB (150 kB gzip), feature pages split |
| `npm run test:e2e` (Playwright, desktop + Pixel 7) | 32 tests passed |

Screenshots of every page at 1440×900 and 390×844 were reviewed manually during development.

### Next

See IMPLEMENTATION-ROADMAP "Recommended next tasks".
