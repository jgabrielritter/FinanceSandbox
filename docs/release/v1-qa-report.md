# Finance Sandbox 1.0: QA report

This report records the automated and manual QA results for v1. Every result below comes from a run that actually happened, with its command or CI run. For physical-device results, see v1-device-test-report.md. None have been run yet.

## Swift package tests (Linux, Swift 6.2.3)

| Run | Command | Result |
|---|---|---|
| Baseline, `main` 62f9a08 | `cd apple && swift test` | 155 tests in 39 suites passed; 2 warnings (`ConformanceTests.swift:94`) |
| After Phase 1 | `swift test` | 159 tests in 41 suites passed; 0 warnings |
| After Phase 2 | `swift test` | 168 tests in 43 suites passed |
| After the contrast fix | `swift test --filter ThemeTests` | 18 tests in 3 suites passed |
| CI, `ci.yml` › Swift package tests, PR 14 | `swift test` in `swift:6.2.3-noble` | Passed ([run 51888536658](https://github.com/jgabrielritter/FinanceSandbox/actions/runs/51888536658)) |

New suites: RandomizedLedgerTests (10,000 seeded sequences; save/reload of 400 commands; amount edges), CreditCardCycleTests (13 months against an independent model), SavingsGoalTests (4), EmploymentTests (5).

## Release checks

| Run | Command | Result |
|---|---|---|
| Local, Linux | `scripts/apple/verify-release.sh --quick` | 12 passed, 0 failed |
| CI, `ci.yml` › apple-release-checks | same | Passed ([run 51888536658](https://github.com/jgabrielritter/FinanceSandbox/actions/runs/51888536658)) |

## Contrast (AX-3)

WCAG contrast ratios for every accent, computed from the shipped token values. Text needs 4.5:1; large text and controls need 3:1. `ThemeTests` enforces these, including the new requirement for text contrast on sheets.

| Accent | Light: on white | Light: on page #F2F3F5 | Light: button label | Dark: on #111111 | Dark: on #000000 | Dark: on sheet #202020 | Dark: button label |
|---|---|---|---|---|---|---|---|
| Sandbox Green (#007E05 / #00C805) | 5.27 | 4.74 | 5.27 | 8.33 | 9.26 | 7.19 | 9.26 |
| Ocean Blue (#0066D6 / #409CFF, was #0A84FF) | 5.42 | 4.89 | 5.42 | 6.67 | 7.42 | 5.75 (was 4.47) | 7.42 |
| Electric Purple (#7B2FD0 / #BF5AF2) | 6.65 | 5.99 | 6.65 | 5.36 | 5.96 | 4.62 | 5.96 |
| Emerald (#047857 / #10B981) | 5.48 | 4.94 | 5.48 | 7.44 | 8.28 | 6.42 | 8.28 |
| Amber (#A15C00 / #FFB020) | 5.19 | 4.67 | 5.19 | 10.33 | 11.48 | 8.91 | 11.48 |
| Rose (#C81E50 / #FF4D7A) | 5.59 | 5.03 | 5.59 | 5.93 | 6.59 | 5.12 | 6.59 |
| Monochrome (#0B0D0F / #FFFFFF) | 19.47 | 17.53 | 19.47 | 18.88 | 21.00 | 16.29 | 21.00 |

- Gain, light #007E05 on white: 5.27:1
- Loss, light #C23700 on white: 5.47:1
- Gain, dark #00C805 on #111111: 8.33:1
- Loss, dark #FF5000 on #111111: 5.75:1
- Secondary text, light #5F6670 on white: 5.80:1
- Secondary text, light #5F6670 on page #F2F3F5: 5.22:1
- Secondary text, dark #A1A1AA on #111111: 7.37:1

Gains and losses are never shown by color alone. `PerformanceDirection` pairs each color with a triangle symbol and a spoken word ("up", "down", "unchanged"), and `ChartAndTradingTests` covers this.

## UI tests in CI

_Filled in from PR 14's CI runs._

