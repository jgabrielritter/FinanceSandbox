# Finance Sandbox 1.0: release tracker

The master list for v1. Statuses: Not Started, In Progress, Blocked, Implemented, Verified, Owner Action Required, Deferred to Post-Launch. **Verified** means a command or CI run passed, as recorded in the Result column. **Implemented** means the code is in, but the evidence still depends on a run that hasn't happened.

Baseline (Phase 0): `main` at `62f9a08` (PR 13 merged), clean tree. `swift test`: 155 tests in 39 suites passed, with 2 warnings at `ConformanceTests.swift:94`. Last CI on the same tree, [run 51855667332](https://github.com/jgabrielritter/FinanceSandbox/actions/runs/51855667332): iOS Simulator, macOS and Release builds passed; 15 UI tests on iPhone 16 Plus and 15 on iPad, all passed. Work branch: `claude/project-thread-vjlw1j`, [PR 14](https://github.com/jgabrielritter/FinanceSandbox/pull/14).

Owners: **Dev** = developer, **PO** = product owner, **AAO** = Apple account owner.

## Phase 1: Financial integrity

| ID | Task | Pri | Owner | Status | Depends | Files | Verification | Result | Blockers |
|---|---|---|---|---|---|---|---|---|---|
| FI-1 | 10,000 seeded random command sequences: invariants, retries, rejects, reversals | P2 | Dev | Verified | | `apple/Tests/FinanceStoreTests/RandomizedLedgerTests.swift` | `swift test --filter RandomizedLedgerTests` | Pass: 10,000 sequences × 6 steps, plus a 400-command save/reload test and money edge cases | |
| FI-2 | 13-month credit card cycle against an independent model | P2 | Dev | Verified | | `apple/Tests/FinanceStoreTests/CreditCardCycleTests.swift` | `swift test --filter CreditCardCycleTests` | Pass. Mutation checks: changing the APR caused 331 failures; changing the minimum caused 5 | |
| FI-3 | Fix the leap-day test warnings | P2 | Dev | Verified | | `apple/Tests/ConformanceTests/ConformanceTests.swift` | `swift build --build-tests` | 0 warnings | |
| FI-4 | Max safe amounts, overflow, fractional-cent rejection, save/reload integrity | P2 | Dev | Verified | | `RandomizedLedgerTests.swift` (`amountEdges`, `longSequenceSurvivesSaveAndReload`) | `swift test` | Pass | |

No financial rule was changed. All existing conformance suites pass.

## Phase 2: User-facing gaps

| ID | Task | Pri | Owner | Status | Depends | Files | Verification | Result | Blockers |
|---|---|---|---|---|---|---|---|---|---|
| UX-1 | Done button above number pads, drag to dismiss, on every money form | P1 | Dev | Verified (simulator) | CI | `DesignSystem/Components/KeyboardDoneButton.swift`, 10 screens | UI tests tap `keyboard.done` (budget, card payment, checkpoint) | Passed in CI: run 51919530717 (iOS 18.5 iPhone, iPad and compact) | Device check AX-1 |
| UX-2 | Small screens and landscape: iPhone locked to portrait, iPad keeps every orientation | P1 | Dev | Implemented | CI | `apple/project.yml`, CI compact run | `verify-release.sh` orientation check; compact iPhone UI run | Repository check passes; compact run waiting on CI | Split View on a device |
| UX-3 | Explain the below-zero starting net worth on Home | P1 | Dev | Implemented | | `ContentStandards.swift`, `DashboardView.swift` | App Store screenshot 01 shows it | Passed in CI: run 51919530717 (iOS 18.5 iPhone, iPad and compact) | |
| P2-G | Savings goals: create, edit, delete; progress from the ledger | P2 | Dev | Verified (logic) / Implemented (UI) | | `AppDocument+Goals.swift`, `GoalEditorView.swift`, `MoneyView.swift`, `AppModel.swift` | `swift test --filter SavingsGoalTests`; UI `testSavingsGoalCanBeAddedEditedAndDeleted` | 4 package tests pass; UI waiting on CI | |
| P2-E | Job and paycheck: employer, take-home pay, schedule; future paydays only | P2 | Dev | Verified (logic) / Implemented (UI) | | `AppDocument+Employment.swift`, `EmploymentView.swift` | `swift test --filter EmploymentTests`; UI `testPaycheckChangeShowsOnMoney` | 5 package tests pass; UI waiting on CI | |

## Phase 3: Accessibility

| ID | Task | Pri | Owner | Status | Depends | Files | Verification | Result | Blockers |
|---|---|---|---|---|---|---|---|---|---|
| AX-1 | VoiceOver walkthrough of 16 flows | P1 | Dev / PO | Blocked | Device, TestFlight | v1-device-test-report.md (AX-1) | On a device | Not run | No physical device |
| AX-1a | Automated accessibility audit of main screens (labels, hit areas, traits, contrast) | P1 | Dev | Implemented | CI | `UITests/AccessibilityAuditTests.swift` | CI UI runs | Passed in CI: run 51919530717 (iOS 18.5 iPhone, iPad and compact) | |
| AX-2 | Dynamic Type up to AX5 | P1 | Dev | Implemented (automated) / Blocked (device) | CI, device | `AccessibilityAuditTests` at AX5 | CI; device AX-2 | Passed in CI: run 51919530717 (iOS 18.5 iPhone, iPad and compact) | Device |
| AX-3 | Contrast for 7 accents in light and dark | P2 | Dev | Verified | | `AccentChoice.swift` (Ocean Blue dark changed to #409CFF), `ThemeTests.swift` | `swift test --filter ThemeTests` | Pass; table in v1-qa-report.md | |
| AX-4 | Reduce Motion intact | P1 | Dev | Verified (code) / Blocked (device) | | Motion system unchanged; new UI uses no animation | `swift test` (FinancePresentation motion tests) | Pass | Device AX-3 |

## Phase 4: Automated testing and CI

| ID | Task | Pri | Owner | Status | Depends | Files | Verification | Result | Blockers |
|---|---|---|---|---|---|---|---|---|---|
| TP-1 | UI tests on iOS 18 and iOS 26 | P1 | Dev | Verified (iOS 18) / Blocked (iOS 26 on the final head: no runner) | CI | `.github/workflows/apple-native.yml` (job `ios26-ui`) | PR 14 CI | Passed in CI: run 51919530717 (iOS 18.5 iPhone, iPad and compact) | |
| TP-2 | UI tests: budget, card payment, buy then sell, lesson + relaunch, backup export/import, checkpoint save/restore, goals, paycheck | P1 | Dev | Verified | CI | `UITests/WorkflowUITests.swift`, `UITestSupport.swift` | PR 14 CI | Passed in CI: run 51919530717 (iOS 18.5 iPhone, iPad and compact) | Backup uses a Debug-only folder instead of the Files picker (Files is covered by the device test LP-2) |
| TP-3 | Compact iPhone run | P1 | Dev | Verified | CI | `apple-native.yml` compact step | PR 14 CI | Passed in CI: run 51919530717 (iOS 18.5 iPhone, iPad and compact) | |
| TP-4 | `xcodebuild analyze` | P1 | Dev | Verified (0 findings) | CI | `apple-native.yml` release-sdk | PR 14 CI | Passed in CI: run 51919530717 (iOS 18.5 iPhone, iPad and compact) | |
| TP-5 | Release validation script with a non-zero exit | P1 | Dev | Verified (Linux part) | | `scripts/apple/verify-release.sh`, `ci.yml` | `scripts/apple/verify-release.sh --quick` | 12 of 12 pass; the full run with swift test passes on Linux; Xcode steps run in CI | |

## Phase 5: Devices

| ID | Task | Pri | Owner | Status | Depends | Result | Blockers |
|---|---|---|---|---|---|---|---|
| LP-1 | Saves and recovery on a device | P1 | PO | Blocked | TestFlight | Procedure ready (v1-device-test-report.md) | Signed build, device |
| LP-2 | Backup and restore through Files | P1 | PO | Blocked | TestFlight | Procedure ready | Same |
| LP-3 | Upgrade build N to N+1 | P1 | PO | Blocked | Two TestFlight builds | Procedure ready | Same |
| LP-4 | Device backup behavior documented | P2 | Dev | Verified | | Data in Application Support, not excluded from backup; stated in the privacy policy, support page and README | |
| LP-5 | Offline | P1 | PO | Blocked | TestFlight | No networking code (checked in CI) | Device run |

## Phase 6: Privacy and security

| ID | Task | Pri | Owner | Status | Files | Result | Blockers |
|---|---|---|---|---|---|---|---|
| SP-1 | Privacy policy | P1 | Dev / PO | Implemented | `docs/site/privacy.html` | Written from the code | O-10 hosting; contact email |
| SP-2 | Support page | P1 | Dev / PO | Implemented | `docs/site/support.html`, `index.html` | Written | O-10 hosting; contact email |
| SP-3 | Privacy manifest review | P1 | Dev | Verified | `PrivacyInfo.xcprivacy` | No tracking or collection; UserDefaults CA92.1 is the only required-reason API (no file timestamp, boot time or disk space APIs found); checked by `verify-release.sh` | |
| SP-4 | App Privacy answer | P1 | Dev / AAO | Implemented | v1-release-runbook.md §8 | "Data Not Collected" recommended | Owner enters it |
| SP-5 | Security review | P1 | Dev | Verified | v1-implementation-report.md | No findings at P0 or P1 | |

## Phase 7: Documentation and hygiene

| ID | Task | Pri | Owner | Status | Files | Result |
|---|---|---|---|---|---|---|
| AS-5 | Root README for the native app | P1 | Dev | Implemented | `README.md`, `apple/README.md` | Done; old README kept at `docs/legacy/` |
| DOC-1 | One authoritative release procedure | P1 | Dev | Implemented | `v1-release-runbook.md`; older plans marked superseded | Done |
| CI-1 | CI responsibilities reviewed | P2 | Dev | Verified | | The legacy web, server and Tauri jobs in `ci.yml` still guard the TypeScript engine that produces the Swift conformance vectors, so they stay. The Apple job runs only for `apple/**` changes. |

## Phase 8: Identity and signing

| ID | Task | Pri | Owner | Status | Result / blocker |
|---|---|---|---|---|---|
| DA-1 | Apple Developer membership and team ID | P1 | AAO | Owner Action Required | Runbook O-1, O-2 |
| DA-2 | Final bundle ID | P1 | PO | Owner Action Required | Placeholder `com.financesandbox.FinanceSandbox`; runbook O-3 |
| DA-3 | App Store Connect record (name, SKU FINSANDBOX-IOS-1) | P1 | AAO | Owner Action Required | Runbook O-4, O-5 |
| DA-4 | Version 1.0.0, build 1 | P1 | Dev / PO | Implemented | `apple/project.yml`; owner to approve the scheme |
| DA-5 | Signing through the ignored Local.xcconfig, automatic signing | P1 | Dev / AAO | Implemented / Owner Action Required | `archive-release.sh`; needs the team ID |
| DA-6 | Mac decision | P2 | PO | Owner Action Required | Recommendation: iPhone and iPad first, Mac later |
| DA-7 | Export compliance | P1 | PO | Owner Action Required | Analysis in runbook §7; `ITSAppUsesNonExemptEncryption = false` declared |
| DA-8 | Age rating | P1 | PO | Owner Action Required | Proposed 4+, runbook §6 |

## Phase 9: Listing

| ID | Task | Pri | Owner | Status | Files | Result / blocker |
|---|---|---|---|---|---|---|
| AS-1 | iPhone 6.9-inch screenshots (1320 × 2868) | P1 | Dev | Verified (run 51898866613) | `UITests/AppStoreScreenshotTests.swift`, CI `ios26-ui` | Passed in CI: run 51919530717 (iOS 18.5 iPhone, iPad and compact) |
| AS-2 | iPad 13-inch screenshots (2064 × 2752) | P1 | Dev | Verified (run 51898866613) | same | Passed in CI: run 51919530717 (iOS 18.5 iPhone, iPad and compact) |
| AS-3 | Metadata | P1 | Dev / PO | Implemented | v1-app-store-metadata.md | Owner approval; URLs |
| AS-4 | Review notes | P1 | Dev / PO | Implemented | v1-app-review-notes.md | Owner approval; contact |
| AS-6 | 3.2.1(viii) explanation and reply | P1 | Dev | Implemented | v1-app-review-notes.md | |

## Phases 10 and 11: Archive, TestFlight, submission

| ID | Task | Pri | Owner | Status | Blocker |
|---|---|---|---|---|---|
| TF-1 | Signed archive and IPA | P1 | AAO | Blocked | DA-1, DA-2, DA-3 |
| TF-2 | TestFlight upload and internal install | P1 | AAO | Blocked | TF-1 |
| TF-3 | Internal TestFlight pass on 2 or more devices | P1 | PO | Blocked | TF-2 |
| TF-4 | Fix findings | P1 | Dev | Not Started | TF-3 |
| SUB-1 | Submit for review | P1 | PO | Owner Action Required | Explicit owner authorization; everything above |

## Deferred to post-launch

| ID | Item | Reason |
|---|---|---|
| PL-1 | Taxes module | Out of v1 scope |
| PL-2 | Dedicated cash withdrawal action | P3 in the brief. A purchase from cash or a transfer covers it. |
| PL-3 | Activity search and analytics | P3 |
| PL-4 | Mac App Store release | Needs testing on a Mac and its own screenshots |
| PL-5 | iPhone landscape layouts | Locked to portrait for v1 |
| PL-7 | Accessibility audit P2 items: let truncated single-line labels wrap; move the remaining fixed font sizes to text styles | Recorded in v1-qa-report.md; no workflow is blocked |
| PL-6 | Gross salary and deductions in the job screen | v1 edits take-home pay, which is what payroll posts. Gross pay needs the tax module. |


## Enhancement release (PRs 17 and 18)

The App Store release waits for this work (Gabriel, December 2026). Evidence is in
`docs/roadmap/finance-sandbox-final-implementation-report.md`.

| ID | Task | Owner | Status | Verification | Result |
|---|---|---|---|---|---|
| EN-1 | Planning engine, 14 calculators, what-if models, scenarios, health score | Dev | Verified | Linux `swift test`; UI tests in PR 17 and 18 CI | PR 17 merged with every check green |
| EN-2 | Learning paths, life events, analytics, CD and market history | Dev | Implemented | PR 18 CI | Linux suite passes; macOS run in progress |
| EN-3 | App Store screenshots 08 (scenario) and 09 (market history) | Dev | Implemented | `AppStoreScreenshotTests` in the iOS 26 job | Waiting on CI |
| EN-4 | Listing copy and review notes updated for the new features | Dev / PO | Owner Action Required | Owner reads v1-app-store-metadata.md and v1-app-review-notes.md | Drafted |
| EN-5 | Confirm shipping Shiller's historical S&P 500 data | PO | Verified | Owner decision | Gabriel approved shipping it (1 January 2027) |
| EN-6 | Privacy: still no network, no data collected | Dev | Verified | `scripts/apple/verify-release.sh` in CI | Passes on PR 18; AI assistant left out by the owner's decision |
| EN-7 | Device walkthrough of the new screens (VoiceOver, Dynamic Type) | Dev / PO | Blocked | On a device | No physical device in CI |
