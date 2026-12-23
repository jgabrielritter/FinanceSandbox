# Migration validation report

Date: 2026-12-22. Branch `claude/project-thread-49179o` (PR 9).

## Summary

The financial engine for banking, cards, loans, budgeting, the simulation clock and investing is
ported and matches the TypeScript engine on every vector. The local save system (profiles, SQLite
ledger, checkpoints, recovery, encrypted backups) is built and tested on Linux. The SwiftUI app has
been written against it but **has never been compiled** (no Mac or Xcode in this environment), and
**no simulator or physical device has run it**. Phase 5 ported the learning catalogue, the three
exercises, progress, drafts and recommendations to Swift, checked against TypeScript vectors, and wrote
the Learn, lesson, exercise and progress screens. Phase 6 added the investing screens, first-run setup,
custom budget categories and the display and learning settings, with their save operations tested on
Linux. Every row below now has a native implementation, but none is verified in a running app: the
SwiftUI code compiles for the iOS Simulator and macOS in CI, and the 8 UI tests pass on an iPhone and an iPad simulator. It has not run on a Mac or a physical device, and the UI tests cover only part of each feature. Parity cannot be claimed until it runs, so
the React/Tauri app must stay.

## Feature parity checklist

Statuses as the brief defines them. "Migrated and verified" requires the feature to work in the
running native app; nothing qualifies yet, because the app has not run. The engine column says
whether the Swift logic matches TS.

| Feature | Engine (Swift vs TS) | Native app status |
|---|---|---|
| Ledger (double entry, cents, atomic, idempotent, pending/posted, reversal, reconcile) | Verified by vectors and property tests | Migrated but not fully verified |
| Banking: deposit, transfer, purchase, bill, scheduled bill, payments, reversal | Verified | Migrated but not fully verified |
| Credit cards: statements, minimum, interest, grace, late fee | Verified | Migrated but not fully verified |
| Loans | Verified | Migrated but not fully verified |
| Simulation clock (payroll, bills, interest, fees, orders, distributions) | Verified | Migrated but not fully verified |
| Investing: market data, orders, fills, settlement, dividends, rebalancing, portfolio | Verified; save operations tested (audit, milestone, retries) | Migrated but not fully verified (UI uncompiled) |
| Budgeting: planned vs actual, plan lines | Verified | Migrated but not fully verified |
| Budgeting: custom categories (create; the web app has no edit) | Ported and tested (slug, validation, own expense account, saved) | Migrated but not fully verified (UI uncompiled) |
| Dashboard: net worth, cash, income/spending, cash flow, goals | Verified | Migrated but not fully verified |
| Dashboard: learning paths and recommendations | Verified by vectors (recommendations, skills) | Migrated but not fully verified (UI uncompiled) |
| Learning: 15 lessons (8 Personal Finance, 7 Investing), knowledge checks, explanations | Same catalogue, generated from the TS sources | Migrated but not fully verified (UI uncompiled) |
| Learning calculators (take-home, payoff) | Verified | Migrated but not fully verified (UI uncompiled) |
| Exercises: First Paycheck, Card Paydown, Portfolio (scoring, feedback, retry, comparison, drafts) | Verified by vectors (validation, scoring, outcomes, comparison, drafts) | Migrated but not fully verified (UI uncompiled) |
| My Progress (skills, achievements, divisions, history) | Verified by vectors (11 states × 7 contexts) | Migrated but not fully verified (UI uncompiled) |
| First-run setup (and run again) | Ported and tested (validation, goal target, skip) | Migrated but not fully verified (UI uncompiled) |
| Settings: theme, motion, text size, learning mode, transaction review, profile name and experience | Saved and tested | Migrated but not fully verified (UI uncompiled) |
| Export / reset | Replaced by backups and profile deletion | Migrated but not fully verified |
| Player profiles: create, rename, select, delete, last played | Tested | Migrated but not fully verified |
| Start screen: New Game, Continue, Load Game, Settings | n/a | Migrated but not fully verified |
| Automatic atomic saves, save status | Tested | Migrated but not fully verified |
| Checkpoints | Tested | Migrated but not fully verified |
| Recovery from damaged saves | Tested | Migrated but not fully verified |
| Encrypted backup export and restore | Tested | Migrated but not fully verified |
| Legacy data import (Tauri same-device, React export) | Tested on Linux | Migrated but not fully verified |
| Offline operation | By construction (no network code or entitlement) | Migrated but not fully verified |
| Accounts, sign-in, server sync | Removed by design | n/a (retired from the Apple app) |
| Windows app | Unchanged React/Tauri | Unchanged |

No feature is **Blocked**. The app-level verification is waiting on a Mac build.

## Checks run

| Check | Result |
|---|---|
| `swift test` in `apple/` (Swift 6.2.3, Linux) | 102 tests in 29 suites passed |
| `npx vitest run src/domain/testing/swiftVectors.test.ts src/domain/testing/learningVectors.test.ts` | 16 passed (vectors current) |
| `npm run typecheck`, `npm run lint` | clean (last run before this change set; no TS changed since) |
| `swiftc -typecheck` of `AppModel.swift` and `ExerciseWork.swift` against the package on Linux | no errors |
| SwiftUI app and UI tests, `xcodebuild build-for-testing` unsigned (workflow `apple-native.yml`, macos-15, Xcode 16.4) | compile for the iOS Simulator (iPhone and iPad) and macOS with no errors or warnings (run 51212048254) |
| UI tests (8) on the iPhone 16 Plus and iPad (10th generation) simulators, iOS 18, Xcode 16.4 | all pass on both (run 51242337641); macOS UI tests and physical devices not run |
| XCUITest | written, not run |
| Simulators, physical devices | not run |

## Known differences from the TypeScript app (Phase 5)

These do not change any score, amount or saved field, but a reviewer comparing screens will see them.

* Portfolio allocations are listed in instrument order, and lesson evidence in catalogue order. TS
  uses object insertion order, which usually matches but is not guaranteed.
* Drafts dropped while a save is read (wrong version, bad step, unknown exercise) are reported in
  curriculum order, then unknown ids alphabetically.
* A draft's saved-at time must be ISO 8601. TS accepts anything `Date.parse` reads; drafts written by
  either app always use ISO 8601, so only a hand-edited save would differ.
* The investing simulator is not in the native app. Lesson and recommendation links to it open a note
  saying so; the portfolio challenge itself runs natively.

## Known differences from the TypeScript app (Phase 6)

* "Full motion" cannot turn animations back on when Reduce Motion is on for the whole device; iOS and
  macOS do not let an app override it. "Reduce motion" turns the app's animations off.
* Text size sets a minimum Dynamic Type size (Large: xLarge, Larger: xxxLarge), so a larger system
  size still wins. The web app scales its root font instead.
* "Reset simulation" and "Delete all local data" are replaced by New Game, profile deletion and
  backups, as the local-only design describes.
* Investing is a sixth section, so on iPhone it and Settings sit under the tab bar's More list.
* The profile's display name is also the save slot's name; changing one changes both.
