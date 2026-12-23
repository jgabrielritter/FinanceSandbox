# Local player profile data model

Code: `apple/Sources/FinanceStore/ProfileDatabase.swift`, `ProfileLibrary.swift`.

## PlayerProfile

| Field | Type | Notes |
|---|---|---|
| `id` | UUID | Created on the device; also the folder name |
| `displayName` | String | 1–60 characters after trimming; also written into the document's `profile.displayName` |
| `createdAt` | Date | |
| `lastPlayedAt` | Date | Updated on every successful open; orders Load Game |
| `lastSavedAt` | Date | Updated on every committed save |
| `profileVersion` | Int | 1. Raised if the profile record itself changes shape |

`activeSaveID` from the brief is not a separate field: each profile has exactly one live save
(`save.sqlite`), so the active save is implied. Checkpoints are separate files. The last profile used
is kept in `library.json` (`lastActiveProfileId`) and drives Continue.

## Save metadata (SaveSummary)

Stored in the database's `meta` table on every save, so lists never open the full document:
`simulationDate`, `netWorth` (cents), `lessonsCompleted`, `transactionCount`, `documentSchemaVersion`.
Load Game and checkpoint lists show these.

## Files

```
Application Support/Finance Sandbox/
  library.json                     last active profile
  Profiles/<profile id>/
    save.sqlite                    the live save (WAL mode)
    recovery.sqlite                copy taken at the last successful open
    checkpoints/<checkpoint id>.sqlite
```

On iOS and iPadOS the folder uses `completeUntilFirstUserAuthentication` file protection.

## Database schema (version 1, application_id 0x46534231 "FSB1")

| Table | Contents | Constraints |
|---|---|---|
| `meta` | profile record, save summary, document schema version | key primary key |
| `accounts` | ledger accounts | primary key; trigger: profile id must match this file |
| `transactions` | one row per ledger transaction | id primary key, `sequence` UNIQUE, `status` CHECK; triggers: owner check, only `pending` rows may change, no deletes |
| `entries` | debit/credit lines | `amount > 0`, foreign keys to transaction and account; no updates or deletes |
| `idempotency` | idempotency key → transaction | key primary key; foreign key; no updates |
| `parts` | other document parts as JSON (budget, goals, recurring, learning, investing, settings, audit, ledger projection and next sequence) | name primary key |

Every save checks that each written transaction balances before it commits. On open, rows are rebuilt
into the engine's ledger state and reconciled with `Ledger.reconcile`.

## The document

The document inside a profile is the same `AppState` (schema v3) the React app saves, so a profile can
be exported to or imported from the React app's JSON export without conversion. Older documents (v1,
v2) are upgraded by the ported migrations when imported.
