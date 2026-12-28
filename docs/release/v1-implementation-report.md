# Finance Sandbox 1.0: implementation report

This report covers what changed for v1, and why, on branch `claude/project-thread-vjlw1j` ([PR 14](https://github.com/jgabrielritter/FinanceSandbox/pull/14)), starting from `main` at `62f9a08`. Test evidence is in v1-qa-report.md. Status is in v1-release-tracker.md.

## Financial engine

**No financial rule, calculation or stored format changed.** The work added tests and two new, non-financial editing operations (goals and the job) that go through the existing save path.

- **FI-1, `RandomizedLedgerTests`.** A SplitMix64 generator with fixed seeds drives 10,000 sequences of 6 steps each. A step is a command, an exact retry, a conflicting retry under the same idempotency key, a reversal or a cancellation. Commands are deposits, transfers, purchases from cash or card, bills (immediate and scheduled), card and loan payments, and fees, with both valid and invalid amounts and accounts.
  - Checked after every step: `Ledger.reconcile`, the trial balance is zero, every transaction balances, cash posted and available never go negative, a card's balance plus pending charges stays within its limit, and loans stay ≥ 0.
  - Per command: a rejected command leaves the ledger byte-for-byte equal; a retry is reported as a duplicate and changes nothing; a card or loan payment never exceeds what was owed.
  - Two behaviors this surfaced, both intended by the existing engine and now documented in the test: issuer fees and interest on a card may exceed the limit (`checkFunds` exempts them), and reversing a paid card purchase can leave a credit balance, as a refund does.
  - Also: a 400-command history saved to SQLite, reopened and reconciled; `Cents.maxSafe` accepted, `maxSafe + 1` rejected, a fractional JSON amount rejected, and "12.0" decoding to 12.
- **FI-2, `CreditCardCycleTests`.** Steps the real `SimulationClock.advance` one day at a time from 1 Dec 2026 to 31 Dec 2027, with purchases on the 5th and 18th and six payment patterns (full, minimum, none, half, full but late, under the minimum). An independent model in the test computes statements, average-daily-balance interest (rounded half-even), minimums, due dates and late fees. Every day's balance, every charge, all 12 statements and their statuses must match it exactly, and posting is idempotent. Two deliberate mutations showed the test catches errors: changing the APR produced 331 failures, and changing the minimum produced 5.
- **FI-3.** `ConformanceTests.swift:94` compared a non-optional `SimDate` with nil because a string literal picked the non-failable initializer. The test now passes a `String` variable, so the failable initializer is tested as intended.

## Product changes

| Change | Files | Why and how |
|---|---|---|
| Keyboard Done button (UX-1) | `DesignSystem/Components/KeyboardDoneButton.swift`; applied in TransactionForm, OrderTicket, MoneyTransfer, target mix, budget line, onboarding, lessons, exercises, goals, job | Decimal pads have no return key. One `ToolbarItemGroup(placement: .keyboard)` per screen with a Done button (VoiceOver hint "Hides the keyboard"), plus interactive scroll-to-dismiss. No custom keyboard. |
| iPhone portrait only (UX-2) | `apple/project.yml` | iPhone landscape had never been laid out or tested, and the brief allows locking it. iPad keeps all four orientations and Split View (multiple scenes are still supported). |
| Below-zero net worth note (UX-3) | `ContentStandards.Simulation.negativeNetWorth`, `DashboardView` | Shown under the figure only while net worth is negative. The figure itself is unchanged. |
| Savings goals (P2) | `FinancePersistence/AppDocument+Goals.swift`, `FinanceDomain/.../FinancialSummary.swift` (public init), `AppModel`, `MoneyView`, `Features/Money/GoalEditorView.swift` | Create, edit and delete, up to 10 goals. A goal points at one of the learner's cash accounts, and progress is that account's posted balance, so there's no second balance to drift. Validated (name 1 to 40 characters, target from $0.01 to $10,000,000, an eligible open account, no past date), audited, and saved through the usual `AppModel.change` path. The setup's emergency-fund goal can be edited but not deleted. |
| Job and paycheck (P2) | `FinancePersistence/AppDocument+Employment.swift`, `Features/Money/EmploymentView.swift`, `MoneyView` | Edits the existing payroll `RecurringIncomeRule`: employer, take-home pay per paycheck (up to $100,000) and schedule (weekly, every two weeks, every four weeks). A change keeps the next payday where it is and applies from then on. Past paychecks are ledger transactions and aren't touched. Gross pay was left out because it needs the tax module (post-launch). |
| Ocean Blue on dark sheets (AX-3) | `FinancePresentation/Theme/AccentChoice.swift` | #0A84FF was 4.47:1 on the dark sheet layer, where it colors Save and Cancel text. Now #409CFF: 5.75:1 on sheets, 7.42:1 on black. |
| Version 1.0.0 (1) | `apple/project.yml` | DA-4 |

Accessibility identifiers were added for tests (`account.<id>`, `budget.<category>`, `budget.planned`, `transaction.kind/from/to`, `lesson.<id>`, `lesson.complete`, `money.budget`, `money.paycheck`, `goal.*`, `job.*`). They don't change what VoiceOver reads.

## Test-only hooks (Debug builds only)

UI tests already used `--ui-testing-library` (a scratch save folder). Two new hooks follow the same pattern and compile only under `#if DEBUG`. `verify-release.sh` checks that every `--ui-testing-` flag stays inside `#if DEBUG`.

- `--ui-testing-backup-folder <name>`: export writes the backup to a temporary folder, and Restore reads it back, instead of showing the system Files picker. The picker runs out of process and can't be driven reliably by XCUITest. The export screen, encryption, decryption, the restore choices and the restore itself still run for real. The Files picker is covered by device test LP-2.
- `--ui-testing-release-content`: hides the planned learning areas that Debug builds list, so App Store screenshots match a Release build.

The existing guard on importing the earlier app's save now reads its UI-test flag through a Debug-only property. Release behavior is unchanged.

## Testing and CI

- `UITests/WorkflowUITests.swift`: 8 end-to-end workflows (TP-2, plus goals and paycheck). Shared helpers moved to `UITests/UITestSupport.swift`.
- `UITests/AccessibilityAuditTests.swift`: `performAccessibilityAudit` on the five main screens at the default text size, at AX5 and in dark.
- `UITests/AppStoreScreenshotTests.swift`: seven screens in light and dark.
- `.github/workflows/apple-native.yml`:
  - iOS 18 job: adds a compact iPhone run and keeps the iPhone 16 Plus and iPad runs.
  - New `ios26-ui` job on macos-26 / Xcode 26: full UI suite on a 6.9-inch iPhone, workflows, audit and screenshots on a 13-inch iPad, a 9:41 status bar, and full-resolution PNGs in the `app-store-screenshots` artifact.
  - `release-sdk` job: adds `xcodebuild analyze` and fails on any finding or warning.
- `.github/workflows/ci.yml`: new `apple-release-checks` job runs `verify-release.sh --quick` on Linux.
- `scripts/apple/`: `verify-release.sh`, `build-release.sh`, `archive-release.sh`, `export-ipa.sh`. They contain no credentials. The team ID comes from the environment or the ignored `Local.xcconfig`. Export doesn't upload unless `--upload` is given.

## Security review (SP-5)

| Area | Finding |
|---|---|
| SQLite storage | One database per profile in Application Support, WAL with `synchronous=FULL`. Each profile is reconciled when opened; a recovery copy is taken on open; checkpoints are separate files. |
| File protection | The library and profile folders are set to `completeUntilFirstUserAuthentication`, which new files, including the WAL and checkpoints, inherit. A stricter `complete` class would break background saves after locking. Acceptable for fictional data. |
| Backup encryption | AES-256-GCM (CryptoKit) with a random salt and nonce per file; key from PBKDF2-HMAC-SHA256 at 600,000 iterations (CommonCrypto); the authentication tag is verified before anything is read. A wrong password gives a clear error and changes nothing (BackupTests). |
| Passwords | Entered in `SecureField`, kept only in view state during export or import, never stored or logged. Minimum length is 8 characters, with confirmation. No Keychain, since there's no secret to keep. |
| Temporary files | Restore and recovery build the incoming database as a temporary file in the profile's own protected folder, verify it, swap it in with an atomic `rename`, and delete the temporary file afterwards. Exports go through the system file exporter. The test hooks are Debug only. |
| Logs | No `print`, `os_log` or `Logger` calls in app or package sources. |
| Error messages | Domain errors describe the problem in plain language without file paths or data. Storage errors show the system description only when a store can't be opened. |
| Exported data | Fictional data and profile names. The user is told plainly when a backup won't be encrypted. |
| Deletion | Delete profile (its save, recovery copy and checkpoints) and Delete all data on this device, both behind confirmation. |
| Migrations | Unchanged. Schema migrations run forward only and are tested with fixtures. A damaged save is replaced from the recovery copy only when the learner chooses it, and only after the copy passes verification. |
| Network | None. Checked by `verify-release.sh` on every pull request. |

No P0 or P1 security findings.

## Documentation

New: v1-release-tracker.md, v1-implementation-report.md (this file), v1-qa-report.md, v1-device-test-report.md, v1-app-store-metadata.md, v1-app-review-notes.md, v1-release-runbook.md, and `docs/site/` (privacy policy, support page, index). The root README was rewritten for the native app; the old README moved to `docs/legacy/` with a legacy note. Older release plans and the Render deploy guide carry a superseded or legacy banner. They weren't otherwise edited.
