# Existing user data: migration to the native app

> **Superseded in part (2026-12-22):** the native Apple app is now local-only (no accounts, server or sync). See [local-player-data-migration.md](local-player-data-migration.md). The engine-port details below still apply.

No learner should lose data, have it silently changed, or have to do anything technical.

## What exists today

| Data | Where | Format |
|---|---|---|
| Guest simulation (Tauri, Mac/iOS) | `<Application Support>/com.financesandbox.FinanceSandbox/store/state.json` | app document, `schemaVersion` 1, 2 or 3 |
| Previous good copy | `.../store/state-backup.json` | same |
| Per-account sync cache | `.../store/sync-<userId>.json` | sync snapshot, `format: 1` |
| Signed-in session | Keychain, service `com.financesandbox.FinanceSandbox`, account `session` | `{format: 1, token, userId, email}` |
| Browser development build | `localStorage` | same document; not a shipped product, not migrated |
| Server accounts | PostgreSQL via the API | unchanged |

Schema history: v1 → v2 adds exercise drafts and backfills card charges and statements; v2 → v3
adds the investing section (`orders: []`, `watchlist: ["SBXT", "SBXB"]`). Both are ported and the
v1 fixture upgrades to the byte-identical document in Swift (`documents.json` vectors).

## Paths through the migration

### 1. Signed-in learners

Their data lives on the server. After sign-in the native app pulls the learner state and works
from it. Nothing moves locally. If the Keychain item from the Tauri app is readable (same bundle
identifier and team), the learner stays signed in.

### 2. Guest learners on iPhone/iPad (Tauri app updated in place)

If the native app ships as an update with the same bundle identifier and team, iOS keeps the app
container, so the Tauri files are in the native app's Application Support. On first launch:

1. `PreviousAppData.find` looks for `store/state.json` (then `state-backup.json`).
2. If the native document does not exist yet, the previous data is copied, upgraded to schema v3
   with the same migrations as TS, checked (ledger reconciles), and saved. The original file is
   left in place.
3. A backup tagged `imported-from-previous-app` is written next to it.
4. If both exist, the native document wins and the learner sees an offer to import, never an
   automatic overwrite.
5. If the file is from a newer schema or unreadable, nothing is changed and the learner sees a
   plain message with an export option.

### 3. Guest learners on Mac

The Tauri Mac app is not sandboxed; App Store Mac apps are. A sandboxed app cannot read
`~/Library/Application Support/com.financesandbox.FinanceSandbox` of the unsandboxed app on its
own. Options, for the product owner:

- **Recommended:** ship one last Tauri update that adds "Export for the new app" (the existing
  export already produces a compatible file) and have the native app import that file through
  the open panel. Simple, explicit, no entitlement exceptions.
- Ask for a temporary-exception entitlement to read that one folder. App Review tends to push
  back on these.
- Accept that Mac guests start fresh. Not recommended.

### 4. Export files

`DataTransfer.importDocument` accepts the Tauri app's export (`{notice, exportedAt,
reconciliation, state}`) and a bare document, runs the migrations, checks reconciliation, and
keeps a backup of whatever it replaces. Export from the native app produces the same shape, so
the Tauri app can read it back.

## Safeguards

- Unknown keys and unported sections (learning, investing) are carried through untouched.
- A newer `schemaVersion` than the app knows is never downgraded or overwritten.
- A document whose ledger does not reconcile only gets its projection rebuilt from posted
  transactions; posted history is never edited.
- Every replace keeps a backup with a reason (`before-import`, `imported-from-previous-app`, ...).

## Rollback

- iOS/iPadOS: the original Tauri file is never deleted, so an older build can still read it.
  Because v3 is the current schema in both apps, a native-written document is readable by the
  Tauri app too.
- Server accounts are unaffected by which client is installed.
- If a future native-only schema v4 is introduced, it needs its own downgrade export before
  release. Not planned.

## Not yet verified

- No real Tauri `store/` folder from a device has been imported; tests use the repository
  fixtures and generated documents.
- Keychain sharing between the Tauri build and the native build depends on the same team ID and
  access group, which can only be checked once signing is set up.
