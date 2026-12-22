# Swift local-first architecture

Status: in progress on PR 9 (`claude/project-thread-49179o`). Supersedes the account and sync parts of
[swift-migration-architecture.md](swift-migration-architecture.md). The engine port described there is
unchanged.

## Goal

The native app for iPhone, iPad and Mac runs entirely on the device. There is no account, no sign-in,
no server and no network entitlement. Each person who plays gets a local **player profile**; each
profile has one live save, any number of named checkpoints, and can be exported as a backup file.

## Layers

```
App (SwiftUI, apple/App)                 start screen, profiles, checkpoints, backups, features
  │  AppModel (@MainActor, @Observable)  the only owner of the open profile; no ledger edits in views
  ▼
FinanceStore (apple/Sources/FinanceStore) profiles library, SQLite profile database, checkpoints,
  │                                       recovery copy, encrypted backups
  ▼
FinancePersistence                        AppDocument (saved document, schema v3), upgrades v1→v3,
  │                                       legacy JSON import, earlier-app data finder
  ▼
FinanceDomain                             the financial engine, ported from src/domain and checked
                                          against TypeScript vectors
```

Rules that hold across layers:

1. **One engine.** Every balance, interest charge, fill and score comes from `FinanceDomain`.
   `FinanceStore` stores what the engine produced and never recalculates money.
2. **Commit before showing.** `AppModel.commit` writes to SQLite inside one transaction, and only then
   replaces the document the UI reads and sets the status to *Saved*.
3. **Posted history is immutable.** The engine refuses edits, and SQLite triggers refuse updates or
   deletes of posted transactions and their entries.
4. **Profiles are isolated.** One database file per profile; the profile id is stored inside the file
   and checked on every open (a file copied into the wrong folder is refused).
5. **No silent loss.** A save that fails its checks is not opened and not overwritten. The app offers
   the recovery copy taken at the last successful open, or a backup.

## Why one SQLite database per profile (and not SwiftData)

The brief asked for an evaluation. Decision: **SQLite only**, through the system library, no
SwiftData and no third-party ORM.

| Need | SQLite (chosen) | SwiftData |
|---|---|---|
| Atomic multi-row ledger writes | Explicit `BEGIN IMMEDIATE … COMMIT` | Implicit autosave; transaction boundaries are not ours |
| Constraints (unique ids, idempotency keys, ownership, foreign keys, immutability) | `UNIQUE`, `CHECK`, foreign keys and triggers inside the database | Model-level `#Unique` only; no triggers |
| Checkpoints and restore | Online backup API copies a consistent snapshot | No snapshot API; would need a second store |
| Testing | Runs on Linux in CI with `swift test` | Apple platforms only |
| One approach for everything | Yes | Would still need SQLite or files for checkpoints and backups |

Using two persistence systems would add a second source of truth, which the brief warns against.
Non-ledger parts of the document (budget, goals, learning, investing, settings, audit) are stored as
JSON columns in the same database, so one transaction covers the whole save.

## What stays

The React/Tauri app (`src/`, `src-tauri/`) and the Node server (`server/`) are untouched. Windows keeps
the React/Tauri app. The server is not deleted; see
[legacy-account-architecture-retirement.md](legacy-account-architecture-retirement.md).

## What was removed from the Apple app

`FinanceNetworking` (API client, Keychain session store, sync engine) and its tests, the
`com.apple.security.network.client` entitlement, the `FS_API_BASE_URL` build setting, and the email
entry in the privacy manifest.
