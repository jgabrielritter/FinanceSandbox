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
| 9 | UI tests for the new screens | 7 | Done (PR 18); run in macOS CI |
| 10 | Learning paths: 5 paths, 10 lessons with checks, linked to tools and scenarios | 7 | Done, tested (PR 18) |
| 11 | Historical replay and benchmarks from Shiller's public S&P 500 data | 1 | Done, tested (PR 18) |
| 12 | Life events on what-if models | 4 | Done, tested (PR 18) |
| 13 | Analytics periods and a CD calculator | 1 | Done, tested (PR 18) |
| 13b | CD and recurring-transfer ledger accounts, rentals | 1 | Later: needs a shared ledger format change |
| 14 | Currency and locale settings | 7 | Deferred: the tax rules and the ledger are US-dollar only |
| 15 | Optional AI assistant (own key in Keychain, minimal context) | 7 | Left out of this release (Gabriel's decision): the app keeps making no network connections |
| 16 | App Store prep: screenshots, listing copy, review notes, tracker | 9 | Done (PR 18); owner steps in the release tracker |
| 17 | Live market data feeds (future) | 11 | Later, at Gabriel's request. Needs network access, which the app now guarantees it never uses, so it also means new privacy answers and release checks |

The App Store release waits for this work, so each later step lands on top of a working build.
