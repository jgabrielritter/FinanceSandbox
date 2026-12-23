# Native Apple release acceptance checklist

Every box must be checked on the build being released, with the device or simulator named. As of
2026-12-22 none of the hardware rows have been run.

## Build

- [ ] `swift test` passes in `apple/` (Linux CI and Mac)
- [ ] Vectors are current (`npx vitest run src/domain/testing/swiftVectors.test.ts`)
- [ ] App builds for iOS, iPadOS and macOS in Xcode with no warnings treated as errors
- [ ] UI tests pass on iPhone simulator, iPad simulator and Mac

## Saves

- [ ] First launch shows New Game and Settings only
- [ ] New Game → play → quit → relaunch → Continue opens the same state
- [ ] Two profiles stay separate (transactions in one never appear in the other)
- [ ] Rename and delete profile ask for confirmation and work
- [ ] Save indicator shows Saving…/Saved; a forced failure (full disk) shows Save failed and keeps the previous state
- [ ] Checkpoint create, rename, restore (with and without keeping current), delete
- [ ] Damaged save is listed under Needs attention and recovers from the recovery copy
- [ ] Backup: one profile, all profiles, checkpoint; with and without a password
- [ ] Restore: wrong password refused; import as new; replace keeps a checkpoint; same file twice gives two profiles
- [ ] React app JSON export restores as a profile
- [ ] Tauri guest save on the same iPhone becomes a profile on first launch (if the bundle id is kept)

## Features (parity)

- [ ] Every row in the parity checklist is "Migrated and verified"

## Platforms and accessibility

- [ ] iPhone SE and Pro Max, iPad split view, Mac window resizing and menus
- [ ] VoiceOver, largest Dynamic Type, dark mode, reduce motion
- [ ] Airplane mode: every flow above works

## Privacy and release

- [ ] No network entitlement; no networking code
- [ ] Privacy manifest and store label match
- [ ] Owner approved: bundle id, team, export compliance, store listing, submission
