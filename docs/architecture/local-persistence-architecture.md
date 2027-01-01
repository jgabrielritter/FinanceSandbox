# Local persistence architecture

Module: `apple/Sources/FinanceStore` (SQLite via the system `libsqlite3`, wrapped in `CSQLite`).
Design and data model: [../migration/save-system-design.md](../migration/save-system-design.md),
[../migration/local-player-profile-data-model.md](../migration/local-player-profile-data-model.md).

## Connection settings

`sqlite3_open_v2` with `SQLITE_OPEN_FULLMUTEX`; `foreign_keys = ON`; `journal_mode = WAL`;
`synchronous = FULL`; busy timeout. Writes use `BEGIN IMMEDIATE`, so a save takes the write lock
before reading what it will change. Checkpoint and backup copies use the SQLite online backup API and
are switched to `journal_mode = DELETE` so they are single self-contained files.

## Identity checks on open

1. `PRAGMA application_id` must be `0x46534231`; otherwise *not a Finance Sandbox save*.
2. `PRAGMA user_version` must not be newer than the app supports; otherwise refused unchanged.
3. The profile id in `meta` must match the folder; otherwise *this save belongs to another profile*.
4. `integrity_check`, `foreign_key_check`, then the ledger is rebuilt and reconciled.

## Schema upgrades

The database has its own version (`user_version`, now 1), separate from the document's schema version
(3). A future database upgrade must copy the file (backup API) before migrating, migrate inside one
transaction, verify, and keep the copy until the next successful open. Document upgrades (v1→v3)
run on import only, from the ported TS migrations.

## Storage location, protection and device backup

* `Application Support/Finance Sandbox/` inside the app container (sandboxed on Mac).
* iOS/iPadOS file protection: `completeUntilFirstUserAuthentication` on the library folders.
* The saves are **included** in the user's iCloud or computer device backup, like any app data. That is
  Apple's device backup, controlled by the user in system settings, and is not app sync: the app has no
  iCloud capability and uploads nothing itself. Nothing is marked `isExcludedFromBackup`, because the
  saves are the learner's only copy unless they export a backup.
* No data in `UserDefaults`; the last active profile is in `library.json`.

## Planning state (added with the enhancement)

* Stored inside the existing document under the top-level `planning` key, so the database and the
  document schema versions are unchanged (1 and 3). Older apps ignore the key; newer apps read saves
  without it as an empty planning state.
* Contents: Home layout, gamification switch, what-if models (max 20, each with up to 12 life
  events), scenario runs as choices (max 50), first use of each tool, earned planning achievements,
  and passed learning-path lessons (`pathLessons`).
* `PlanningState` has its own version (1) for future in-key upgrades. The accessor merges changes over
  the stored JSON object, so fields written by a newer version survive an older one's save.
* It travels with checkpoints, exports and encrypted backups like the rest of the document.
* Details: [financial-data-integrity.md](financial-data-integrity.md).
