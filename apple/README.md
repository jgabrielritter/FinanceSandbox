# Finance Sandbox for iPhone, iPad and Mac (native Swift)

This folder is the native SwiftUI client that is replacing the React/Tauri client on Apple
platforms. It is a migration in progress: read
[`docs/development/swift-migration-roadmap.md`](../docs/development/swift-migration-roadmap.md)
for what is ported and what is not. Until it reaches parity, the React/Tauri app in the
repository root remains the shipping app.

```
apple/
  Package.swift            FinanceSandboxKit: the domain, persistence and networking modules
  Sources/FinanceDomain     money, dates, ledger, cards, loans, paycheck, budget, summary, clock
  Sources/FinancePersistence  app document, schema migrations, file store, import/export
  Sources/FinanceNetworking   API client, Keychain session, sync outbox
  Tests/                    Swift Testing suites, including conformance against the TS engine
  project.yml              XcodeGen definition of the app (iOS + macOS, one target)
  App/                     SwiftUI app sources, assets, Info/entitlements/xcconfig
  UITests/                 XCUITest smoke tests
```

## Run the tests (any machine with Swift 6, including Linux)

```sh
cd apple
swift test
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
change it without reading `docs/migration/existing-user-data-migration.md`: keeping the Tauri
app's identifier is what lets the update keep existing learners' data.
