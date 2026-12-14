# Testing Strategy

Status: implemented. All suites below pass on the committed code (see `docs/development/DEVELOPMENT-LOG.md` for the latest recorded run).

## 1. Commands

```bash
npm run typecheck     # tsc -b --noEmit (app, tests, e2e, config)
npm run lint          # ESLint incl. jsx-a11y and project rules
npm test              # Vitest: unit + integration + UI + axe (jsdom)
npm run test:e2e      # Playwright: builds, serves, runs desktop + mobile
npm run build         # production build; fails if the bundle budget is exceeded (TECHNICAL-ARCHITECTURE §6)
npm run check         # typecheck + lint + test + build
```

Property tests run as part of `npm test` with a new random seed each time. When one fails, fast-check shrinks the input to a minimal counterexample and prints a `seed` and `path`; replay that exact case with:

```bash
FC_SEED=<seed> FC_PATH=<path> npx vitest run <file>
```

For a longer soak, raise the number of generated cases (the per-test timeout lifts automatically):

```bash
FC_RUNS=2000 npx vitest run property
```

Playwright uses the preinstalled Chromium; `@playwright/test` is pinned to 1.63.0 and an npm override pins `playwright-core` to the same version for `@axe-core/playwright`.

## 2. Layers

| Layer | Where | What it proves |
|---|---|---|
| Money & dates | `src/domain/core/*.test.ts` | Integer-cent parsing/formatting, round-half-even, interest, allocation sums, calendar arithmetic |
| Ledger | `src/domain/ledger/ledger.test.ts` | Balanced-entry enforcement, atomic failure, natural-sign balances, pending/available, voided pending items, idempotency (duplicate vs. conflict), scope isolation, reconciliation detecting tampered projections and tampered entries, projection rebuild, running balances |
| Processor | `src/domain/ledger/processor.test.ts` | Every command's entries and rules: overdraft, credit limit, overpayment, loan interest accrual and principal split, scheduled payments (pending, available-balance impact, settle, cancel), reversals that would overdraw, securities buy/sell with cost basis and realized gain, and a long deterministic command sequence that keeps the trial balance at zero |
| Finance calculations | `paycheck/takeHome.test.ts`, `lending/amortization.test.ts` | Take-home pay for $65,000 against hand-checked figures; level payment and schedule totals |
| Seed | `scenarios/profileSeed.test.ts` | The fictional seed posts through the processor, reconciles, and produces the documented balances |
| Drafts & plan validation | `learning/drafts.test.ts` | Plan validation accepts complete and empty plans and returns a clean copy; rejects fractional, negative or oversized amounts, missing or unknown categories, too many or duplicate custom lines, bad groups, out-of-range targets, unknown questions or options, overlong rationale and excess hints; draft building, content comparison and load-time sanitising (outdated version, damaged plan, retired exercise) |
| Card statements | `credit/statements.test.ts` | Hand-checked statements, including the four cases the property tests found (charges at the limit, two late fees for a mid-month opening, first-cycle interest decided after the opening statement's due date, no zero fee): grace kept after a full payment, interest on the average daily balance after a minimum-only payment, a missed due date (late fee date, key and cap), idempotent re-runs, a reversed payment counting as unpaid, issuer charges not reversible, minimum-payment rules, utilization, payoff projections (fixed, minimum-only, never) |
| Card exercise | `learning/exercises/cardPaydown.test.ts` | Plan validation; preview of the opening statement and first payment; full-payment, fixed and minimum-only plans against hand-checked interest; late fee when checking is empty; profile isolation and reconciliation; double-run refused; scores, the minimum-only baseline and the missed-payment cap |
| Migrations | `src/services/migrations/migrations.test.ts` | The upgrade chain covers every version once; the runner recognises only whole positive versions, leaves current data alone, refuses newer data, applies steps in order and reports a thrown, failed, malformed or unrecognising step without guessing; the input is not modified. Version 1 → 2 against **real data saved by the release before the credit module** (`fixtures/v1-before-card-statements.json`): learner data and every earlier transaction come through unchanged, the ledger reconciles, and the backfilled late fee ($30.00, Dec 26) and interest ($3.64, Dec 31) equal what the current clock posts for the same learner actions; data that already has its charges gains nothing; missing drafts become an empty list; the backfill is skipped for a ledger that fails integrity checks |
| Repository | `src/data/repository.test.ts` | localStorage returns saved text exactly (even when not JSON); one backup slot, separate from the saved document and replaced by a newer backup; an unreadable backup slot is ignored |
| Ledger properties | `src/domain/ledger/ledger.property.test.ts` | fast-check generates up to 80 actions per run (every command kind with valid and invalid inputs and sources, retries, reused keys, reversals of recent transactions, double reversals, cancellations, clock moves that settle scheduled payments). After every step: reconciliation (balanced transactions, zero trial balance, projection matches entries, idempotency records), no cash account below zero posted or available, card purchases within the limit (only issuer charges can exceed it), loan principal and holdings never negative, unique ids, increasing sequences, single scope per transaction, reversals mirror a posted original at most once; a retry returns the original and posts nothing; a reused key is a conflict; a double reversal is refused; a scheduled payment is never returned; nothing mutates an existing ledger (every ledger is deep-frozen). Also: undoing the latest posting restores every posted balance (the only refusal is a card payment while issuer charges hold the card over its limit), and a refused command leaves the ledger byte-for-byte unchanged |
| Money properties | `src/domain/core/money.property.test.ts` | Decimal and currency text round-trip to the same cents; parsing never yields a fraction or unsafe number; half-to-even division is nearest with ties to even (checked with BigInt); allocation sums exactly and each part is within a cent of its share; ratios of k/k are identity and proportions keep order; simple interest is non-negative, monotonic in principal, rate and time, and splits across periods within a cent; ratios stay within 0–100% |
| Statement properties | `src/domain/credit/statements.property.test.ts`, generator `domain/testing/cardScenario.ts` | Random card terms (APR incl. 0%, limit, floor, percentage, late fee incl. $0, due days), opening day (any day of the month), opening balance, purchases up to the limit and a payment habit per statement (none, partial, minimum, statement balance, current balance, fixed; on time or late), run a day at a time like the clock: every issuer charge is accepted; statements chain (previous balance, start dates, balance identity) and agree with the ledger; the minimum stays between the floor and the balance; interest is zero when the previous statement was paid in full by its due date, otherwise equals the average-daily-balance formula, is decided only after the previous due date, and stays under the highest balance charged every day; each statement's interest equals the postings dated inside it; late fees post exactly when the minimum was missed, for min(fee, minimum); re-running every past day posts nothing |
| Backfill properties | `src/services/migrations/backfill.property.test.ts` | For random card histories saved without charges, the real version 1 → 2 upgrade posts exactly the charges the clock posts day by day (and lists each one), appends only, and adds nothing to histories that already have them; the runner returns an outcome and never throws for any JSON value or damaged version 1 save |
| Curriculum | `learning/curriculum.test.ts` | The catalogue and the per-module lesson content stay in step: content exists for exactly the authored modules, each content file holds exactly its module's lessons, a lesson has a knowledge check exactly when it names a check skill, each check has one correct answer and unique options, explanation and prerequisite references resolve, every lesson is listed in its own module only |
| Exercise | `learning/exercises/firstPaycheck.test.ts` | Month simulation outcomes for balanced, no-buffer and deficit plans; challenge isolation; evaluation scores, level caps and feedback |
| Service | `src/services/simulationApi.test.ts` | API commands, validation without state change, persistence and restore, idempotent retries, projection repair and refusal of tampered history, clock advance (payroll, settlement, interest), ledger-derived budget actuals, challenge isolation, lesson progress and recommendations, reversal, reset, export, onboarding (choices applied, focus-first recommendations, invalid input leaves state unchanged, blank name, idempotent skip, what reset keeps), profile card statements (November statement, late fee and interest when the clock passes the due date, paid-in-full and minimum-only outcomes), the card exercise (attempt recorded in challenge accounts, draft replaced, achievements and skill evidence, per-exercise attempt numbers, invalid plan leaves the ledger alone), drafts (save and restore after reload, no write for unchanged content, invalid drafts and plans rejected without state change, submission clears the draft atomically, discard, outdated drafts dropped on load, version 1 data from before drafts is upgraded, reset clears drafts), saved data from other versions (version 1 fixture upgraded, saved once and backed up byte for byte, then restored without a second upgrade; newer-version and failed-upgrade data left untouched with changes refused until a reset, which keeps the backup; unreadable text backed up and the backup downloadable and deletable; a current save missing a part treated as unreadable; upgraded data that fails integrity checks not saved; deleting everything removes the backup) |
| UI integration | `src/app/app.test.tsx` | Full app with real routes and API: dashboard, navigation, transfer with review step, overdraft error, ledger entries dialog, budget edit and copy, lesson check/completion, the next lesson's check starting fresh, full challenge run, settings → document attributes |
| Draft UI | `src/features/challenges/drafts.test.tsx` | Autosave only after a plan change, flush on leaving the page, restore with step and values, Challenges "Continue your plan", submission clears the draft and nothing recreates it, confirm before discarding or replacing a draft, viewing an older attempt and returning to the draft, axe on the restored notice and the dialog |
| Card UI | `src/features/challenges/cardPaydown.test.tsx` | The card exercise end to end through the UI (opening statement, first-payment preview, results with three paid-in-full statements, profile card unchanged, axe); draft restored on the right step; the Banking statement panel and the payment dialog's quick amounts |
| Saved-data UI | `src/app/savedData.test.tsx` | The upgrade notice lists what was posted and the learner's own data loads; Settings shows the backup with download and a confirmed delete; data from a newer version shows only the choice screen (no page), passes axe, and starting fresh keeps the backup; the unreadable-data notice says where the copy is |
| Download failures | `src/app/loadFailure.test.tsx` | With a lesson module and the first-paycheck simulation made unloadable: the lesson route shows "This page couldn’t load" inside the shell with recovery actions (axe), other modules' lessons still open, and the API returns `UNAVAILABLE` for a check answer and a submission without changing state |
| Onboarding UI | `src/features/onboarding/onboarding.test.tsx` | First-run redirect keeps the requested page; full setup applies every choice and opens the focus lesson; skip continues to the requested page; re-running from Settings can be cancelled without changes; axe on every setup step |
| Accessibility (jsdom) | `src/app/app.test.tsx` | axe-core on 13 routes (colour contrast excluded: needs layout) |
| End-to-end | `e2e/app.spec.ts` (desktop 1440×900, Pixel 7) | axe WCAG 2.0/2.1/2.2 A+AA on 14 routes (including the card exercise, a credit lesson and the card's Banking view) including colour contrast and on every first-run setup step; first-run redirect, setup persisted across reload, deep link kept when setup is skipped; an unsubmitted challenge plan survives an immediate reload and is offered on Challenges and the dashboard; dark-theme contrast; navigation incl. mobile drawer; transfer persists across reload and reconciles; both challenge flows (the card one with a reload mid-plan); skip link and keyboard dialog; no horizontal overflow on any page; the version 1 fixture placed in localStorage is upgraded once (version 2 stored, exact backup kept, notice passes axe, the backup downloads from Settings) and newer-version data is left untouched; a lesson whose text download is blocked shows the load error (axe) and opens after the connection returns and the page reloads |

## 3. Principles

- Financial expectations are hand-computed in the test, not derived from the code under test. Property tests state rules that must hold for every input; a bug they find is also pinned as a hand-checked example.
- Tests use an injected clock and the in-memory repository; nothing depends on the real date.
- UI tests drive the interface the way a learner would (labels and roles), then assert on ledger state through the API.
- E2E accessibility scans wait for entrance animations to finish so contrast is measured on the final rendering.

## 4. Not covered yet

- Visual regression snapshots (screenshots are reviewed manually during development).
- Screen-reader testing with real assistive technology (NVDA, VoiceOver). axe and semantic checks are not a substitute.
- Browsers other than Chromium.
- Property tests for the exercises' scoring and the budget view (the ledger, money, statements and the data upgrade are covered).
