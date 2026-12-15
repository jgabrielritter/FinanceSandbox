# API Specification

Status: implemented as an in-process service, `SimulationApi` (`src/services/simulationApi.ts`). There is no HTTP server yet. The contract is shaped so it can move behind HTTP unchanged: async methods, serialisable inputs and outputs, explicit idempotency keys, typed errors.

## 1. Conventions

- Every mutating method returns `Promise<ApiResult<T>>`:
  `{ ok: true, value: T } | { ok: false, error: { code: DomainErrorCode, message: string, field?: string } }`.
- `message` is written for the learner and is shown as-is; `field` lets forms attach the error to an input.
- Money is integer cents. Dates are `YYYY-MM-DD` simulation dates.
- Financial commands take an `idempotencyKey`. Repeating a call with the same key and same input returns the original transaction (`duplicate: true`); the same key with different input returns `IDEMPOTENCY_CONFLICT`.
- A successful call replaces the state atomically, persists it, then notifies subscribers. A failed call changes nothing.

Error codes: `VALIDATION`, `INVALID_AMOUNT`, `INVALID_DATE`, `ACCOUNT_NOT_FOUND`, `ACCOUNT_CLOSED`, `ACCOUNT_KIND_NOT_ALLOWED`, `INSUFFICIENT_FUNDS`, `CREDIT_LIMIT_EXCEEDED`, `OVERPAYMENT`, `UNBALANCED_TRANSACTION`, `SCOPE_VIOLATION`, `IDEMPOTENCY_CONFLICT`, `TRANSACTION_NOT_FOUND`, `NOT_REVERSIBLE`, `NOT_FOUND`, `UNAVAILABLE` (code or content loaded on first use could not be downloaded; nothing changed), and others listed in `src/domain/core/result.ts`.

## 2. Reading state

| Member | Returns |
|---|---|
| `ready` | Promise resolved once stored state is loaded, upgraded if needed (or the seed is created). See DATA-MODEL §7 for every load outcome. |
| `getState()` | Current immutable `AppState`. |
| `getStatus()` | `{ kind: 'loading' }`, `{ kind: 'ready', restored, repaired, discardedUnreadable?, upgraded?: { from, to, notes } }` or `{ kind: 'error', reason, message, blocking }`. `reason` is `integrity`, `newer-version`, `upgrade-failed` or `storage`. While the status is an error every change is refused with `INVALID_STATE` except `resetSimulation`; when `blocking` is true the saved data was not loaded at all and the UI shows only the choice screen. |
| `getBackupInfo()` | `{ savedAt, reason, fromVersion, size }` for the kept copy of earlier saved data, or `null`. `reason` is `upgraded`, `unreadable`, `newer-version` or `upgrade-failed`. |
| `getPersistError()` | Last storage write error, if any (e.g. storage full). |
| `subscribe(listener)` | Unsubscribe function. |
| `reconcile()` | `ReconciliationReport` for the current ledger. |
| `exportData()` | JSON string: notice, export time, reconciliation report and full state. |

Derived values are read through memoised selectors in `src/services/selectors.ts` (`selectSnapshot`, `selectCashFlow`, `selectBudgetView`, `selectSkills`, …), never recomputed in components.

## 3. Banking (profile accounts)

| Method | Input | Result |
|---|---|---|
| `deposit` | `{ accountId, amount, description? }`, key | `TransactionResult` |
| `withdraw` | `{ accountId, toAccountId, amount, description? }`, key | |
| `transfer` | `{ fromAccountId, toAccountId, amount, description? }`, key | |
| `recordIncome` | `{ accountId, amount, payer?, description? }`, key | |
| `recordExpense` | `{ fromAccountId, amount, categoryAccountId, payee, description? }`, key | |
| `payBill` | `{ fromAccountId, amount, categoryAccountId, payee, scheduledDate? }`, key | pending if the date is after today |
| `payCreditCard` | `{ fromAccountId, cardAccountId, amount }`, key | |
| `payLoan` | `{ fromAccountId, loanAccountId, amount }`, key | principal/interest split in `transaction.details` |
| `reverseTransaction` | `{ transactionId, reason }`, key | the new reversal transaction |
| `cancelScheduled` | `transactionId` | the voided transaction |

`TransactionResult` = `{ transaction: LedgerTransaction, duplicate: boolean }`. The first successful banking transaction records the `first-banking-transaction` milestone.

## 4. Clock

`advanceClock(target)` → `ClockAdvanceSummary { from, to, posted[], settled[], returned[] }`. Forward only, at most 92 days. Card interest and late fees posted on the way appear in `posted`.

