# Data Model

Status: implemented as TypeScript types; persisted as one JSON document per browser. Maps to the suggested entities in `docs/finance-sandbox/04-Simulation-Engine-and-Data.md` §9.

## 1. AppState (`src/services/appState.ts`)

The whole simulation is one immutable value. Every successful API call produces a new `AppState`, which is persisted under the localStorage key `finance-sandbox:state:v1`. The `v1` in the key is only part of its name; the data's version is `schemaVersion` (§7).

| Field | Type | Notes |
|---|---|---|
| `schemaVersion` | number | Currently `2`. Older data is upgraded on load; newer data is never opened or overwritten (§7). |
| `seedVersion` | number | Version of the fictional seed the state was created from. |
| `clock.today` | `SimDate` (`YYYY-MM-DD`) | Simulation date. |
| `ledger` | `LedgerState` | Accounts, transactions, idempotency records, balance projection, next sequence. |
| `budget` | `BudgetState` | Categories and monthly plans. |
| `goals` | `SavingsGoal[]` | Seed: "Emergency fund", $10,000, on high-yield savings. |
| `recurring` | `RecurringIncomeRule[]` | Seed: biweekly payroll. |
| `learning` | `LearningState` | Lesson progress, exercise attempts, milestones, unsubmitted exercise drafts. |
| `profile` | `Profile` | Display name, experience level, created-at, `focus?` (a `FocusArea`), `onboarding?` (`{ status: 'completed' \| 'skipped', at }`). No `onboarding` record means first-run setup has not run, so the app routes to `/welcome`. |
| `settings` | `Settings` | Learning mode, theme, motion, text size, transaction confirmation. |
| `audit` | `AuditEvent[]` | Append-only log of significant actions (postings, resets, clock moves, submissions). |

## 2. Ledger (`src/domain/ledger/types.ts`)

```
LedgerState
  accounts:     Record<AccountId, Account>
  transactions: LedgerTransaction[]          (ordered by sequence)
  idempotency:  Record<key, { transactionId, fingerprint }>
  projection:   { postedNet: Record<AccountId, number> }   (debit − credit of posted entries)
  nextSequence: number

Account            id, name, class, kind, scope, challengeId?, status, currency 'USD',
                   openedOn, institution?, mask?, terms?, parentAccountId?, category?
LedgerTransaction  id, sequence, type, status, description, effectiveDate, recordedAt,
                   postedAt?, postedOn?, voidedReason?, idempotencyKey, entries[], source,
                   details?, reversalOf?
LedgerEntry        accountId, direction 'debit'|'credit', amount (cents, > 0)
CreditCardTerms    type 'credit_card', aprBps, creditLimit, minimumPayment (floor),
                   minimumPaymentBps? (default 100 = 1%), lateFee? (default $30),
                   dueDays? (default 25)
TransactionDetails payee, categoryAccountId, debtAccountId, principal, interest, interestDays,
                   instrumentId, quantityUnits, priceCents, fee, costBasisRemoved,
                   realizedGain, reason
```

The three optional card terms were added with statements; cards saved before then use the defaults, so no schema change was needed. Statements themselves are derived, never stored (SIMULATION-ENGINE §6).

Balances are never stored on accounts; they are computed from entries (`computeBalances`) and cached per immutable ledger value. See `LEDGER-SPECIFICATION.md`.

## 3. Read models (`src/domain/identity/summary.ts`)

Derived, never persisted:

- `FinancialSnapshot`: per-account views (posted, pending, available, holdings value), cash, checking, savings, investments (valued at the latest synthetic price, with `valuationAsOf`), cost basis, unrealised gain, total assets, liabilities, **net worth** = assets − liabilities, pending outflows.
- `MonthlyCashFlow`: income and expenses for a month by category, excluding opening balances, transfers between own accounts and loan principal.
- `SavingsGoalProgress`: saved (posted balance of the goal account), remaining, progress in basis points.

## 4. Budget (`src/domain/budget/budget.ts`)

