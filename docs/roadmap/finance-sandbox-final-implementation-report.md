# Finance Sandbox final implementation report

## 1. Starting commit
`d4027d4` on `main` (merge of PR 16).

## 2. Final commit
The head of branch `claude/project-thread-gtkxsk` in PR 17 (this report is part of it).

## 3. Branch
`claude/project-thread-gtkxsk`, draft PR [17](https://github.com/jgabrielritter/FinanceSandbox/pull/17).

## 4. Scope completed in this session
The highest-priority dependency chain: planning engine, taxes, health score, what-if models, scenario
engine, saved planning state, achievements and progression, and the screens on top of them. Later
phases are documented in section 12.

## 5. Tests actually run
* Baseline on `d4027d4`: Linux `swift test`, **168 passed**, 0 failed.
* After the work: Linux `swift test` (Swift 6.1.2), **217 passed**, 0 failed. 49 new tests.
* `swift build` of the whole package: succeeded, no warnings.
* macOS compile, UI tests on iPhone and iPad, Release build and analyzer: run by PR 17's
  "Native Apple app" workflow. Results are recorded in section 6 and in the PR checks; they are not
  claimed here before they finish.
* No new UI tests were written (section 12).

## 6. Native build status
See PR 17 checks. The SwiftUI screens were written on Linux, where SwiftUI cannot compile, so the macOS
workflow is their first compile.

## 7. Implemented and verified by automated tests
| Feature | Code | Tests |
|---|---|---|
| Compound growth, savings goal, inflation | `Planning/Growth.swift` | PlanningTests "growth" suite |
| Returns (simple, CAGR, modified Dietz), dividends with DRIP | `Planning/Returns.swift` | PlanningTests |
| Loans at several frequencies, extra payments; mortgage with PMI | `Planning/Loans.swift` | PlanningTests "loans" suite |
| Debt payoff: minimum, snowball, avalanche, custom | `Planning/DebtPayoff.swift` | PlanningTests |
| 2025 and 2026 payroll and capital gains | `Planning/Taxes.swift` | PlanningTests "taxes" suite, incl. equality with legacy `TakeHome` |
| Retirement projection with three cases | `Planning/Retirement.swift` | PlanningTests |
| Budget 50/30/20, net worth | `Planning/Household.swift` | PlanningTests |
| Health score | `Planning/HealthScore.swift` | PlanningTests "health score" suite |
| What-if models and comparison | `Planning/WhatIf.swift` | PlanningTests |
| Scenario engine and 10 scenarios | `Scenarios/` | Every path through every scenario, replay determinism |
| Saved planning state, layout, limits, unknown keys | `AppDocument+Planning.swift` | PlanningStateTests |
| Sandbox isolation (ledger untouched) | same | PlanningStateTests |
| Forged achievements rejected | same | PlanningStateTests |
| Relaunch and backup round-trip | same | PlanningStateTests |
| Points and levels | `Progression.swift` | ProgressionTests |
| Input parsing, tool catalog | `FinancePresentation/Planning` | PlanningInputTests |

## 8. Implemented, verified only by compile in CI
Financial Tools screen with 12 calculators, What-If list/editor/compare, Scenarios list and decision
screens, Health Score, Progress hub, Customize Home sheet, configurable Home cards, Settings "Home and
progress" section, sidebar entries for Tools, Scenarios and Progress. Not yet checked by UI tests or by
hand on a device.

## 9. Existing functionality kept
Ledger, investing, money, learning, saves and onboarding are unchanged. Existing Home cards keep their
order and code; the iPhone keeps its five tabs so existing UI tests still find their sections. All 168
earlier tests still pass.

## 10. Data and migration
New `planning` key in the existing document; no schema change (document 3, database 1). Older saves
open with an empty planning state. See `docs/architecture/local-persistence-architecture.md`.

## 11. Tax figures and sources
2026: IRS inflation adjustments for tax year 2026 (Rev. Proc. 2025-32), capital gains thresholds, and
the 2026 Social Security wage base of 184,500. 2025 figures match the existing engine.

## 12. Deferred, with reason
| Item | Reason |
|---|---|
| UI tests for the new screens | Need the macOS build first; next step. |
| Learning paths expansion linking lessons to tools and scenarios | Content work; engine hooks exist (tool use and scenario completion are recorded). |
| Historical replay and benchmarks | Needs bundled public historical data with clear licensing; no data was fabricated. |
| Life-event simulator beyond the scenarios | Builds on the scenario engine; not started. |
| Analytics periods, CDs, recurring transfers, rental property | Not started. |
| Currency and locale settings | Not started; app stays USD. |
| Optional AI assistant | Not started. Design constraints are in `financial-data-integrity.md`. |
| App Store screenshots and review notes for the new screens | After UI tests. |

## 13. Known limitations
* Taxes are estimates: federal plus a flat state rate, no credits, no local taxes.
* The health score is educational, not a credit score, and says so on screen.
* Scenario outcomes are deterministic teaching models, not forecasts.

## 14. Security and privacy
No network calls, accounts or cloud storage added. No keys or secrets. Release checks for network,
tracking and secrets pass on PR 17.

## 15. Documentation added or updated
* `docs/roadmap/finance-sandbox-enhancement-audit.md`
* `docs/roadmap/finance-sandbox-product-specification.md`
* `docs/roadmap/finance-sandbox-implementation-plan.md`
* `docs/architecture/financial-engine-architecture.md`
* `docs/architecture/financial-data-integrity.md`
* `docs/architecture/local-persistence-architecture.md` (planning section appended)
* this report

## 16. Next steps
1. Fix anything the macOS build or UI tests report on PR 17.
2. Add UI tests for Tools, What-If, Scenarios and Customize Home.
3. Continue with the implementation plan from step 10.

---

# Part 2 (PR 18)

## Starting and final commit, branch
Started from `7bd43f5` (PR 17 merged into `main`). Branch `claude/project-thread-gtkxsk`, draft
[PR 18](https://github.com/jgabrielritter/FinanceSandbox/pull/18). The final commit is the PR head.

## Tests actually run
* Linux `swift test`: **238 passed**, 0 failed (217 at the end of part 1; 21 new).
* New UI tests in `apple/UITests/PlanningUITests.swift` (7): calculator, scenario with relaunch, what-if
  model with relaunch, health score, hiding a Home card with relaunch, a learning-path lesson with
  relaunch, and a life event's impact. They run in PR 18's macOS checks; their result is in the PR.

## Implemented and verified by automated tests
| Feature | Code | Tests |
|---|---|---|
| Learning paths (5 paths, 10 lessons, checks; tax figures match `TaxRules.us2026`) | `Learning/PlanningPaths.swift`, `AppDocument+Planning.swift` | PlanningPathsTests, PlanningStateTests, PlanningPathToolLinkTests |
| Life events on what-if models, back-compatible saves | `Planning/LifeEvents.swift`, `WhatIf.swift` | LifeEventTests (hand-checked effects) |
| Spending and income by period | `Planning/Analytics.swift` | AnalyticsTests (adds up to the monthly cash flow) |
| CD calculator | `Planning/Deposits.swift` | DepositTests (exact whole years, penalty) |
| Market history replays and benchmarks | `Planning/History.swift`, `Resources/SP500Shiller.csv` | MarketHistoryTests (independent calculation) |

## Implemented, verified by compile and UI tests in CI only
Planning paths section in Learn, path and lesson screens; life-event editor and impact card;
Spending and income screen (from Money); CD and Market history tools (14 tools in all).

## Deferred, with reason
| Item | Reason |
|---|---|
| CD and recurring-transfer accounts in the ledger, rental property | Need a change to the shared ledger format and the TS engine it must match. The CD calculator covers the teaching. |
| Currency and locale settings | Tax rules, scenarios and the ledger are US-dollar only; a currency switch would show wrong figures. |
| Optional AI assistant | The app guarantees it makes no network connections (checked in CI by `scripts/apple/verify-release.sh`). An assistant needs network access, so this waits for Gabriel's decision. |

## To confirm before the App Store
* The bundled S&P 500 data comes from Shiller's public data under a PDDL dedication by the dataset's
  maintainer; Shiller's own site gives no formal licence. It is widely used for education, but
  Gabriel may want to confirm he is comfortable shipping it. "S&P 500" is a trademark of S&P Dow
  Jones Indices; the app only names the index.
