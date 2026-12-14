# 04 — Simulation Engine & Data Architecture

## 1. Core principle

All financial simulations should use a shared, auditable financial foundation. The banking, investing, trading, real-estate, and retirement interfaces may look and behave differently, but they must not maintain conflicting versions of the user's money or holdings.

## 2. Core services

| Service | Responsibility |
|---|---|
| User financial identity | Owns the user's simulated financial profile and preferences |
| Account service | Creates and manages checking, savings, brokerage, retirement, loan, and challenge accounts |
| Virtual ledger | Records balanced financial events and account movements |
| Transaction processor | Validates and posts deposits, withdrawals, transfers, purchases, sales, payments, fees, interest, and dividends |
| Asset & holdings service | Tracks security positions, property assets, liabilities, and valuation snapshots |
| Market/reference data service | Supplies approved historical or delayed reference data with timestamps and provenance |
| Scenario engine | Creates controlled hypothetical events and educational cases |
| Rules & validation | Applies account, instrument, order, and exercise constraints |
| Evaluation service | Assesses decisions, calculations, explanations, and process |
| Audit/event history | Preserves transaction and simulation events for review and replay |

## 3. Ledger requirements

The ledger is the source of truth for simulated cash and financial movements.

- Use a consistent, documented double-entry accounting approach for financial postings.
- Every posted transaction should have a unique identifier, timestamp, account references, transaction type, amount, currency, status, and source context.
- A transaction should be atomic: either all required ledger entries post, or none do.
- Posted entries should be immutable. Corrections should use explicit reversing or adjusting entries rather than silently editing history.
- Prevent duplicate posting with idempotency keys.
- Keep available cash distinct from settled cash where the simulation teaches settlement mechanics.
- Record fees, interest, dividends, taxes, and other adjustments explicitly.
- Reconcile account balances to ledger entries.
- Make transaction history inspectable by the learner.

## 4. Account and asset model

Potential account types:

- Checking.
- Savings.
- Credit card.
- Personal loan / student loan / auto loan.
- Brokerage / taxable investment.
- Retirement account.
- Mortgage.
- Challenge-specific or sandbox account.

Potential asset and position types:

- Cash.
- Equities.
- ETFs and mutual funds.
- Bonds and fixed-income instruments.
- Options and futures positions in appropriately scoped lessons.
- Real-estate assets.
- Other explicitly modeled assets and liabilities.

The data model should distinguish an asset's quantity, unit price, valuation timestamp, book or cost basis where relevant, and current simulated market value. Avoid presenting stale values as live values.

## 5. Transaction lifecycle

A typical transaction lifecycle:

1. User submits an action in a simulation interface.
2. The application validates the request shape and user permissions.
3. Domain rules validate account status, buying power, instrument rules, and scenario constraints.
4. The transaction processor calculates cash and position effects, including fees where applicable.
5. The ledger posts the balanced entries atomically.
6. Account and holdings projections update from the posted event.
7. The user sees a confirmation and updated balances.
8. The event is retained for audit, evaluation, and replay.

For a stock purchase, available cash decreases by the purchase amount and applicable fees, while the position quantity increases. A sale reduces the position and increases cash, with realized gain/loss calculated according to the exercise's stated cost-basis method.

## 6. Simulation modes and market data

Support three clearly distinguished modes:

### Historical replay

Use historical market or economic data to let learners examine past conditions. Preserve timestamps, source, adjusted/unadjusted conventions, and any data limitations. Historical replay is educational and should not imply that a user could necessarily have achieved the displayed execution prices.

### Controlled hypothetical scenarios

Use curated assumptions and event sequences to teach specific mechanics, such as a rate increase, market decline, vacancy, unexpected expense, or change in income. These scenarios should be deterministic or reproducible for assessment purposes.

### Synthetic / generated scenarios

Generate fictional data for cases where a controlled exercise is more useful than real-world history. Label it clearly as synthetic and document the generation assumptions.

## 7. Exercise and scenario definition

An exercise should be data-driven where practical and include:

- Exercise identifier and version.
- Domain and learning objectives.
- Prerequisites and difficulty.
- Starting account state and virtual capital.
- Available instruments, properties, or choices.
- Market/scenario mode and assumptions.
- User actions allowed and validation rules.
- Success criteria and scoring rubric.
- Hints, explanations, and remediation paths.
- Reset/replay behavior.

## 8. Evaluation model

Assess more than the final numerical result. Depending on the exercise, evaluate:

- Conceptual understanding.
- Calculation accuracy.
- Process and decision quality.
- Risk awareness and constraints.
- Assumption quality.
- Ability to explain a decision.
- Recognition of uncertainty and limitations.

A profitable simulated trade can still be poorly reasoned; a losing trade can still demonstrate disciplined execution. The evaluation rubric should make this distinction explicit.

## 9. Suggested domain entities

A future implementation schema may include:

- `users`
- `financial_profiles`
- `accounts`
- `ledger_transactions`
- `ledger_entries`
- `assets`
- `positions`
- `price_observations`
- `scenarios`
- `scenario_events`
- `exercises`
- `exercise_attempts`
- `user_actions`
- `lesson_content`
- `learning_paths`
- `skill_mastery`
- `achievements`
- `audit_events`

This is a conceptual entity inventory, not a final database schema.

## 10. Security, privacy, and integrity

- Treat account balances and progress as user data; apply least-privilege access.
- Validate all financial actions server-side; do not trust client-calculated balances.
- Protect against duplicate requests and replayed transaction submissions.
- Log administrative changes and scenario overrides.
- Separate production-like simulation data from test fixtures.
- Avoid collecting real bank or brokerage credentials in the initial product.
- Clearly disclose data providers, refresh cadence, and simulation limitations.
- Provide user controls for account reset and deletion according to the eventual retention policy.
