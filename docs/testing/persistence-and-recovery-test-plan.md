# Persistence and recovery test plan

Tests: `apple/Tests/FinanceStoreTests` (Swift Testing, runs on Linux and Mac with `swift test`).

| Requirement (brief) | Test | Status |
|---|---|---|
| Save and reopen gives the identical document | `newProfileReopensToTheIdenticalDocument` | Passing |
| Saves survive an app restart | `savesSurviveReopeningTheLibrary` | Passing |
| Posted history cannot be rewritten (database level) | `theDatabaseRefusesToRewritePostedHistory` | Passing |
| An unbalanced transaction is rejected atomically | `anUnbalancedTransactionIsRejectedAtomically` | Passing |
| Pending transactions can still settle | `pendingTransactionsMayStillSettle` | Passing |
| Interrupted write (killed before commit) leaves the save unchanged | `aWriteThatNeverCommitsLeavesTheSaveAsItWas` | Passing |
| Duplicate command stored once | `aDuplicateCommandInASaveIsStoredOnce` | Passing |
| Cross-profile isolation | `profilesAreIsolated`, `checkpointsCanBeRenamedDeletedAndStayWithTheirProfile` | Passing |
| A save file moved into another profile is refused | `aSaveFileCannotBeOpenedAsAnotherProfile` | Passing |
| Newer database version refused and left unchanged | `aSaveFromANewerAppVersionIsRefusedUnchanged` | Passing |
| Corruption detected; recovery from the last good open | `aCorruptedSaveIsDetectedAndRecoveredFromTheLastGoodOpen` | Passing |
| Checkpoint restore, keeping current state | `restoreBringsBackTheCheckpointAndCanKeepTheCurrentState` | Passing |
| Profile rename, ordering, name validation, delete all | `profilesCanBeRenamedAndListedByLastPlayed`, `deleteEverythingRemovesAllProfiles` | Passing |
| PBKDF2 correctness | `pbkdf2MatchesThePublishedVectors` (RFC 7914) | Passing |
| Encrypted backup round trip; unreadable without password; wrong password | `anEncryptedProfileBackupRestoresAsANewProfile` | Passing |
| Full-strength key derivation | `fullStrengthKeyDerivationRoundTrips` | Passing |
| Tampered header / edited data detected | `changingTheHeaderOrTheDataIsDetected` | Passing |
| Unsupported (newer) and foreign files refused | `newerFormatsAndForeignFilesAreRefused` | Passing |
| Replace keeps current state as a checkpoint | `replacingAProfileKeepsTheCurrentStateAsACheckpoint` | Passing |
| Export all, checkpoint export | `exportAllAndCheckpointExports` | Passing |
| Duplicate import gives two separate profiles | `importingTheSameBackupTwiceGivesTwoSeparateProfiles` | Passing |
| Legacy (React app) export imports | `anExportFromTheEarlierAppImportsAsAProfile` | Passing |
| Older document schemas upgrade | `FinancePersistenceTests`, `DocumentConformance` | Passing |

## Not covered by automated tests yet

* Power loss on real hardware (relies on SQLite WAL + `synchronous = FULL`; not simulated beyond an
  uncommitted transaction).
* Disk full during save (the UI path for Save failed exists; not exercised).
* iOS Data Protection behaviour while the device is locked.
* The SwiftUI flows on top of the store (UI tests written, not run).
