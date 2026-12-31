# Finance Sandbox implementation plan

Order follows dependencies: engine first, then saved state, then screens, then docs. Status is as of
the final report.

| # | Step | Depends on | Status |
|---|---|---|---|
| 0 | Audit, baseline test run (168 passing) | none | Done |
| 1 | Planning maths: `PlanningMath`, growth, returns, dividends, loans, mortgage, debt payoff | 0 | Done, tested |
| 2 | Taxes 2025 and 2026, payroll with pre-tax and Roth, capital gains | 1 | Done, tested |
| 3 | Retirement, budget, net worth, health score | 1, 2 | Done, tested |
| 4 | What-if engine and comparison | 1–3 | Done, tested |
| 5 | Scenario engine and ten scenarios | 1–2 | Done, tested |
| 6 | `planning` save state, achievements, progression | 4, 5 | Done, tested |
| 7 | Screens: tools, what-if, scenarios, health, progress, Customize Home, navigation | 1–6 | Written; compiled by macOS CI |
| 8 | Docs and final report | all | Done |
| 9 | UI tests for the new screens | 7 | Next |
| 10 | Learning paths expansion with lessons linked to tools and scenarios | 7 | Later |
| 11 | Historical replay and benchmarks (needs licensed or bundled public data) | 1 | Later |
| 12 | Life-event simulator on top of the scenario engine | 5 | Later |
| 13 | Analytics periods, CDs, recurring transfers, rentals | 1 | Later |
| 14 | Currency and locale settings | 7 | Later |
| 15 | Optional AI assistant (own key in Keychain, minimal context) | 7 | Later |
| 16 | App Store prep: screenshots, privacy labels, review notes | 9 | Later |

The App Store release waits for this work, so each later step lands on top of a working build.
