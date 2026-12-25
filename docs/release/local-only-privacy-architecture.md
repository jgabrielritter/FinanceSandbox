# Local-only privacy architecture

Applies to the native Apple app (PR 9). The React/Tauri app and server are described elsewhere and are
unchanged.

## What the app stores, and where

| Data | Where | Leaves the device? |
|---|---|---|
| Player profiles (name the learner typed, dates) | `Application Support/Finance Sandbox/Profiles/<id>/save.sqlite` | Only in a backup file the learner exports, or in Apple's device backup |
| Fictional simulation (accounts, transactions, budget, goals, investing, lessons, exercises, settings) | same database | same |
| Checkpoints, recovery copy | same folder | same |
| Last active profile | `library.json` | same |

No real financial data is requested or connected. No email, phone number, account, device identifier
or advertising identifier is collected. There is no sign-in.

## What the app does not do

* No network access: no entitlement, no networking code, no remote configuration.
* No analytics, crash reporting, advertising or tracking SDKs. Adding any requires the owner's
  approval and an update to this page and to `PrivacyInfo.xcprivacy`.
* No automatic upload of backups or saves. No iCloud capability.
* No logging of financial values or names; the app has no logging of user data at all.

## Privacy manifest

`apple/App/Resources/PrivacyInfo.xcprivacy`: `NSPrivacyTracking = false`, no tracking domains, no
collected data types. One required-reason API: `UserDefaults`, declared with reason `CA92.1`
(appearance preferences read only by this app). No file timestamp, boot time or disk space reads. The App
Store privacy label should be **Data Not Collected**, subject to the owner's review.

## Protection at rest

* iOS/iPadOS: Data Protection class `completeUntilFirstUserAuthentication` on the save folders.
* macOS: App Sandbox container.
* Backup files: optional password encryption (AES-256-GCM, PBKDF2-HMAC-SHA256, 600,000 iterations;
  see [../architecture/backup-and-restore-architecture.md](../architecture/backup-and-restore-architecture.md)).
  Unencrypted backups are allowed with a clear warning.

## Device backup versus app sync

The saves are ordinary app data, so they are included in iCloud Backup or a computer backup when the
learner has those turned on in system settings. That is Apple's device backup, restored only with the
whole device. The app itself never syncs between devices; moving a profile to another device is done
with a backup file.

## Deletion

* Delete a profile (Load Game or Settings): removes its folder (save, checkpoints, recovery copy).
* Delete all data (start screen → Settings): removes the whole library.
* Deleting the app removes everything in its container.
* The app removes files through the file system. It does not promise forensic erasure of flash storage;
  on iOS, Data Protection keys make deleted files unreadable in practice, which the app does not claim
  beyond Apple's own documentation.

## Open owner decisions

* Privacy policy text and URL for the store listing.
* Export-compliance answer: recommendation in the release plan (all cryptography is OS-provided).
