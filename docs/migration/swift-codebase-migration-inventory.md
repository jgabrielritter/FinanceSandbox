# Swift migration: codebase inventory

> **Superseded in part (2026-12-22):** the native Apple app is now local-only (no accounts, server or sync). See [swift-local-first-migration-inventory.md](swift-local-first-migration-inventory.md). The engine-port details below still apply.

Status as of 2026-12-22, branch `claude/project-thread-49179o`, based on `main` at `e281a07`
(after the investing simulator work in PRs 4, 6 and 7).

Status values:

- **Ported**: implemented in Swift and checked against vectors produced by the TypeScript code.
- **Ported (unverified)**: implemented in Swift; covered by Swift tests but no TS vectors yet.
- **UI written**: SwiftUI exists but has not been compiled or run (no Mac in this environment).
- **Not started**: still only in the React/Tauri app.
- **Stays**: not part of the client migration (server, Windows).

The React/Tauri app is untouched and remains the shipping app on every platform.

## Domain (`src/domain`, about 6,000 lines of the 19,000 non-test TS lines)

| TS module | What it does | Swift | Status |
|---|---|---|---|
| `core/money.ts` | integer cents, basis points, round-half-even, allocation, simple interest, formatting | `FinanceDomain/Core/Money.swift` | Ported (vectors: `money.json`) |
| `core/dates.ts` | `SimDate` (YYYY-MM-DD, timezone free), month keys, day arithmetic | `Core/SimDate.swift` | Ported (`dates.json`) |
| `core/fingerprint.ts` | FNV-1a of stable JSON, used for idempotency | `Core/JSONValue.swift` | Ported (`fingerprint.json`, byte identical) |
| `core/result.ts` | `DomainResult`, error codes | `Core/DomainError.swift` | Ported (adds Swift-only `NOT_YET_MIGRATED`) |
| `ledger/types.ts`, `accounts.ts`, `systemAccounts.ts` | accounts, classes, terms, system and spending accounts | `Ledger/LedgerTypes.swift`, `AccountRules.swift` | Ported |
| `ledger/ledger.ts` | double-entry posting, validation, idempotency, pending settle/void, reversal, projection, reconcile | `Ledger/Ledger.swift` | Ported (`ledger-scenario.json`, final ledger byte equal) |
| `ledger/processor.ts` | commands (purchase, deposit, transfer, bill, card/loan payment, schedule, cancel, reverse), funds checks | `Ledger/TransactionProcessor.swift`, `FinancialCommand+JSON.swift` | Ported (same scenario, every outcome and error code) |
| `credit/statements.ts` | card policy, statements, interest, late fees, payoff projection, utilization | `Credit/CardStatements.swift` | Ported (`ledger-scenario.json`, `calculators.json`) |
| `lending/amortization.ts` | loan schedules | `Lending/Amortization.swift` | Ported (`calculators.json`) |
| `paycheck/takeHome.ts` | take-home estimate | `Paycheck/TakeHome.swift` | Ported (`calculators.json`) |
| `holdings/positions.ts` | positions, cost basis | `Holdings/Positions.swift` | Ported (`profile-seed.json` derived views) |
| `identity/summary.ts` | net worth, monthly cash flow, goals, recent activity | `Identity/FinancialSummary.swift` | Ported (`ledger-scenario.json` derived views) |
| `budget/budget.ts` | monthly budget plans and actuals | `Budget/Budget.swift` | Ported (derived views in scenario vectors) |
| `services/operations.ts` `advanceClock` | simulation clock: recurring income, pending settlement, card cycles, max 92 days | `Simulation/SimulationClock.swift` | Ported for banking and cards. Refuses with `NOT_YET_MIGRATED` while holdings or open orders exist (see "Known gaps") |
| `scenarios/profileSeed.ts` | default learner profile and seed ledger | (vector + bundled `InitialState.json`) | Seed output is consumed, generator not ported |
| `scenarios/marketData.ts` | simulated market series | none | Not started |
| `markets/orders.ts`, `portfolio.ts`, `distributions.ts`, `rebalance.ts`, `valueHistory.ts` | investing simulator: orders, fills, dividends, rebalancing, time-weighted return | none | Not started (largest remaining domain block) |
| `learning/*` (curriculum, 5 lesson sets, 3 exercises with simulate/evaluate/rules, mastery, drafts, progress, focus) | learning modules, exercises, scoring, progress | none (data kept untouched in saved documents) | Not started |
| `testing/*` | fixtures and property generators | `Tests/*` (property test ported in `LedgerInvariantTests`) | Partly ported |

