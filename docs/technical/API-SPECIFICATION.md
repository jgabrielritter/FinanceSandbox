# API Specification

Status: implemented as an in-process service, `SimulationApi` (`src/services/simulationApi.ts`), which the app uses today. The same service runs on the API server (`server/`), which exposes these methods over HTTP as commands (§8). The contract has async methods, serialisable inputs and outputs, explicit idempotency keys and typed errors.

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

## 8. HTTP API (server, version 1)

The server (`server/`) exposes the methods above over HTTPS. It runs the same `SimulationApi` code, so validation and results match the device exactly (BACKEND-DECISION.md §3). The app calls it when built with `VITE_API_URL`: sign-in and account routes through `HttpAccountApi` (`src/services/account/accountApi.ts`), and sync through the synced client (below).

**Conventions**
- JSON in and out (`Content-Type: application/json`).
- Every route except sign-in and the health checks needs `Authorization: Bearer <token>`.
- Replies carry `Cache-Control: no-store`. They are gzipped when the client sends `Accept-Encoding: gzip`.
- Errors look like `{"error": {"code", "message", "details"?}}`.

| Status | Code | When |
|---|---|---|
| 400 | `BAD_REQUEST` | Malformed JSON, a wrong field, an unknown field, a NUL character. `details.field` names the field. |
| 401 | `UNAUTHORIZED` | Missing, expired or revoked session; wrong or expired sign-in code |
| 403 | `FORBIDDEN_ORIGIN` | A browser origin not listed in `ALLOWED_ORIGINS` |
| 404 / 405 | `NOT_FOUND` / `METHOD_NOT_ALLOWED` | Unknown path, or the wrong method for it |
| 409 | `CONFLICT` | An import over existing progress (`details.version` gives the current version) |
| 413 | `PAYLOAD_TOO_LARGE` | Body over the route's limit (16 KiB; sync 2 MiB; import 8 MiB), or the document would pass 4 million characters |
| 415 | `UNSUPPORTED_MEDIA_TYPE` | The body is not `application/json` |
| 422 | `UNPROCESSABLE` | The upload is not a usable simulation. `details.reason` is `unreadable`, `newer-version`, `upgrade-failed` or `integrity`. |
| 429 | `RATE_LIMITED` | Sign-in limits (BACKEND-DECISION.md §7). `Retry-After` gives the seconds to wait. |
| 500 | `INTERNAL` | Anything else. Nothing was written. |
| 503 | `EMAIL_UNAVAILABLE` | The sign-in email could not be sent. No code was kept; ask again after `Retry-After` (60 s). |
| 503 | `UNAVAILABLE` | Readiness check only: the server is stopping or the database is not answering. |

**Routes**

| Route | Body | Reply |
|---|---|---|
| `GET /v1/health` | none | Readiness: `{ok: true}` when the database answers and the server is not stopping; otherwise 503 `UNAVAILABLE` |
| `GET /v1/health/live` | none | Liveness: `{ok: true}` whenever the process answers; does not touch the database |
| `POST /v1/auth/email/start` | `{email}` | 202 `{sent: true, expiresInMinutes: 10}`. The same answer whether or not an account exists. |
| `POST /v1/auth/email/verify` | `{email, code, device?: {name?, platform?}}`, where platform is one of `ios`, `ipados`, `macos`, `windows` or `web-dev` | `{token, userId, newAccount, expiresAt}` |
| `POST /v1/auth/sign-out` | none | 204. Ends this device's session only. |
| `GET /v1/me` | none | `{userId, email, createdAt}` |
| `DELETE /v1/account` | `{confirm: "delete my account"}` | 204. Deletes the account and all its data. |
| `GET /v1/learner` | none | `{version, schemaVersion, status, state, backup, origin}`. `state` is null unless `status.kind` is `ready`. |
| `POST /v1/learner/sync` | `{commands: [{id, name, args, clientRecordedAt?}], knownVersion?}` | `{results, version, schemaVersion, status, backup, state?}` (below) |
| `GET /v1/learner/export` | none | The same export file the app downloads, with the simulated-data notice |
| `GET /v1/learner/backup` | none | `{savedAt, reason, fromVersion, content}`, or 404 |
| `PUT /v1/learner/import` | `{document, replace?, expectedVersion?}`. `document` is an app export file or a bare saved state. | `{version, state}` |

**Sync**

`commands` holds up to 100 entries, run in order. Each has:
- `id`: a UUID the device generates once and reuses on every retry;
- `name`: one of the methods in §§2–7, with the arguments as one object (table below);
- `args`;
- optionally `clientRecordedAt`.

