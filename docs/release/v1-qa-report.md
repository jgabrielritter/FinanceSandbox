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

Final head `e06ce43`: [Native Apple app run 51919530717](https://github.com/jgabrielritter/FinanceSandbox/actions/runs/51919530717), [CI run 51919530631](https://github.com/jgabrielritter/FinanceSandbox/actions/runs/51919530631).

| Job | Device / OS | Tests | Result |
|---|---|---|---|
| iOS Simulator and macOS compile (Xcode 16.4) | generic iOS Simulator, macOS 15 | | Passed |
| UI tests, iOS 18.5 | iPhone 16 Plus | 26 (15 existing, 8 workflows, 3 accessibility audits) | **26 passed, 0 failed** |
| UI tests, iOS 18.5 | iPad (10th generation) | 26 | **26 passed, 0 failed** |
| UI tests, iOS 18.5 | iPhone SE (3rd generation), compact | 11 (8 workflows, every section, main screens, investing flow) | **11 passed, 0 failed** |
| Release build with the App Store SDK (Xcode 26, iOS 26 SDK), unsigned | generic iOS device | bundle checks: icon, privacy manifest, version 1.0.0 (1), iOS 18 minimum | Passed |
| Static analyzer, `xcodebuild analyze` (Release, Xcode 26) | generic iOS device | | **ANALYZE SUCCEEDED, 0 findings, 0 warnings** |
| UI tests, iOS 26 (Xcode 26) | iPhone 17 Pro Max, iPad Pro 13-inch (M5) | | **Not run on the final head.** GitHub had no macOS 26 runner available ("not acquired by Runner … capacity constraints"). The previous run on `0f3176b` ([run 51898866613](https://github.com/jgabrielritter/FinanceSandbox/actions/runs/51898866613)) ran 28 tests on iPhone 17 Pro Max: 26 passed. The 2 failures (budget edit, backup) were fixed afterwards and pass on iOS 18. iPad Pro 13-inch: screenshots and every-section passed; 3 workflow failures were fixed the same way. Re-run on `main` with *Run workflow* once runners are available. |

Defect found by the UI tests and fixed: tapping the empty middle of a budget line didn't open its editor, because a plain-style button reacts only where something is drawn (commit e06ce43). Also found and fixed: the Ocean Blue accent on dark sheets (4.47:1).

## App Store screenshots

Captured by `AppStoreScreenshotTests` on iOS 26 (run 51898866613) and exported at full resolution in the `app-store-screenshots` artifact (kept 30 days). Re-run the workflow to regenerate them.

| Display | Size checked in CI | Screens |
|---|---|---|
| iPhone 6.9-inch (iPhone 17 Pro Max) | 1320 × 2868 | 7 light, 7 dark |
| iPad 13-inch (iPad Pro 13-inch M5) | 2064 × 2752 | 7 light, 7 dark |

## Accessibility audit findings to review (not failing)

`AccessibilityAuditTests` fails on missing labels and small buttons or links, and it passed on every device. It also records pixel-based findings for a person to triage. Latest run (iOS 18.5):

| Finding | iPhone 16 Plus (default / dark / AX5) | iPad (default / dark / AX5) | Assessment |
|---|---|---|---|
| Total recorded | 44 / 39 / 7 | 63 / 48 / 13 | |
| Contrast failed or nearly passed | most of the total | | Mostly secondary text on cards and section headers. The token values pass WCAG AA by calculation (table above). The audit samples rendered pixels, including translucent materials. Check on a device with Increase Contrast off and on (device test AX-4). |
| Text clipped | e.g. fund names, account names, the change line under net worth | | Single-line labels that truncate at the default size on narrower layouts. P2: let them wrap. |
| Dynamic Type partially unsupported | labels using fixed-size custom fonts in cards | | P2: move the remaining fixed sizes to text styles. At AX5 the audit found 7 (iPhone) and 13 (iPad) items, none blocking a flow. |
| Label not human-readable | money amounts such as "-$8,232.56" | | VoiceOver reads the spoken form set in `MoneyText`. Confirm on a device (AX-1). |
| Hit area too small (non-button elements) | the performance summary lines on Home | | Not interactive. No change needed. |

None blocks a workflow: every flow test passed at the default size, and the AX5 audit found no missing labels or small controls. The items marked P2 are recorded in the tracker for after launch, unless the device walkthrough shows they affect use.

## Physical devices, TestFlight

Not run. See v1-device-test-report.md.
