# Save system design

## Automatic saving

Every action in `AppModel` (post, reverse, cancel, advance clock, budget line, and later lessons and
exercises) builds the next document with the engine, then calls `commit`:

1. Status becomes **Saving…**
2. `ProfileSession.save` opens one SQLite transaction (`BEGIN IMMEDIATE`), writes only what changed
   (new and settled transactions, new accounts and idempotency keys, changed parts, save summary),
   checks each written transaction balances, and commits. WAL with `synchronous = FULL` means a
   committed save survives a crash or power loss.
3. Only after the commit succeeds does the UI see the new document, and the status becomes
   **Saved <time>**.
4. If anything fails, the transaction rolls back, the UI keeps the previous document, the status
   becomes **Save failed** with the reason, and a banner says the last change was not saved.

There is no timer-based autosave and no unsaved state: a change either committed or did not happen.

## Integrity and recovery

On open, the library runs `PRAGMA integrity_check`, `foreign_key_check`, rebuilds the ledger and
reconciles it. If that passes, it copies the save to `recovery.sqlite` (SQLite backup API) before
anything else changes. If it fails, the profile is listed under **Needs attention** with the problem,
and the app offers to restore the recovery copy. Nothing is deleted automatically. This is the
**Recovery required** state from the brief.

A save made by a newer version of the app (higher `user_version`) is refused without changes.

## Checkpoints

* **Create:** SQLite online backup of the live save into `checkpoints/<id>.sqlite`, with name and summary.
* **Rename / delete:** metadata change or file removal; the live save is untouched.
* **Restore:** the sheet explains what will be lost, offers to keep the current progress as a
  checkpoint first (on by default), and asks for confirmation. The library then: optionally saves the
  current state as a checkpoint; copies the live save to a safety file; verifies the checkpoint
  (integrity and reconciliation); replaces the live save's contents inside one transaction; verifies
  again; and on any failure puts the safety copy back. The ledger is checked and balances reconcile
  before the app reports success.

## Profiles

Create (New Game, from the bundled starting document produced by the TS `createInitialState`),
rename, open, close, delete (with confirmation; removes the profile folder), and delete everything.
Profiles never share files or rows.