```
BudgetCategory  id, name, group 'needs'|'wants'|'savings'|'debt', target, builtIn
  target: { type: 'spending', accountId }  → actual = expense postings to that account
          { type: 'savings',  accountId }  → actual = net transfers into that account
          { type: 'debt',     accountId }  → actual = payments toward that debt (incl. interest)
BudgetPlan      month 'YYYY-MM', plannedIncome, lines[{ categoryId, planned }], updatedAt
```

Line status: `not_started` (nothing planned or spent), `unplanned` (spent without a plan), `on_track`, `near_limit` (≥ 90% used), `over`. Status is always shown as text and icon, not colour alone.

## 5. Learning (`src/domain/learning/`)

```
Division → LearningModule → Lesson (blocks, knowledge check, practice link)
LessonProgress   status 'in_progress'|'completed', startedAt, completedAt?, checkAnswer?, checkCorrect?
ExerciseAttempt  FirstPaycheckAttempt | CardPaydownAttempt, told apart by exerciseId
                 (guards isFirstPaycheckAttempt / isCardPaydownAttempt); each has
                 id, exerciseId, exerciseVersion, number (per exercise), challengeId,
                 startedAt, submittedAt, and its own submission, evaluation and outcome
ExerciseDraft    exerciseId, exerciseVersion, submission (either exercise's plan), step, maxStep, startedAt, savedAt,
                 basedOnAttempt?
LearningState    lessons, attempts, milestones (one-time events with timestamps),
                 drafts (by exercise id; at most one per exercise)
```

The first answer to a knowledge check is kept as evidence; later answers are practice.

Attempts stored before the card exercise existed are first-paycheck attempts and load unchanged.

`drafts` was optional in version 1 data; the version 2 upgrade adds an empty list where it is missing. A draft is replaced as the learner works and deleted when the attempt is submitted, discarded or the simulation is reset; it is never evidence for skills or achievements.

`FocusArea` (`src/domain/learning/focus.ts`) is one of `paycheck`, `budget`, `emergency-fund`, `debt`, `investing`. Each focus option names its first lesson; `computeRecommendations` puts that lesson first until it is completed. Focus is a learning preference only and never changes balances.

## 6. Identifiers

- Transactions: `txn_` + 6-digit sequence.
- Profile accounts: `pf:*`; system accounts: `sys:*`; custom categories: `cat:custom-*`; challenge accounts: `ch-<attempt>-<exercise>:*`.
- Attempts: `attempt-<exercise>-<n>`.

## 7. Saved data versions and upgrades (`src/services/migrations/`)

Every saved document carries `schemaVersion`. When the shape or meaning of saved data changes, `SCHEMA_VERSION` goes up by one and a step is added to `MIGRATIONS` that turns version *n* data into version *n + 1*. On load, `migrate()` applies the steps in order, so data from any earlier release reaches the current version one step at a time. A test checks that the chain covers 1 → `SCHEMA_VERSION` with exactly one step per version.

Rules for steps: they are pure; they never edit or remove a transaction and add postings only through the transaction processor with idempotency keys; they fail rather than guess; and a released step is never changed (fix forward with a new one).

| Version | Released | Change |
|---|---|---|
| 1 | Phase 2 MVP | First saved shape. |
| 2 | Dec 2026 | `learning.drafts` required (empty list added where missing). Card interest and late fees the clock had skipped before the credit module existed are posted, by replaying the days they were due through the same helper the clock uses (`postDueCardCharges`). Each addition is listed in the upgrade notice and the audit log. |

What happens on load (`SimulationApi.restore`):

| Saved data | Result | Saved data overwritten? | Backup |
|---|---|---|---|
| None | Fresh seed | — | — |
| Current version, valid | Restored | Only if a stale draft was dropped | — |
| Older version | Upgraded, "Saved data upgraded" notice listing what was added, audit `storage.upgraded` | Yes, after the backup is written | `upgraded` |
| Newer version | Blocking screen: download, reload or start fresh; changes are refused | No | `newer-version` |
| Upgrade step failed | Blocking screen as above | No | `upgrade-failed` |
| Not JSON, not a Finance Sandbox save, or a current-version save missing a part | Fresh seed, "Started a fresh simulation" notice, audit `storage.unreadable` | Yes, after the backup is written | `unreadable` |
| Valid shape but the ledger fails integrity checks | Error notice (export or reset); changes are refused | No | Only if it was also upgraded |

