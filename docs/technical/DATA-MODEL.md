# Data Model

Status: implemented as TypeScript types; persisted as one JSON document per browser. Maps to the suggested entities in `docs/finance-sandbox/04-Simulation-Engine-and-Data.md` §9.

## 1. AppState (`src/services/appState.ts`)

The whole simulation is one immutable value. Every successful API call produces a new `AppState`, which is persisted under the localStorage key `finance-sandbox:state:v1`.

| Field | Type | Notes |
|---|---|---|
| `schemaVersion` | number | Currently `1`. A different version is not loaded (the app restarts from the seed and says so). |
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
                 drafts? (by exercise id; at most one per exercise)
```

The first answer to a knowledge check is kept as evidence; later answers are practice.

Attempts stored before the card exercise existed are first-paycheck attempts and load unchanged.

`drafts` is optional so data saved before drafts existed loads unchanged (no schema version change). A draft is replaced as the learner works and deleted when the attempt is submitted, discarded or the simulation is reset; it is never evidence for skills or achievements.

`FocusArea` (`src/domain/learning/focus.ts`) is one of `paycheck`, `budget`, `emergency-fund`, `debt`, `investing`. Each focus option names its first lesson; `computeRecommendations` puts that lesson first until it is completed. Focus is a learning preference only and never changes balances.

## 6. Identifiers

- Transactions: `txn_` + 6-digit sequence.
- Profile accounts: `pf:*`; system accounts: `sys:*`; custom categories: `cat:custom-*`; challenge accounts: `ch-<attempt>-<exercise>:*`.
- Attempts: `attempt-<exercise>-<n>`.

## 7. Planned

- Server-side storage with per-user rows for accounts, transactions and entries, and an append-only event table — the shapes above are designed to map directly onto relational tables.
- Instruments, orders and market-data observations for Phase 3 (only a minimal synthetic price list exists today).
