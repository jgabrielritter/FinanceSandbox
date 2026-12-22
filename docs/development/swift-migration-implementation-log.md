# Swift migration: implementation log

> **Superseded in part (2026-12-22):** the native Apple app is now local-only (no accounts, server or sync). See [swift-local-first-implementation-log.md](swift-local-first-implementation-log.md). The engine-port details below still apply.

Entries record what was actually run. "Not run" means not run.

## 2026-12-22: phases A to D foundation

Environment: Linux cloud container, no Xcode, no simulator, no physical device. Swift 6.2.3
toolchain installed from swift.org (`/opt/swift`).

### Done

- Inventory, architecture and data-migration docs (`docs/migration/`).
- Swift package `apple/` (FinanceDomain, FinancePersistence, FinanceNetworking).
- TS vector generator `src/domain/testing/swiftVectors.test.ts` and 7 vector files plus
  `apple/App/Resources/InitialState.json`.
- SwiftUI app sources, asset catalog, XcodeGen `project.yml`, xcconfig placeholders,
  entitlements, privacy manifest, XCUITest smoke tests.

### Commands and results

| Command | Result |
|---|---|
| `cd apple && swift build` | succeeds |
| `cd apple && swift test` | 42 tests in 12 suites pass (1 harmless compiler warning in a test) |
| `WRITE_SWIFT_VECTORS=1 npx vitest run src/domain/testing/swiftVectors.test.ts` | 8 tests pass, vectors written |
| `npx vitest run src/domain/testing/swiftVectors.test.ts` | 8 tests pass (vectors current) |
| Mutation check: default late fee 3000 → 3001 in Swift | conformance suite fails as expected; reverted |
| `npm run typecheck` (after merging main) | passes (needed a `/// <reference types="node" />` in the vector test) |
| `npm run lint` | passes |
| `npx vitest run` (whole TS suite, after merging main) | 42 files, 423 tests pass |
| `python3 -c "import yaml; yaml.safe_load(open('apple/project.yml'))"` | parses (XcodeGen itself not run) |

### Not run

- Any compile of `apple/App` or `apple/UITests` (SwiftUI/XCTest UI are not available on Linux).
- XcodeGen, xcodebuild, simulators, physical devices.
- Keychain store tests (need the Security framework).
- Sync against a real server (none deployed).

### Notes

- The Swift clock refuses with `NOT_YET_MIGRATED` while holdings or open orders exist. The seed
  profile has retirement holdings, so on a new guest profile the clock is unavailable in the
  native app until the investing engine is ported. Banking actions work.
- Swift iterates cards and deposit accounts sorted by id during clock runs; TS uses insertion
  order. Only sequence numbers can differ, and only for same-day postings across accounts.

### Later the same day: merged `main` after PR 8

PR 8 (React app iOS work) merged to `main` and was merged into this branch. Its architecture,
roadmap, development, release, testing and compatibility docs now carry a note pointing to the
Swift decision; they still describe the React/Tauri app, which keeps shipping until parity.