Each result is one of:
- `{id, ok: true, value, replayed, version}`;
- `{id, ok: false, error: {code, message, field?}, replayed, version}`.

Error codes are the domain codes in §1. Sync adds two more:
- `IDEMPOTENCY_CONFLICT`: the id was used for a different command;
- `UNKNOWN_COMMAND`: the server does not know the name. Not recorded, so it can be retried after a server upgrade.

`state` is left out when it equals the `knownVersion` the device sent.

| Command | Arguments |
|---|---|
| `deposit` | `accountId, amount, description?` |
| `withdraw` | `accountId, toAccountId, amount, description?` |
| `transfer` | `fromAccountId, toAccountId, amount, description?` |
| `recordIncome` | `accountId, amount, payer?, description?` |
| `recordExpense` | `fromAccountId, amount, categoryAccountId, payee, description?` |
| `payBill` | `fromAccountId, amount, categoryAccountId, payee, scheduledDate?` |
| `payCreditCard` | `fromAccountId, cardAccountId, amount` |
| `payLoan` | `fromAccountId, loanAccountId, amount` |
| `reverseTransaction` | `transactionId, reason` |
| `cancelScheduled` | `transactionId` |
| `advanceClock` | `target` (YYYY-MM-DD) |
| `setBudgetLine` | `month` (YYYY-MM), `categoryId, amount` |
| `setPlannedIncome` | `month, amount` |
| `startBudgetPlan` | `month` |
| `createBudgetCategory` | `name, group` (`needs` or `wants`) |
| `startLesson`, `completeLesson` | `lessonId` |
| `answerLessonCheck` | `lessonId, optionId` |
| `recordMilestone` | `id` (only `viewed-ledger-entries`; other milestones are awarded by the engine) |
| `submitFirstPaycheck`, `submitCardPaydown` | `submission, startedAt` |
| `saveExerciseDraft` | `exerciseId, draft: {submission, step, maxStep, startedAt, basedOnAttempt?}` |
| `discardExerciseDraft` | `exerciseId` |
| `updateSettings` | any of `mode, motion, theme, textSize, confirmTransactions` |
| `completeOnboarding` | `displayName, experienceLevel, focus, mode, emergencyFundTarget` |
| `skipOnboarding`, `deleteBackup` | none |
| `updateProfile` | `displayName?, experienceLevel?` |
| `resetSimulation` | `everything?` |

Amounts are integer cents of simulated money. The money commands use the command `id` as their idempotency key.

The command table is one file (`src/services/sync/commands.ts`) that both sides use: the client uses it to replay a queued change, and the server uses it to run one. The server's argument checks (`server/src/commands.ts`) are typed against it, so a command cannot be added to one side only.

**Client behaviour** (`SyncedSimulation`)

| Situation | What the client does |
|---|---|
| A change | Runs it on the local preview and shows the result at once. If the engine refuses it, or it changes nothing, it is not queued. Otherwise it goes into the outbox, which is saved on the device, and a sync starts. |
| Command ids | A money command's id is the form's idempotency key, so a double submit is one change on the device and on the server. Keys that are not UUIDs, and changes without a key, get a new UUID. |
| Sending | Up to 100 commands per request, oldest first, with `knownVersion`. Changes made during a sync wait for the next request. |
| The reply | Replaces the preview and the saved copy, drops the commands it answers, and replays the rest on top. |
| A refused command | Removed from the queue and listed under `rejected` in the sync state (the latest 20), with the server's code and message. The preview corrects itself. Example: two devices reversing the same transaction, `ALREADY_REVERSED`. |
| `UNKNOWN_COMMAND` | Stays queued, with the message "Some changes need a newer server and are waiting on this device." It is sent again on the next sync. |
| No connection, timeout, 429 or 5xx | Connection `offline`. Retries after `Retry-After` if the server sent one, otherwise after 1, 2, 5, 15, 30 and then every 60 seconds. A new change, or "Try again", sends at once. A 2xx reply that is not a sync reply (a captive portal's page, for example) counts as no connection. |
| 401 | Connection `signed-out`. The queue is kept until the learner signs in again. |
| Any other 4xx | Connection `error`, with the server's message. The queue is kept. |
| First start on a device, offline | Nothing to show yet, so the app shows "Connect to load your simulation" with "Try again", not the option to start over. |
| Backup download | Fetched from the server (`GET /v1/learner/backup`). Settings says so if it cannot be reached. |

The sync state (`getSyncState()`) is `{connection, queued, lastSyncedAt, retryAt?, message?, rejected}`, where `connection` is `local` (guest), `synced`, `syncing`, `offline`, `signed-out` or `error`. Screens read it with `useSyncState()`. For a guest it is always `local`.
