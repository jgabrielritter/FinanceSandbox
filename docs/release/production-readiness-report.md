# Finance Sandbox: production readiness report

Date: 25 December 2026. Scope: the native SwiftUI app in `apple/` at `main` a3295e2 (PRs 9, 11 and 12
merged), plus the changes on branch `claude/project-thread-vjlw1j`.

**Release recommendation: Internal Testing Ready (pending one signed build).** The engine, saves and
screens are in good shape and verified on simulators. Nothing has run on a physical device, nothing
has been signed, and no TestFlight build exists, because the Apple Developer account, team and final
bundle ID have not been provided. The app cannot be called TestFlight Ready or App Store Submission
Ready until those exist and the device checks in section 8 pass.

## 1. How this was checked

| Check | Result |
|---|---|
| `swift test` in `apple/` (Swift 6.2.3, Linux) | **155 tests in 39 suites pass** (152 before this work, 3 added) |
| Native Apple app workflow, PR 11 head 4d56799 (macos-15, Xcode 16) | iOS Simulator and macOS compile; 16 UI tests pass on iPhone 16 Plus and iPad (10th gen) |
| Same workflow on PR 12 head 99f729a | was still running when this report was written |
| Release build with Xcode 26 / iOS 26 SDK | **never run before**; new CI job added on this branch (section 7) |
| Source read | ledger, transaction processor, money, holdings, orders, portfolio, profile database, SQLite layer, backups, AppModel, privacy manifest, Info.plist settings, asset catalog, Learn, Settings, content standards |
| Device, TestFlight, signing | not possible here: no Apple account, no Mac, no device |

## 2. Feature classification

1 = complete and verified, 2 = implemented, needs testing, 3 = partial, 4 = not implemented, 5 = blocked externally.

