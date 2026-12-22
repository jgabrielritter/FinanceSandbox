# Native Apple app: testing plan

## Layers

| Layer | Tool | Runs on | Status |
|---|---|---|---|
| Financial conformance (Swift = TS) | Swift Testing, vectors from `src/domain/testing/swiftVectors.test.ts` | Linux or Mac, `swift test` | Running, passing |
| Vector freshness | Vitest (`npm test`) | Node | Running, passing |
| Domain properties (2,000 random commands keep the ledger balanced and reconciled; scope isolation; reversal) | Swift Testing | Linux or Mac | Running, passing |
| Persistence (atomic writes, backups, schema upgrades, previous-app import, newer-schema refusal) | Swift Testing + TS fixtures | Linux or Mac | Running, passing |
| Networking and sync (error classification, outbox, retry, conflict, unknown command) | Swift Testing with a fake server | Linux or Mac | Running, passing |
| Keychain session store | Swift Testing | Mac/iOS only (Security framework) | Written, not run |
| UI smoke tests (launch, every section, amount validation, launch time) | XCUITest | iOS Simulator, Mac | Written, not run |
| Manual device matrix | people | devices | Not started |
| Server end to end (sign-in, sync) | XCUITest + staging server | needs a deployed server | Blocked on hosting |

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
| One physical iPhone and one physical iPad | | Keychain, file protection, previous-app import, haptics | No |

No physical device has been tested. Do not claim device validation until one has.

## Manual checks per release candidate

- Fresh install, guest start: overview shows the seed profile with "Simulated" on every balance.
- Purchase, deposit, transfer, bill (now and scheduled), card payment, loan payment; reverse one;
  cancel a scheduled bill. Balances match the React app given the same steps.
- Move the clock on a banking-only state: statements, interest and late fees match the React app.
- Export, delete the app, reinstall, import: identical state.
- Update over the Tauri build on a device with guest data: data imported, backup kept.
- VoiceOver reads amounts as money ("minus 12 dollars and 50 cents, simulated").
- Largest Dynamic Type size: no clipped amounts; dark mode; reduce motion.
- Airplane mode: guest mode works; no crash on network calls.