Card statements are read through `selectCardSummary(state, cardId)` (`services/selectors.ts`): terms, balance, available credit, utilization, latest statement, history (newest first), what remains of the minimum and statement balance, new charges this cycle, the current cycle's dates and a payoff projection. The payment dialog's quick amounts come from it.

## 5. Budget

| Method | Notes |
|---|---|
| `setBudgetLine(month, categoryId, amount)` | Creates the month's plan if needed (copying the latest earlier plan). Records `budget-planned` for the current month. |
| `setPlannedIncome(month, amount)` | |
| `startBudgetPlan(month)` | Copies the most recent earlier plan into an empty month. No-op if a plan exists. |
| `createBudgetCategory({ name, group })` | `group` is `needs` or `wants`; creates a `cat:custom-*` expense account. Names must be unique, 2–40 characters. |

## 6. Learning

| Method | Notes |
|---|---|
| `startLesson(lessonId)` | Idempotent. |
| `answerLessonCheck(lessonId, optionId)` | `{ correct, feedback }`; first answer is kept as evidence. Loads the module's lesson content if needed (`UNAVAILABLE` if it cannot be downloaded). |
| `completeLesson(lessonId)` | Idempotent. |
| `recordMilestone(id)` | One-time; keeps the first timestamp. |
| `submitFirstPaycheck(submission, startedAt)` | Validates the plan (`VALIDATION` or `INVALID_AMOUNT` with the offending `field`; state unchanged), simulates the month in new challenge accounts, evaluates it, stores an `ExerciseAttempt` and deletes the exercise's draft, all in one change. Loads the simulation and scoring on first use: `UNAVAILABLE` if they cannot be downloaded, state unchanged. |
| `submitCardPaydown(submission, startedAt)` | Same contract as `submitFirstPaycheck` for "Pay Down a Credit Card": validates (`validateCardPaydownSubmission`), runs three statement cycles in new challenge accounts, evaluates, stores a `CardPaydownAttempt` and deletes the draft in one change. The simulation code is loaded on first use. Loads the simulation and scoring on first use: `UNAVAILABLE` if they cannot be downloaded, state unchanged. |
| `saveExerciseDraft(exerciseId, { submission, step, maxStep, startedAt, basedOnAttempt? })` | Stores unsubmitted work as an `ExerciseDraft` with the server's `savedAt`. The plan is validated like a submission; `step ≤ maxStep ≤ 20`; `startedAt` must be a timestamp. `NOT_FOUND` for an exercise without drafts. Saving identical content is a no-op (no write). Not audited and never posts to the ledger. |
| `discardExerciseDraft(exerciseId)` | Deletes the draft and records `exercise.draft-discarded`. No-op if there is none. |

## 7. Settings and data

| Method | Notes |
|---|---|
| `updateSettings(patch)` | |
| `updateProfile({ displayName?, experienceLevel? })` | Display name 1–40 characters. |
| `completeOnboarding({ displayName, experienceLevel, focus, mode, emergencyFundTarget })` | First-run setup (also used to re-run it). A blank name keeps the current one; over 40 characters is `VALIDATION` on `displayName`. `focus` and `mode` must be known values (`VALIDATION` on that field). `emergencyFundTarget` is cents, $500–$100,000 (`INVALID_AMOUNT` on `emergencyFundTarget`). Sets the profile, `settings.mode` and the emergency-fund goal target in one change, and records `onboarding.completed`. Never posts a transaction. |
| `skipOnboarding()` | Marks setup as skipped (`onboarding.skipped` audit event) so the learner is not redirected again. No-op if setup was already completed or skipped. |
| `resetSimulation({ everything? })` | Restores the fictional seed (lesson progress, attempts and drafts are cleared). Without `everything`, the display name, experience level, focus, setup record, settings and the emergency-fund target are kept, and so is the backup slot; with it, stored data and the backup are cleared first and the learner sees first-run setup again. |
| `exportBackup()` | The backup as stored (`{ savedAt, reason, fromVersion, content }`, `content` being the saved text exactly as read), or `null`. |
| `deleteBackup()` | Removes the backup. |

## 8. Planned HTTP mapping

When a backend is added, each method maps to one endpoint (e.g. `POST /v1/transfers` with an `Idempotency-Key` header), authenticated per user, with the domain layer running server-side. The UI already treats every call as asynchronous and fallible. The proposed design (BACKEND-DECISION.md §3) runs this same service code on the server and returns the new state with each result.
