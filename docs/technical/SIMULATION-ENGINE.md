# Simulation Engine

Status: Personal Finance engine implemented. Investing/trading/real-estate engines are **Planned**.

## 1. Simulation clock

- `AppState.clock.today` is the simulation date (the seed starts on 2026-12-01). It is independent of the real date.
- `advanceClock(target)` moves forward one day at a time (max 92 days per step, never backwards). For each day it:
  1. posts recurring income (seed rule: biweekly payroll of $2,011.87 into checking, anchored 2026-11-14);
  2. settles scheduled payments that are due, or returns them if funds are insufficient;
  3. posts profile credit-card charges due that day through `postDueCardCharges` (`services/operations.ts`, using `credit/statements.ts` `dueCardCharges`): interest for a statement cycle that closed yesterday, dated the closing day (later for the first cycle of a card opened mid-month, §6), and a late fee the day after a missed due date (see §6). The version 2 data upgrade uses the same helper to post charges that releases before the credit module skipped (DATA-MODEL §7);
  4. on the last day of a month, posts savings interest for profile deposit accounts (simple monthly interest at the stated APY on the posted balance).
- Each automatic posting has a deterministic idempotency key; the result summary lists what posted, settled and returned, and an audit event is recorded.

## 2. Scenario modes

| Mode (doc 04 §6) | Status |
|---|---|
| Controlled hypothetical | **Implemented** — the "Managing Your First Paycheck" and "Pay Down a Credit Card" exercises. Fixed, documented assumptions so attempts are comparable. |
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

## 6. Credit card statements

`credit/statements.ts` derives statements from the ledger and the card's terms. Nothing about a statement is stored, so it can never disagree with the transactions. The same code runs the learner's own card and the card in the "Pay Down a Credit Card" exercise.

| Rule | Model |
|---|---|
| Cycle | A calendar month. It closes on the last day; payment is due `dueDays` later (25 by default). |
| Opening balance | Treated as a statement that closed the day before the card opened. |
| Interest | Σ(end-of-day balance) × APR ÷ 365 over the cycle (average daily balance × daily rate × days), rounded once. Decided the day after the cycle closes and posted as `interest_charged` dated the closing day, with key `card-interest:<card>:<month>`. Exception: when the previous statement is due after the cycle closes (only the first cycle of a card opened partway through a month, when its opening statement is due after that month ends), the decision waits until the day after that due date, so paying in full on time always keeps the grace period; that interest is dated the day it is decided and appears on the next statement, so a closed statement never changes. The cycle's own interest posting is excluded from the balance it is charged on, so re-running is idempotent. Interest and fees are charged even when they take the card past its limit. |
| Grace period | No interest for a cycle when the previous statement was paid in full by its due date. One full payment restores it. |
| Minimum payment | min(balance, max(floor, 1% of the statement balance + the cycle's interest + fees)). Floor and percentage come from the card's terms (`minimumPayment`, `minimumPaymentBps`). |
| Late fee | min(late fee, minimum due) when payments between the close and the due date (inclusive) are below the minimum; never a zero fee. The late fee is $30 unless the card's terms set `lateFee`. Posted as `fee` the day after the due date, key `card-late-fee:<card>:<month>`; the opening statement of a card opened mid-month shares its month with the first cycle, so its key ends in `:opening`. |
| Status | `no_balance`, `open` (due date not passed), `paid_in_full`, `minimum_met`, `missed`. A reversed payment no longer counts toward the statement. |
| Utilization | Balance ÷ limit in basis points, with the common 30% guideline (`UTILIZATION_GUIDELINE_BPS`) labelled as a rule of thumb. No credit score is calculated. |

Worked example (seed card, tested in `simulationApi.test.ts`): the November 2026 statement shows a previous balance of $412.37 paid in full, $180.82 of purchases, a $180.82 closing balance, a $35.00 minimum due Dec 25 and 6% utilization. If the clock passes Dec 25 with no payment, a $30 late fee posts on Dec 26 and the December cycle is charged $3.64 interest.

`projectPayoff(balance, apr, payment)` projects months to payoff and total interest for minimum-only or fixed payments, using monthly interest (APR ÷ 12) and assuming no new purchases (labelled as a simplification). $1,000 at 24% paying $100 a month takes 12 months and $127.04 of interest; minimum payments take 43 months and $497.61. A payment that never covers the interest returns no payoff date.

## 7. Exercise: Pay Down a Credit Card

Definition (`learning/exercises/cardPaydown.ts`): Alex (fictional) owes $1,800 on a $3,000 card at 24.99% APR, earns $3,400 a month after taxes, pays $2,350 of essentials on the 3rd and spends $450 on groceries and fuel (the 7th, 14th and 21st), with $1,200 in checking. The learner chooses:

- a payment plan: the minimum, a fixed amount (at least the minimum) or the statement balance in full;
- a payment day: 5 days after each statement closes, or the due date;
- whether groceries and fuel go on the card or come from checking;
- a cash cushion: payments above the minimum only use money above it (the minimum is always paid if checking can cover it);
- three reasoning questions and a written rationale.

Run (`simulateCardPaydown.ts`) opens challenge checking and card accounts on 2027-02-01 and processes each day through 2027-05-01 with the processor: issuer charges from `dueCardCharges`, pay, essentials, purchases and the planned payment for any statement whose payment day it is. The outcome lists the timeline (every row with an amount references a real transaction), the four statements, totals, ending balances, the final statement's utilization, the lowest checking balance and missed payments. `previewCardPlan` runs the same simulation on a scratch ledger that is thrown away, so the page can show the opening statement and the first payment without calculating anything itself.

Evaluation (`evaluateCardPaydown.ts`):

| Criterion | Points | Skill |
|---|---|---|
| On-time payments (no late fee) | 25 | credit management |
| Interest cost: $0 → 25, ≤ $15 → 22, ≤ $50 → 16, ≤ $90 → 10, ≤ $130 → 5, else 2 | 25 | credit management |
| Reported utilization on the final statement: ≤ 10% → 15, ≤ 30% → 13, ≤ 50% → 7, ≤ 90% → 3 | 15 | credit management |
| Cash cushion (lowest checking balance): ≥ $400 → 15, ≥ $200 → 10, ≥ $50 → 5 | 15 | cash-flow management |
| Reasoning (3 questions × 5 + rationale ≥ 60 chars) | 20 | financial reasoning |

Same levels as §5; a missed minimum caps the level at Developing. Feedback compares the plan's interest with the minimum-only baseline (minimum on the due date, groceries on the card), simulated on a scratch ledger: $151.37 over the three cycles. Hand-checked: paying $300 on Feb 5 with groceries from checking leaves $1,800 for 4 days and $1,500 for 24, so February interest is $29.58; minimum-only with groceries on the card gives $39.03. Paying the statement in full on the due date with groceries on the card costs no interest and scores 98.

## 8. Learning progress

`learning/progress.ts` derives skill mastery, achievements and recommendations from recorded lesson progress, attempts and milestones (first banking transaction, viewed ledger entries, budget planned). Nothing is stored that could disagree with the history it is derived from.
