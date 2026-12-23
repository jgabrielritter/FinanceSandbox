# Finance Sandbox for iPhone, iPad and Mac (native Swift)

This folder is the native SwiftUI client that is replacing the React/Tauri client on Apple
platforms. It is local-only: no account, no server, no network access. Each learner plays a local
player profile with automatic saves, checkpoints and encrypted backup files. It is a migration in
progress: read
[`docs/testing/migration-validation-report.md`](../docs/testing/migration-validation-report.md)
for what is ported and what is not, and
[`docs/migration/swift-local-first-architecture.md`](../docs/migration/swift-local-first-architecture.md)
for the design. Until it reaches parity, the React/Tauri app in the
repository root remains the shipping app.

```
apple/
  Package.swift            FinanceSandboxKit: the domain, persistence and store modules
  Sources/FinanceDomain     money, dates, ledger, cards, loans, paycheck, budget, summary, clock, markets, investing
  Sources/FinancePersistence  app document, schema migrations, legacy import/export
  Sources/FinanceStore      player profiles, SQLite save per profile, checkpoints, recovery, encrypted backups
  Sources/CSQLite           the system SQLite library (libsqlite3-dev on Linux)
  Tests/                    Swift Testing suites, including conformance against the TS engine
  project.yml              XcodeGen definition of the app (iOS + macOS, one target)
  App/                     SwiftUI app sources, assets, Info/entitlements/xcconfig
  UITests/                 XCUITest smoke tests
```

## Run the tests (any machine with Swift 6, including Linux)

```sh
cd apple
swift test        # on Linux, install libsqlite3-dev first
```

The conformance suites replay vectors produced by the TypeScript engine
(`src/domain/testing/swiftVectors.test.ts`). After changing any financial rule in TypeScript,
regenerate them from the repository root and commit the result:

```sh
WRITE_SWIFT_VECTORS=1 npx vitest run src/domain/testing/swiftVectors.test.ts
```

Without the variable that test fails when the committed vectors are stale, so the two engines
cannot drift silently.

## Build the app (a Mac with Xcode 16 or later; Xcode 26 to upload to App Store Connect)

```sh
brew install xcodegen
cd apple
xcodegen                 # writes FinanceSandbox.xcodeproj (not committed)
open FinanceSandbox.xcodeproj
```

Choose the FinanceSandbox scheme and an iPhone, iPad or "My Mac" destination. To sign for a
device, put your team in `App/Config/Local.xcconfig` (ignored by git):

```
FS_DEVELOPMENT_TEAM = ABCDE12345
```

The bundle identifier is a placeholder (`FS_BUNDLE_ID` in `App/Config/Shared.xcconfig`). Do not
change it without reading `docs/migration/local-player-data-migration.md`: keeping the Tauri
app's identifier is what lets the update keep existing learners' data.
