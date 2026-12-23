# Native Apple app: testing plan

## Layers

| Layer | Tool | Runs on | Status |
|---|---|---|---|
| Financial conformance (Swift = TS) | Swift Testing, vectors from `src/domain/testing/swiftVectors.test.ts` | Linux or Mac, `swift test` | Running, passing |
| Vector freshness | Vitest (`npm test`) | Node | Running, passing |
| Domain properties (2,000 random commands keep the ledger balanced and reconciled; scope isolation; reversal) | Swift Testing | Linux or Mac | Running, passing |
| Document persistence (schema upgrades, legacy import, newer-schema refusal) | Swift Testing + TS fixtures | Linux or Mac | Running, passing |
| Local store: profiles, SQLite ledger constraints, atomic saves, interrupted writes, isolation, checkpoints, recovery, encrypted backups | Swift Testing ([persistence-and-recovery-test-plan.md](persistence-and-recovery-test-plan.md)) | Linux or Mac | Running, passing |
| UI flows (start screen, New Game, relaunch and Continue, checkpoint, every section, amount validation, launch time) on a scratch library | XCUITest | iOS Simulator, Mac | Written, not run |
| Manual device matrix | people | devices | Not started |

## Commands

```sh
cd apple && swift test                                        # package tests
WRITE_SWIFT_VECTORS=1 npx vitest run src/domain/testing/swiftVectors.test.ts   # regenerate vectors
npx vitest run src/domain/testing/swiftVectors.test.ts        # check vectors are current
cd apple && xcodegen && xcodebuild test -scheme FinanceSandbox \
  -destination 'platform=iOS Simulator,name=iPhone 16'        # Mac only
xcodebuild test -scheme FinanceSandbox -destination 'platform=macOS'
```

## Device matrix (none tested yet)

| Device | Size class | Why | Tested |
|---|---|---|---|
| iPhone SE (3rd gen) simulator | compact | smallest screen, Touch ID era | No |
| iPhone 16 simulator | compact | default | No |
| iPhone 16 Pro Max simulator | compact / regular landscape | largest phone, landscape sidebar | No |
| iPad mini simulator | regular, compact in split view | split view and Slide Over | No |
| iPad Pro 13" simulator | regular | keyboard, pointer, Stage Manager | No |
| Mac (Apple silicon), macOS 15 | regular | windows, menus, sandbox, file panels | No |
| One physical iPhone and one physical iPad | | file protection, previous-app import, airplane mode, haptics | No |

No physical device has been tested. Do not claim device validation until one has.

## Manual checks per release candidate

- Fresh install: start screen shows New Game and Settings only. New Game shows the seed profile with "Simulated" on every balance.
- Quit and relaunch: Continue opens the same state. Two profiles stay separate.
- Checkpoint create/restore; backup with password, restore on another device as a new profile.
- Purchase, deposit, transfer, bill (now and scheduled), card payment, loan payment; reverse one;
  cancel a scheduled bill. Balances match the React app given the same steps.
- Move the clock on a banking-only state: statements, interest and late fees match the React app.
- Back up, delete the app, reinstall, restore: identical state.
- Update over the Tauri build on a device with guest data: data imported, backup kept.
- VoiceOver reads amounts as money ("minus 12 dollars and 50 cents, simulated").
- Largest Dynamic Type size: no clipped amounts; dark mode; reduce motion.
- Airplane mode: every flow above works (the app has no network access at all).
