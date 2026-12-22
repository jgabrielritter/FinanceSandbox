# Swift local-first migration: Phase 0 inventory

Date: 2026-12-22. Branch `claude/project-thread-49179o` (PR 9), on top of `main` at `239f8bf`
(after PR 8). This inventory comes before any destructive change, as the local-first brief requires.
It extends [swift-codebase-migration-inventory.md](swift-codebase-migration-inventory.md), which
lists every TypeScript module and its Swift port status. This page adds what the local-first
direction changes: accounts, server, persistence and save slots.

## 1. Direction change

The first Swift brief kept accounts, email sign-in and server sync. The local-first brief (same
day) replaces them on Apple platforms: no account, no login, every save on the device, several
player profiles, checkpoints, encrypted backups, and full offline use. The React/Tauri app and the
Node/Postgres server stay in the repository and are not changed. Windows keeps the React/Tauri app.

## 2. Existing architecture (React/Tauri)

| Layer | Where | Notes |
|---|---|---|
| Financial engine | `src/domain/*` (TS, pure) | Runs on the device and on the server (`server/src/commands.ts`) |
| Application services | `src/services/*` | `operations.ts` (clock, commands), `investing.ts`, `appState.ts`, migrations |
| Guest persistence | `src/data/*`, `src-tauri/src/store.rs` | One JSON document per device (+ backup); localStorage in a browser |
| Account persistence | `src/services/sync/*`, `src/data/*SyncStore*` | Outbox of commands, server reply is the record, cached per user |
| Accounts | `src/services/account/*`, `src/app/AccountProvider.tsx`, `features/account/SignInPage.tsx`, `features/settings/AccountSection.tsx`, `src-tauri/src/session.rs` | Email-code sign-in, Keychain session, guest import, deletion |
| UI | `src/features/*`, `src/ui/*`, `src/app/*` | React Router; tab bar on phones (PR 8) |
| Server | `server/src/*` | Auth, sessions, learner document, sync, export/backup/import |

## 3. Feature inventory and native status

Status words: **Ported** (logic in Swift, verified against TS vectors), **Ported, unverified**,
**UI written** (never compiled), **Not started**.

| Feature (brief §3) | Engine | UI | Notes |
|---|---|---|---|
| Ledger: double entry, cents, balanced, atomic, idempotent, pending/posted, reversal, reconcile | Ported | n/a | Property test (2,000 random commands) ported |
| Banking: deposit, transfer, purchase, bill, scheduled bill, card and loan payment, reversal | Ported | UI written | |
| Credit cards: statements, minimum, average daily balance interest, grace, late fee | Ported | UI written (statements) | |
| Simulation clock: payroll, scheduled bills, savings interest, card interest and fees | Ported | UI written | |
| Investing: market data, orders, dividends, rebalancing, portfolio, value history | Ported | Not started | Kept in scope (completed functionality) |
| Budgeting: planned vs actual, custom categories | Ported (view, plan lines) | UI written | Custom category create/edit not in Swift yet |
| Dashboard: net worth, cash, income/expense, cash flow, goals | Ported | UI written | Learning paths and recommendations need the learning engine |
| Learning: modules, lessons, knowledge checks, explanations, calculators | Calculators ported; rest Not started | Not started | 5 lesson files, about 460 lines of content |
| Exercises: First Paycheck, Card Paydown, Portfolio; scoring, feedback, retry, comparison, drafts | Not started | Not started | Saved data kept untouched in documents |
| First-run setup, My Progress | Not started | Not started | |
| Settings: theme, motion, text size | Saved fields exist (`settings`) | Partly | |
| Export, reset, upgrades, backups | Ported (export/import, migrations, backup copy) | UI written | Replaced by profile backups below |

## 4. Data model inventory

The saved document (`AppState`, schema v3) has: `schemaVersion`, `seedVersion`, `clock`, `ledger`
(accounts, transactions, idempotency, projection, nextSequence), `budget`, `goals`, `recurring`,
`learning` (lessons, attempts, milestones, drafts), `investing` (orders, watchlist, targets),
`profile` (displayName, experienceLevel, createdAt), `settings` (mode, motion, theme, textSize,
confirmTransactions), `audit`. Every part of it belongs to one player, so **one document is one
player profile**. Upgrades v1→v2→v3 are ported and verified.

