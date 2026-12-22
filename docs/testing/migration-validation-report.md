# Migration validation report

Date: 2026-12-22. Branch `claude/project-thread-49179o` (PR 9).

## Summary

The financial engine for banking, cards, loans, budgeting, the simulation clock and investing is
ported and matches the TypeScript engine on every vector. The local save system (profiles, SQLite
ledger, checkpoints, recovery, encrypted backups) is built and tested on Linux. The SwiftUI app has
been written against it but **has never been compiled** (no Mac or Xcode in this environment), and
**no simulator or physical device has run it**. Phase 5 ported the learning catalogue, the three
exercises, progress, drafts and recommendations to Swift, checked against TypeScript vectors, and wrote
the Learn, lesson, exercise and progress screens. Those screens are also uncompiled. The investing UI,
first-run setup, custom budget categories and the theme, motion and text-size settings are not ported.
The app is therefore not at functional parity, and the React/Tauri app must stay.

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
| Investing: market data, orders, fills, settlement, dividends, rebalancing, portfolio | Verified | Not yet migrated (UI) |
| Budgeting: planned vs actual, plan lines | Verified | Migrated but not fully verified |
| Budgeting: custom categories (create/edit) | Not ported | Not yet migrated |
| Dashboard: net worth, cash, income/spending, cash flow, goals | Verified | Migrated but not fully verified |
| Dashboard: learning paths and recommendations | Verified by vectors (recommendations, skills) | Migrated but not fully verified (UI uncompiled) |
| Learning: 15 lessons (8 Personal Finance, 7 Investing), knowledge checks, explanations | Same catalogue, generated from the TS sources | Migrated but not fully verified (UI uncompiled) |
| Learning calculators (take-home, payoff) | Verified | Migrated but not fully verified (UI uncompiled) |
| Exercises: First Paycheck, Card Paydown, Portfolio (scoring, feedback, retry, comparison, drafts) | Verified by vectors (validation, scoring, outcomes, comparison, drafts) | Migrated but not fully verified (UI uncompiled) |
| My Progress (skills, achievements, divisions, history) | Verified by vectors (11 states × 7 contexts) | Migrated but not fully verified (UI uncompiled) |
| First-run setup | Not ported | Not yet migrated (New Game uses the standard starting profile) |
| Settings: theme, motion, text size | Saved fields kept | Not yet migrated (UI) |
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
| `swift test` in `apple/` (Swift 6.2.3, Linux) | 89 tests in 27 suites passed |
| `npx vitest run src/domain/testing/swiftVectors.test.ts src/domain/testing/learningVectors.test.ts` | 16 passed (vectors current) |
| `npm run typecheck`, `npm run lint` | clean (last run before this change set; no TS changed since) |
| `swiftc -typecheck` of `AppModel.swift` and `ExerciseWork.swift` against the package on Linux | no errors |
| SwiftUI views | not compiled (SwiftUI is unavailable on Linux) |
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
