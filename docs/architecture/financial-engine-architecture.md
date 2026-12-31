# Financial engine architecture

The engine is the Swift package `FinanceSandboxKit` in `apple/`. It is the only place where money is
calculated. Screens format and validate input; they never compute figures.

## Modules

| Module | Role |
|---|---|
| `FinanceDomain` | Pure value types and maths. No I/O. Ledger, lending, paycheck, markets, credit, learning, and the new `Planning` and `Scenarios` folders. |
| `FinancePersistence` | `AppDocument` (the save) and its mutators, migrations, data transfer, progression. |
| `FinanceStore` | SQLite storage, checkpoints, encrypted backups, profiles. |
| `FinancePresentation` | Non-SwiftUI presentation logic (formatting, input parsing, tool catalog) so it is testable on Linux. |
| `App` | SwiftUI screens, built by XcodeGen. |

## Number rules

* Money is `Cents` (Int within the JavaScript safe range, to stay compatible with saves from the TS app).
* Rates are `BasisPoints` (1 bp = 0.01%), range −100% to +100%.
* Multi-period maths uses `Decimal` (`PlanningMath`), then rounds once to cents with banker's rounding.
  Goal contributions round up so the goal is actually reached.
* Inputs are capped: amounts at $1 trillion, durations at 100 years. Results over
  `PlanningMath.maxResult` are refused with a "too large" error rather than overflowing.
* The existing `Amortization` and `TakeHome` are untouched. `LoanPlanner` delegates to `Amortization`
  for the plain monthly case, and a test checks `Payroll` equals `TakeHome` for 2025 inputs.

## Planning calculators (`FinanceDomain/Planning`)

| File | Provides |
|---|---|
| `PlanningMath.swift` | Decimal helpers, limits, `Frequency`, `FigureKind` (deterministic, projection, historical, simulated). |
| `Growth.swift` | Compound growth with contribution timing, savings goal, inflation and real value. |
| `Returns.swift` | Simple return, CAGR, modified Dietz; dividends in 1/10,000 shares with DRIP. |
| `Loans.swift` | Loans at several frequencies with extra payments and fees; mortgage with PMI until 78% LTV. |
| `DebtPayoff.swift` | Minimum-only, snowball, avalanche and custom order, sharing one monthly `step`. |
| `Taxes.swift` | `TaxRules.us2025` and `us2026` (IRS Rev. Proc. 2025-32, SS wage base 184,500), payroll, capital gains. |
| `Retirement.swift` | Monthly retirement projection with match, salary growth, real values and three cases. |
| `Household.swift` | 50/30/20 budget, net worth. |
| `HealthScore.swift` | Six-factor score with documented weights; inputs derived from the ledger summary. |
| `WhatIf.swift` | Assumption sets, monthly long-range model, comparison, seeding from the ledger. |
| `LifeEvents.swift` | Timed events on a what-if model and their impact against the same plan without them. |
| `Deposits.swift` | Certificates of deposit by APY, savings comparison, early-withdrawal penalty. |
| `Analytics.swift` | Spending and income by period from `FinancialSummary.monthlyCashFlow`, with the prior period. |
| `History.swift` | Real S&P 500 history (Shiller data, bundled CSV): replays and rolling-period benchmarks. |

Learning paths for these features are in `FinanceDomain/Learning/PlanningPaths.swift`, beside the
TS-generated catalogue so its progress rules and conformance vectors don't change.

## Scenario engine (`FinanceDomain/Scenarios`)

A scenario is a `Definition` of steps; each step offers options whose `Effect`s change a small
`ScenarioState` (cash, savings, investments, retirement, income, expenses, debts, assets). Effects
reuse the planning maths (payroll, amortization, debt step). A `Run` stores only the choices, so
`replay` rebuilds the state exactly; this is how achievements are verified. `evaluate` scores the
measured objectives.

## Data flow

`AppModel` (app) → `AppDocument` mutators (persistence, audited) → `FinanceStore` (SQLite). Planning
views read from `AppModel.planning`, `healthScore`, `progression` and call domain calculators directly
for tools, since tool results are not saved.