Server-only data: users, identities, sessions, devices, the learner document per user and the
command log. None of it is needed by a local-only client.

## 5. Account and authentication dependency map (Apple client)

| Dependency | React/Tauri | Swift (PR 9 before this phase) | Local-first action |
|---|---|---|---|
| Email-code sign-in UI | `SignInPage.tsx` | none | Not built |
| Session token in Keychain | `session.rs`, `services/account/sessionStore.ts` | `FinanceNetworking/SessionStore.swift` | Remove from Apple app |
| API client | `services/http.ts`, `accountApi.ts`, `sync/transport.ts` | `FinanceNetworking/APIClient.swift` | Remove from Apple app |
| Server-authoritative sync | `services/sync/*` | `FinanceNetworking/SyncEngine.swift` | Remove from Apple app |
| Guest → account import | `createAccount.ts`, `account.ts` | none | Not needed |
| Account deletion | `AccountSection.tsx` → `DELETE /v1/account` | API call only | Replaced by local profile deletion |
| Server address at build time | `VITE_API_URL`, `tooling/tauri.mjs` | `FS_API_BASE_URL` xcconfig | Remove from Apple app |
| Network entitlement | Tauri CSP | `com.apple.security.network.client` | Remove from Apple app |

## 6. Backend dependency map

| Server function | Needed by local-first Apple app? | Keep for |
|---|---|---|
| `/v1/auth/*`, `/v1/me`, `DELETE /v1/account` | No | React app accounts, until the owner decides |
| `/v1/learner`, `/v1/learner/sync` | No | React app sync |
| `/v1/learner/export`, `/v1/learner/backup` | Only for a one-time legacy export by a signed-in React user | Legacy migration path (§8) |
| `/v1/learner/import` | No | React app |
| `server/src/commands.ts` (TS engine on the server) | No | React app |

Nothing on the server is deleted or changed. Retirement is an owner decision
(`legacy-account-architecture-retirement.md`).

## 7. Financial engine inventory

All financial rules live in `apple/Sources/FinanceDomain`, ported from `src/domain` and checked
against 9 vector files generated by the TS code (`src/domain/testing/swiftVectors.test.ts`). There is
one engine per codebase and no second calculation path in Swift: persistence stores what the engine
produces and never recalculates balances.

## 8. Migration risks

| Risk | Mitigation |
|---|---|
| Ledger split across SQL rows drifts from the engine's state | Rows are written from the engine's output in one SQL transaction; on open, rows are rebuilt into the engine state and reconciled; a mismatch is reported as "recovery required" |
| Interrupted write | SQLite WAL with full transactions; checkpoints and backups are separate files written atomically |
| Cross-profile leakage | One database file per profile; profile id stored in each file and checked on open; tests |
| Signed-in React users lose server data | User-controlled export from the React app (existing `/v1/learner/export` / Settings → Export) imported as a new profile; no account needed in the native app |
| Mac guests (unsandboxed Tauri store unreadable from the sandbox) | Import via the open panel from an exported file |
| UI never compiled | First Mac build is the next milestone; stated in every report |
| Backup encryption done wrong | Standard primitives only: AES-GCM (CryptoKit / swift-crypto) and PBKDF2-HMAC-SHA256 per RFC 8018, with test vectors |

## 9. Recommended implementation order

1. Local storage: SQLite per profile, ledger tables with constraints, document parts, save metadata, integrity check, recovery.
2. Profiles library: create (New Game from the existing seed), rename, list, delete, last played.
3. Checkpoints: SQLite online backup into a checkpoint file, restore with a safety checkpoint.
4. Backups: package format, AES-GCM with a password, validation, import as new or replace.
5. Remove FinanceNetworking from the Apple app; drop the network entitlement.
6. App: start screen, New Game, Continue, Load Game, save status, checkpoint and backup screens.
7. Learning engine and exercises (vectors from TS), then their UI.
8. Native refinement, first Mac build, simulator and device tests.