**Backup slot.** One copy, under the localStorage key `finance-sandbox:state:backup`: `{ savedAt, reason, fromVersion, content }`, where `content` is the saved text exactly as it was read (so even data that is not valid JSON is kept). A newer backup replaces an older one. Settings → Your data shows it with Download and Delete; a plain reset keeps it; "Delete all local data" removes it. If the browser refuses to store the backup (quota), loading continues and the audit event says no backup was saved.

**Version 3** (2026-12-21) adds `investing: { orders, watchlist }` for the investing simulator ([INVESTING.md](INVESTING.md) §4). The 2 → 3 step adds an empty order list and the default watchlist and changes nothing in the ledger.

## 8. Server storage (`server/migrations/`)

Postgres 16. Migrations are plain SQL files applied in name order by `server/src/migrate.ts`:
- each file runs in one transaction, under an advisory lock;
- each applied file is recorded with a checksum in `schema_migrations`;
- a file edited after it was applied is refused, so add a new file instead.

| Table | Holds | Key points |
|---|---|---|
| `users` | One row per account | Deleting it cascades to every table below except `sign_in_codes`. Account deletion removes those codes explicitly. |
| `identities` | How the person signs in: `(provider, subject)`, today only `email` with the lower-cased address | New sign-in providers are new rows, with no change to `users` |
| `sign_in_codes` | HMAC of each emailed code, its expiry, wrong guesses and use | Pruned a day after expiry |
| `sessions` | SHA-256 of each device token, device name and platform, last use, expiry, revocation | Pruned once expired, or a day after revocation |
| `learner_documents` | The learner's `AppState` (`jsonb`), `schema_version`, `version`, `origin` (`server` or `imported`), and the attempt ids that came with an import | One row per user, locked with `FOR UPDATE` for every read and change |
| `document_backups` | The one kept copy of earlier data, exactly as stored | Mirrors the app's backup slot (§7) |
| `commands` | Each synced command: id, name, arguments, device time, result, and the document version after it | Primary key `(user_id, command_id)`; answers retries. No retention rule yet. |

The document inside `learner_documents.state` is exactly §§1–7: the same shape, the same `schemaVersion` and the same upgrades. An upgrade runs when a document is next read, after a server release raises `SCHEMA_VERSION`, and the earlier copy goes to `document_backups`.

**The device's copy for a signed-in learner** (`src/services/sync/syncedSimulation.ts`). One JSON value per account: in the installed app the file `sync-<userId>.json` in the app's data folder, in a browser the localStorage key `finance-sandbox:sync:v1:<userId>`. It is kept apart from the guest key, so signing in never overwrites guest progress.

| Field | Holds |
|---|---|
| `format` | `1`, the layout of this value |
| `userId` | The account it belongs to. A copy for another account is ignored. |
| `version` | The server's `learner_documents.version` that `state` matches |
| `state` | The `AppState` as the server last sent it (§§1–7), before the queued changes |
| `backup` | The server's backup summary, or null |
| `outbox` | Queued commands, oldest first: `{id, name, args, clientRecordedAt}` |
| `rejected` | The latest 20 changes the server refused: `{id, name, code, message, at}` |
| `lastSyncedAt` | When a reply last arrived |

The session is `{format: 1, token, userId, email}`: in the installed app one item in the OS keychain, in a browser the localStorage key `finance-sandbox:session:v1`. The guest simulation and its backup are the files `state.json` and `state-backup.json` in the app, and `finance-sandbox:state:v1` and `finance-sandbox:state:backup` in a browser ([APP-SHELL.md](APP-SHELL.md)). Signing out or deleting the account removes the session and the account's copy, leaving the guest simulation.

The preview the learner sees is never saved. It is rebuilt from `state` plus `outbox` on start-up and after each reply, so the device has one source of truth: the server's document and the changes not yet sent.

## 9. Planned

- Reporting tables (attempt summaries, skill evidence) for instructor features, built from the documents in the same transaction as each command (BACKEND-DECISION.md §4).
- Moving each attempt's simulated detail out of the document if documents approach the 4-million-character cap.
- Instruments, orders and market-data observations for Phase 3 (only a minimal synthetic price list exists today).