## Services and data (`src/services`, `src/data`)

| TS | Swift | Status |
|---|---|---|
| `services/appState.ts`, `migrations/` (v1→v2→v3, fixtures) | `FinancePersistence/AppDocument.swift`, `DocumentMigrations.swift` | Ported (`documents.json`: the v1 fixture upgrades to the identical document and notes) |
| `data/repository.ts`, `localStorageRepository.ts`, `tauriBridge.ts` + `src-tauri/src/store.rs` (atomic file store, backup) | `DocumentStore.swift` (`FileDocumentStore`, `LocalSimulationStore`) | Ported (unverified against a real Tauri store on disk) |
| export / backup / import (`platform/files.ts`, `features/shared/useBackupDownload.ts`, `simulationApi.ts`) | `DataTransfer.swift` | Ported; export file shape identical |
| previous-app data (no TS equivalent) | `PreviousAppData` in `DataTransfer.swift` | New: imports the Tauri store on first launch |
| `services/http.ts` | `FinanceNetworking/APIClient.swift` | Ported (same error classification) |
| `services/account/*`, `src-tauri/src/session.rs` (Keychain) | `SessionStore.swift` | Ported; Keychain item format identical (`format: 1`) |
| `services/sync/*` | `SyncEngine.swift` | Ported (unverified against the live server; tested against a fake) |
| `services/investing*.ts` | none | Not started |
| `services/selectors.ts` | `FinancialSummary.swift` + view code | Partly ported |

## UI (`src/features`, `src/ui`, `src/app`)

| Area | Swift | Status |
|---|---|---|
| App shell, navigation, clock control, saved-data notices | `App/Sources/App/*` | UI written |
| Dashboard | `Features/Dashboard` | UI written |
| Banking: accounts, statements, transaction form, detail | `Features/Banking`, `Features/Transactions` | UI written |
| Budget | `Features/Budgeting` | UI written |
| Settings: export, import, backup, integrity check | `Features/Settings` | UI written |
| Sign-in and account deletion (`features/account`, `settings/AccountSection`) | none (networking layer ready) | Not started |
| Sync status | none (engine ready) | Not started |
| Onboarding | none | Not started |
| Learn, lessons, demos | none | Not started |
| Challenges (first paycheck, card paydown, portfolio) | none | Not started |
| Progress | none | Not started |
| Investing pages | none | Not started |
| Simulations page | none | Not started |
| Design system (`ui/*`, `docs/technical/DESIGN-SYSTEM.md`) | `Shared/DesignSystem.swift`, asset colors | Colors and money/simulated marks ported; charts use Swift Charts |

## Stays as is

| Component | Why |
|---|---|
| `server/` (Node.js, PostgreSQL, email codes, sync) | Brief: keep the backend. Its API is the contract the Swift client implements. |
| `src-tauri/` and the React app | Shipping app until parity; Windows keeps it permanently. |
| `.github/workflows/` | Unchanged. A macOS job for the Swift package is proposed in the testing plan, not added. |

## Known gaps that matter

1. **The clock is blocked for the default profile.** The seed gives every new learner retirement
   holdings (SBXT, SBXB). Until markets, distributions and orders are ported, the Swift clock
   refuses to advance when holdings or open orders exist, rather than skip dividends or fills.
   Banking-only states advance normally. This is deliberate: skipping investing days would make
   the Swift ledger diverge from the server's.
2. **Map iteration order.** TS iterates cards and deposit accounts in insertion order; Swift sorts
   them by id. Same result unless two accounts post on the same day, where only the sequence
   numbers differ. The server runs the TS engine, so a reply from the server always wins.
3. **No UI compile yet.** Everything under `apple/App` and `apple/UITests` was written without a
   compiler; expect small fixes on the first Xcode build.
