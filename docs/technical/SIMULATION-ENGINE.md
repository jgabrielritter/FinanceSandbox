# Simulation Engine

Status: Personal Finance engine implemented. Investing/trading/real-estate engines are **Planned**.

## 1. Simulation clock

- `AppState.clock.today` is the simulation date (the seed starts on 2026-12-01). It is independent of the real date.
- `advanceClock(target)` moves forward one day at a time (max 92 days per step, never backwards). For each day it:
  1. posts recurring income (seed rule: biweekly payroll of $2,011.87 into checking, anchored 2026-11-14);
  2. settles scheduled payments that are due, or returns them if funds are insufficient;
  3. on the last day of a month, posts savings interest for profile deposit accounts (simple monthly interest at the stated APY on the posted balance).
- Each automatic posting has a deterministic idempotency key; the result summary lists what posted, settled and returned, and an audit event is recorded.

## 2. Scenario modes

| Mode (doc 04 §6) | Status |
|---|---|
| Controlled hypothetical | **Implemented** — the "Managing Your First Paycheck" exercise. Fixed, documented assumptions so attempts are comparable. |
| Synthetic | **Implemented (minimal)** — `scenarios/marketData.ts` provides synthetic prices for two fictional funds (SBXT, SBXB) with provenance text, used to value the seed retirement account. |
| Historical replay | **Planned** (Phase 3). Requires a data-licensing review first; no market data is fetched today. |

The seed profile (`scenarios/profileSeed.ts`) is built entirely by sending commands through the transaction processor, so it obeys every ledger rule. Payees and institutions are fictional.

## 3. Take-home pay

`paycheck/takeHome.ts` estimates net pay from gross salary using stated assumptions (`SCENARIO_TAX_ASSUMPTIONS`): 2025 U.S. federal brackets for a single filer with the $15,750 standard deduction, Social Security 6.2% up to $176,100, Medicare 1.45%, and a hypothetical flat 4% state tax. For $65,000: net $52,308.50/year, $4,359.04/month, $2,011.87 per biweekly paycheck. The UI always shows the assumptions and labels it an estimate, not tax advice.

## 4. Lending

`lending/amortization.ts` computes the level payment for a fixed-rate loan and a full schedule. $22,000 at 5.50% over 120 months ⇒ $238.76/month. Ledger loan payments split principal and interest from actual accrued daily interest, not from the schedule.

## 5. Exercise: Managing Your First Paycheck

Definition (`learning/exercises/firstPaycheck.ts`) is data: persona, assumptions, starting balances, categories with optional quotes, reasoning questions, hints and a rationale minimum.

Run (`simulateMonth.ts`), for each attempt:

1. Opens four isolated challenge accounts (`ch-<n>-…:checking/savings/card/loan`).
2. Posts opening balances, then January 2027 day by day through the processor: take-home pay on Jan 1, rent, "pay yourself first" savings transfer, transportation, utilities, the student-loan payment (real principal/interest split), groceries in weekly instalments, discretionary spending in three instalments, and a fixed $650 surprise on Jan 18.
3. When checking cannot cover a cost, it uses savings for the surprise expense first, then the credit card (within limit); anything still unpaid is recorded as missed with an explanation. Nothing is invented: every timeline row references real transaction ids, except "missed" rows, which by definition posted nothing.
4. Returns a `MonthOutcome`: timeline, ending balances, loan interest/principal, projected card interest, how the surprise was covered and missed obligations.

Evaluation (`evaluateFirstPaycheck.ts`) scores process, not lifestyle:

| Criterion | Points | Skill |
|---|---|---|
| Budget completeness | 20 | budget construction |
| Cash flow (fits take-home pay) | 20 | cash-flow management |
| Savings allocation (10% guideline, labelled as a guideline) | 20 | saving |
| Expense prioritization (minimum debt paid, needs before wants, housing share) | 20 | debt & prioritization |
| Emergency-fund plan (target within 3–6 months; reachable) | 10 | saving |
| Trade-off reasoning (questions + written rationale ≥ 60 chars) | 10 | financial reasoning |

Levels: Not yet (< 60), Developing (60–79), Proficient (80–91), Mastered (≥ 92). A plan that runs a deficit or pays less than the minimum loan payment is capped at Developing. Each criterion returns plain-language feedback; the result also lists consequences from the simulated month and next steps.

Attempts are stored with submission, evaluation and outcome. The challenge page lists attempts, compares any two side by side, and lets the learner revise a previous plan.

Before a plan is simulated it passes `validateFirstPaycheckSubmission` (`learning/exercises/validateSubmission.ts`): every allocation is whole cents from $0 to $1,000,000, custom lines are at most 12 with unique 2–40 character names in needs or wants, the emergency target is 1–6 months, answers reference real questions and options, the rationale is at most 2,000 characters and hints used never exceed the hints available. It checks shape, not quality: an empty or weak plan is valid and is scored as such.

**Drafts** (`learning/drafts.ts`). Unsubmitted work is saved as an `ExerciseDraft`: the validated plan, the step reached and the attempt's real start time. Drafts never touch the ledger and are not scored. Submitting an attempt deletes its draft in the same state change. A stored draft written for a different exercise version, or one that no longer validates, is dropped when saved data loads (audited as `exercise.draft-dropped`), because a plan built against different rules would be scored unfairly.

## 6. Learning progress

`learning/progress.ts` derives skill mastery, achievements and recommendations from recorded lesson progress, attempts and milestones (first banking transaction, viewed ledger entries, budget planned). Nothing is stored that could disagree with the history it is derived from.