| Area | Status | Evidence |
|---|---|---|
| Native Swift/SwiftUI app | 1 | `apple/App`, compiles in CI; no web view in the native target |
| Double-entry ledger, integer cents | 1 | `Ledger.validate` (balanced, positive whole cents, open accounts), `Cents` is `Int`; reconciliation tests; conformance vectors vs the TypeScript engine |
| Atomic posting, failed transactions change nothing | 1 | ledger is a value type; `refusedOrdersChangeNothing`, new overdraft test |
| Idempotency / double-tap | 1 | fingerprinted idempotency keys; new banking retry test |
| Reversals keep history | 1 | `Ledger.nonReversibleTypes`, reversal posts opposite entries, DB triggers forbid edits/deletes of posted rows |
| Banking (deposit, withdraw, transfer, bills, scheduled) | 1 | engine + UI tests (`testRecordingAPurchaseNeedsAValidAmount`) |
| Income, payroll, clock | 2 | engine tested; UI only covered by "every section opens" |
| Credit card statements, interest, minimum, utilization | 2 | `CardStatements`, Card Paydown conformance; no UI test |
| Budgeting | 2 | engine tested; UI not covered by UI tests |
| Savings goals, net worth | 2 | `FinancialSummary`; UI not covered |
| Investing: orders, holdings, cost basis, realized vs unrealized | 1 | conformance vectors; new investment workflow test checks realized and unrealized separately after a relaunch |
| Discover, search, watchlist, trade ticket, swipe confirm | 2 | `FinancePresentation` tests; ticket validation UI test; no buy-then-sell UI test |
| Lessons (15), exercises (3), progress, drafts | 1 | conformance vectors; `progressSurvivesSavingAndReopeningAProfile` |
| Planned divisions shown in Learn | 1 | hidden in Release builds, still in Debug builds (see H1) |
| Local saves (SQLite per profile, WAL, synchronous FULL) | 1 | `ProfileDatabase`, `PersistenceEdgeTests` (uncommitted write leaves save intact, newer-version save refused) |
| Relaunch recovery | 1 | UI test `testProfileIsStillThereAfterRelaunch`; new workflow tests reopen and compare |
| Schema migrations | 1 | `DocumentMigrations`, saved-document upgrade vectors |
| Checkpoints, backup and restore, encryption | 1 | `BackupTests` (AES-256-GCM, PBKDF2 600k), restore as new or replace with confirmation |
| File protection | 2 | `completeUntilFirstUserAuthentication` on the save folders; not checked on a device |
| Keychain | n/a | no stored secrets: backup passwords are typed each time and never kept. Correct for this design |
| Light, dark, Market Adaptive, accents (#00C805 default) | 1 | `ThemeTokens` tests; dark-mode UI test and screenshots |
| Motion system, Reduce Motion, haptics | 2 | PR 12; iPad UI test result pending |
| Accessibility | 2 | 57 accessibility modifiers, Dynamic Type badges, Increase Contrast palette; no VoiceOver audit on a device |
| iPad layouts | 2 | iPad UI tests and screenshots; `NavigationSplitView` / size class used in 3 places |
| No network, no account | 1 | no `URLSession`, no network entitlement, `FinanceNetworking` removed |
| App icon | 4 → fixed on branch | asset catalog had no images |
| Privacy manifest | 3 → fixed on branch | `UserDefaults` used but not declared |
| Release build on Xcode 26 | 4 → CI job added | required for upload since 28 April 2026 |
| Signing, bundle ID, team, TestFlight | 5 | needs Gabriel's Apple Developer account |
| Privacy policy and support URLs | 4 | text exists in docs; nothing is published at a URL |
| App Store screenshots and metadata | 3 | simulator screenshots in project files; metadata not written |

## 3. Defects and risks found

### Fixed on this branch

1. **Saves slowed down as history grew (High, performance).** Every save encoded the whole document,
   ledger history included, then threw the ledger part away. With about 650 transactions one save took
   about 0.35 s on Linux and kept growing. Saves run on the main actor after each tap, so a few months
   of play would have made every action stutter. Now 31 saves of a 600-transaction history take 0.7 s
   instead of 10.3 s. Stored format unchanged; all 155 tests pass.
2. **No app icon (Release Blocker).** Upload validation rejects a build without one. Added the
   established Finance Sandbox "S" mark from `src-tauri/icons/source.svg`.
3. **Privacy manifest wrong about UserDefaults (Release Blocker).** Theme preferences live in
   `UserDefaults`, which is a required-reason API. Declared with reason `CA92.1`; privacy doc updated.
4. **No build with the SDK App Store Connect accepts (Release Blocker until it passes).** CI only used
   Xcode 16. Added a Release build job on Xcode 26 that also checks the bundle's icon, manifest and
   version keys.

### Open

| Id | Priority | Item | Why | Needs |
|---|---|---|---|---|
| B1 | Release Blocker | Apple Developer account, team ID, final bundle ID | Signing, App Store Connect record, TestFlight | Gabriel |
| B2 | Release Blocker | First signed archive and TestFlight internal build | Only proof the shipped binary installs and runs | B1, then about 1 hour |
| B3 | Release Blocker | Privacy policy URL and support URL | Required fields in App Store Connect | A static page (GitHub Pages works; not a runtime dependency); about 1 hour once the host is chosen |
| B4 | Release Blocker | Xcode 26 Release job passing | Upload requirement | Result of the new CI job; fix any Swift 6.2 errors it reports |
| B5 | Release Blocker | Export compliance answer | `ITSAppUsesNonExemptEncryption = false` while backups use AES-GCM via CryptoKit. Apple treats OS-provided encryption as typically exempt, but an annual self-classification report may apply | Gabriel to confirm in App Store Connect |
| B6 | Release Blocker | Age rating questionnaire and audience | The new age-rating questions are mandatory; audience policy doc is still a decision | Gabriel |
| H1 | Done on branch | "Coming in later phases" divisions, "Not built yet" pages and planned modules (such as Taxes) | App Review 2.1 flags placeholder content | Hidden in Release builds only (`showsPlannedContent` in `LearnView.swift`); still listed in Debug builds and kept in the catalogue. Set the flag to `true` to show them again |
| H2 | High | Device test pass: airplane mode, kill and relaunch mid-save, low storage, upgrade from a TestFlight build | Simulator runs cannot prove these | B2 |
| H3 | High | VoiceOver and Dynamic Type (AX5) walkthrough of trade ticket and swipe confirm | Accessible transaction confirmation is an acceptance criterion | A device or simulator session with a Mac |
| H4 | High | UI tests for budgeting, credit payment, backup export/import, lesson completion across relaunch, buy then sell | Spec's UI workflows; engine is covered, screens are not | About a day, runs on the existing CI |
| H5 | High | App Store metadata, screenshots at required sizes, keywords, description with the simulation disclaimers | Submission fields | About half a day once B4 passes; screenshots from the real build only |
| H6 | High | README and older docs describe the server, accounts and React as the shipping app | Documentation must match the product | About half a day |
| P1 | Post-Launch | Opening a large profile takes about 0.6 s (JSON decode of every row) | Acceptable now; grows with history | Profile and optimise `ProfileDatabase.load` |
| P2 | Post-Launch | Legacy React, Tauri and server code still in the repo | Not part of the iOS app; still used by Windows | Retire per `docs/migration/legacy-account-architecture-retirement.md` |
| P3 | Post-Launch | Mac target | Builds in CI, but App Store Mac release needs its own review and screenshots | Decide whether to ship Mac at launch |

## 4. Financial integrity

The ledger is the authoritative source: balances come from a projection that `Ledger.reconcile`
recomputes from raw entries, and the database rejects any edit or delete of posted transactions,
entries or idempotency records. Amounts are integer cents with overflow trapping. Every financial
command is all-or-nothing because the engine returns a new value or an error. Covered by tests:
normal transactions, insufficient funds, invalid amounts, duplicate requests, reversals, rounding
(half-even, matched to the TypeScript engine), large balances (JavaScript safe-integer bound),
successive transactions (600-transaction history) and an interrupted write. No financial-corruption
or data-loss defect is known.

## 5. Recommended sequence

1. Merge this branch once the Xcode 26 job is green (fixes B4 or shows what to fix).
2. Gabriel: Apple Developer account, team ID, bundle ID, export-compliance and age answers (B1, B5, B6).
3. Publish privacy policy and support pages (B3).
4. Signed archive and TestFlight internal build; device pass (B2, H2, H3).
5. UI test gaps and documentation (H4, H6) in parallel with step 4.
6. Metadata and screenshots from the TestFlight build (H5), then submission.
