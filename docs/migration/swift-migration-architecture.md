# Swift migration: architecture

> **Superseded in part (2026-12-22):** the native Apple app is now local-only (no accounts, server or sync). See [swift-local-first-architecture.md](swift-local-first-architecture.md). The engine-port details below still apply.

Decision date 2026-12-22. Supersedes the "keep Tauri on Apple platforms" recommendation in
`docs/architecture/ios-platform-architecture.md` (PR 8) for iPhone, iPad and Mac. Windows keeps
the React/Tauri app.

## Goals and constraints

- Native SwiftUI on iPhone, iPad and Mac from one codebase. No WebView, React Native, Electron
  or Capacitor.
- Keep every financial rule exactly as it is today. There must be one set of rules, not two
  that agree most of the time.
- Keep the Node.js/PostgreSQL backend and its API unchanged.
- Existing learners keep their data: local guest data from the Tauri app and server accounts.
- Money never touches binary floating point. Posted history is never rewritten.

## The two-engine problem, and how it is handled

The server runs the TypeScript engine (`server/src/commands.ts` imports `src/domain`). A device
sends commands; the server applies them and its reply is the record. A Swift client must
therefore compute exactly what the server computes, or a learner sees one balance offline and
another after sync.

Options considered:

| Option | Verdict |
|---|---|
| Run the TS engine inside the app (JavaScriptCore) | Rejected: a hidden JS runtime in a "native" app, awkward debugging, still needs a bridge for every view. |
| Rewrite the server engine in Swift too | Rejected: the brief says not to rewrite the backend. |
| Make the client thin: server computes everything | Rejected: guest mode and offline use must work with no server, and no server is deployed today. |
| **Port the engine to Swift and prove it equal with vectors generated from TS** | **Chosen.** |

How the proof works:

1. `src/domain/testing/swiftVectors.test.ts` runs the real TS code over fixed inputs (money
   edge cases, dates, fingerprints, a long ledger scenario covering every command and error
   path, calculators, the seed profile, saved-document upgrades) and writes JSON vectors into
   `apple/Tests/ConformanceTests/Vectors`.
2. The Swift conformance suite replays the same inputs and requires identical output, including
   the final ledger encoded as JSON, error codes, and idempotency fingerprints.
3. In normal `npm test` runs that TS test fails if the committed vectors are stale. So a TS rule
   change cannot land without regenerating vectors, and the Swift suite then fails until Swift
   matches. That turns "two engines" into "one rule set with two executions checked on every
   change".
4. A mutation check (changing the default late fee by one cent) made the Swift suite fail, so the
   vectors are not vacuous.

The TS engine stays the reference until the product owner decides otherwise. If the server is
ever moved off TS, the vectors move with it.

## Layout

```
apple/
  Package.swift                   FinanceSandboxKit (Swift 6 language mode, iOS 18 / macOS 15)
    FinanceDomain                 pure value types, no I/O, no Foundation dates
    FinancePersistence            depends on FinanceDomain; files, schema upgrades, import/export
    FinanceNetworking             depends on FinanceDomain + Persistence; API, Keychain, sync
  App/                            SwiftUI app target (one multiplatform target, iOS + macOS)
  project.yml                     XcodeGen; the .xcodeproj is generated, not committed
```

The package builds and tests on Linux, so the financial core is testable in CI without a Mac.
Only the app target needs Xcode.

## Domain model choices

- `Cents` wraps `Int` and rejects values past 2^53, the same safe range as the TS numbers, so
  both engines overflow at the same point. Division rounds half-even through `Int128`, which is
  why the minimum platforms are iOS 18 and macOS 15.
- `SimDate` stores a civil date (days from 1970-01-01) with no timezone, like the TS strings.
- Saved data stays JSON with the same keys. `JSONValue` keeps exact key order for
  fingerprints. Parts of the document Swift does not model yet (learning, investing, unknown
  future keys) are kept as raw JSON and written back untouched, so a document can go
  Tauri → Swift → server → Tauri without loss.
- Errors are values (`DomainResult`) with the same codes as TS. Swift adds one code,
  `NOT_YET_MIGRATED`, used when an operation would need a part that is not ported.

## App structure

- `AppModel` (`@MainActor @Observable`) owns the loaded document, applies commands through the
  domain, saves before it publishes a change, and exposes derived views.
- Compact width (iPhone, iPad split view): `TabView` with Overview, Accounts, Budget, Settings.
  Regular width and Mac: `NavigationSplitView` with a sidebar. Mac adds a menu command
  (New Transaction, ⇧⌘N) and a default window size.
- Forms keep a per-form idempotency key, so a double tap or retry never posts twice.
- Every balance carries the "Simulated" mark and a spoken label for VoiceOver.
- Colors come from the asset catalog, generated from `docs/technical/DESIGN-SYSTEM.md`, with
  dark variants.

## Persistence and sync

- Local: one JSON document in Application Support, written atomically, with a backup of the
  previous good copy, the same scheme as `src-tauri/src/store.rs`. On iOS the file uses
  complete-until-first-unlock protection.
- Session: Keychain generic password, service = bundle identifier, account `session`, the same
  item the Tauri app writes, readable after first unlock, this device only.
- Sync: an outbox of commands posted to `POST /v1/learner/sync`, with the TS retry schedule
  (2, 5, 15, 30, 60, 120 seconds). The server's reply replaces local state. Unknown commands
  stay queued rather than being dropped.

See `existing-user-data-migration.md` for moving existing data.

## What PR 8 becomes

PR 8 improves the current React app on iPhone and iPad (tab bar, safe areas, sync on reopen,
platform layer). Those changes still help: the React app is the shipping app until the Swift app
reaches parity, and Windows keeps it. Recommendation: merge PR 8 for those improvements, and add
a note at the top of its architecture doc pointing here for the long-term Apple direction.
