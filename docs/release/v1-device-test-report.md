# Finance Sandbox 1.0: physical device test report

**Status: not run.** No physical iPhone or iPad, and no signed build, was available in the development environment. Every case below is **Blocked** until the owner installs a TestFlight build (v1-release-runbook.md, sections 3 to 5). Nothing on this page has been run on hardware, and no result is claimed. Simulator coverage of the same flows is listed in v1-qa-report.md.

## Devices

Record each device used (aim for at least one iPhone and one iPad, ideally one small iPhone):

| Device | iOS version | Build (version / number) | Tester | Date |
|---|---|---|---|---|
| | | | | |

## How to record a result

For each case, fill in Result (Pass / Fail), and for a failure, the defect, severity (P0 to P3) and evidence (a screenshot or screen recording file name). P0 and P1 failures block the release.

## LP-1 Saving and recovery

| ID | Steps | Expected | Result | Defect / severity / evidence |
|---|---|---|---|---|
| LP-1.1 | New Game, record 3 transactions (purchase, transfer, card payment), complete a lesson | Each change shows at once; Profile shows "Saved" | Blocked | |
| LP-1.2 | Swipe the app away in the app switcher right after a transaction, then reopen | Continue shows the profile; the transaction is there; balances unchanged | Blocked | |
| LP-1.3 | Restart the device, unlock, open the app | As LP-1.2 | Blocked | |
| LP-1.4 | After LP-1.3, lock the device for 1 minute, then open the app from a notification or Siri suggestion while still locked, if possible (files are readable after first unlock) | The app opens and the profile loads | Blocked | |
| LP-1.5 | Create a second profile, switch between the two | Each keeps its own data | Blocked | |
| LP-1.6 | Save a checkpoint, spend money, restore the checkpoint keeping current progress | Balances return; a "Before restoring" checkpoint exists | Blocked | |

## LP-2 Backup and restore

| ID | Steps | Expected | Result | Defect / severity / evidence |
|---|---|---|---|---|
| LP-2.1 | Back up this profile without a password, save to Files › On My iPhone | A `.fsbackup` file appears in Files | Blocked | |
| LP-2.2 | Back up with a password (8+ characters), save to iCloud Drive | File appears; it can't be read as text | Blocked | |
| LP-2.3 | Restore LP-2.2 with the wrong password | Clear error, nothing changed | Blocked | |
| LP-2.4 | Restore LP-2.2 with the right password as a new profile | A second profile with the same balances, lessons and checkpoints | Blocked | |
| LP-2.5 | Restore over the existing profile, keeping its progress as a checkpoint | Asked to confirm; profile replaced; checkpoint created | Blocked | |
| LP-2.6 | Move the backup to another device (AirDrop or iCloud Drive) and restore there | Restores with the same data | Blocked | |
| LP-2.7 | After each restore, open Money and Investing | No error banner (a failed ledger check is reported on open) | Blocked | |

## LP-3 Upgrade from one build to the next

| ID | Steps | Expected | Result | Defect / severity / evidence |
|---|---|---|---|---|
| LP-3.1 | Install TestFlight build N; create a profile; do transactions, a lesson, a trade, a goal, a job change; save a checkpoint; set Always Dark with Rose accent | | Blocked | |
| LP-3.2 | Export a backup of that profile | File saved | Blocked | |
| LP-3.3 | Install build N+1 over N from TestFlight (don't delete the app) | The profile, history, lessons, holdings, goal, job, checkpoint and appearance are all unchanged | Blocked | |
| LP-3.4 | Advance the clock 30 days in build N+1 | Payroll at the edited amount; no error | Blocked | |
| LP-3.5 | Earlier app (the Tauri build), only if it was ever installed on a device: install the native build over it with the same bundle ID | Its guest save becomes "My Financial Journey" | Blocked; not applicable if no earlier build was ever distributed | |

Migration from older save versions is covered by the package tests (fixtures in `apple/Tests`, see v1-qa-report.md).

## LP-4 Device backups

| ID | Steps | Expected | Result |
|---|---|---|---|
| LP-4.1 | Settings › [name] › iCloud › iCloud Backup › Back Up Now; erase a test device or restore the backup to another device; open Finance Sandbox | Profiles restored with the device backup | Blocked (optional; uses a spare device) |

The save files are in Application Support, which iOS includes in device backups. The app doesn't set the "exclude from backup" flag, and the app itself doesn't sync anything.

## LP-5 Offline (Airplane Mode)

| ID | Steps | Expected | Result | Defect / severity / evidence |
|---|---|---|---|---|
| LP-5.1 | Turn on Airplane Mode (Wi-Fi off), force-quit, open the app | Opens normally, no network prompt | Blocked | |
| LP-5.2 | New profile; a transaction; the First Paycheck challenge; buy then sell 0.01 SBXT; move the clock | All work | Blocked | |
| LP-5.3 | Force-quit and reopen, still offline | Everything from LP-5.2 is there | Blocked | |

## AX: accessibility on a device

| ID | Steps | Expected | Result |
|---|---|---|---|
| AX-1 | VoiceOver walkthrough of the 16 flows in the brief: first launch, onboarding, Home, navigation, account detail, transaction entry, investing discovery, asset detail, order ticket, review, confirmation (use the button below the swipe area), learning module, knowledge check, backup export, backup restore, settings and delete data | Every control is labelled and reachable; order is logical; charts are described; "simulated" is spoken with money; announcements only after success | Blocked |
| AX-2 | Settings › Accessibility › Display & Text Size › Larger Text at the largest size; repeat Home, a transaction, the order ticket, a lesson, Profile | No clipped money values, no overlapping text, every button reachable | Blocked (CI audits at AX5 on simulators: v1-qa-report.md) |
| AX-3 | Reduce Motion on; place an order, complete a lesson, change tabs | No sliding or bouncing; fades only | Blocked |
| AX-4 | Increase Contrast on, in light and dark | Borders and text clearly visible | Blocked |

## Sign-off

| Role | Name | Date | Builds tested |
|---|---|---|---|
| Tester | | | |
| Owner | | | |
