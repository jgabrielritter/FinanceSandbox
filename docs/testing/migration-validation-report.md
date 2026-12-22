# Migration validation report

Date: 2026-12-22. Branch `claude/project-thread-49179o` (PR 9).

## Summary

The financial engine for banking, cards, loans, budgeting, the simulation clock and investing is
ported and matches the TypeScript engine on every vector. The local save system (profiles, SQLite
ledger, checkpoints, recovery, encrypted backups) is built and tested on Linux. The SwiftUI app has
been written against it but **has never been compiled** (no Mac or Xcode in this environment), and
**no simulator or physical device has run it**. Learning, exercises, progress and first-run setup are
not ported. The app is therefore not at functional parity, and the React/Tauri app must stay.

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
| Dashboard: learning paths and recommendations | Not ported | Not yet migrated |
| Learning: 8 lessons, knowledge checks, explanations, overlays | Not ported (content and rules) | Not yet migrated |
| Learning calculators | Verified | Not yet migrated (UI) |
| Exercises: First Paycheck, Card Paydown, Portfolio (scoring, feedback, retry, comparison, drafts) | Not ported | Not yet migrated |
| My Progress | Not ported | Not yet migrated |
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
| `swift test` in `apple/` (Swift 6.2.3, Linux) | 66 tests in 18 suites passed |
| `npx vitest run src/domain/testing/swiftVectors.test.ts` | 10 passed (vectors current) |
| `npm run typecheck`, `npm run lint` | clean (last run before this change set; no TS changed since) |
| `swiftc -typecheck` of `AppModel.swift` against the package on Linux | no errors |
| SwiftUI views | not compiled (SwiftUI is unavailable on Linux) |
| XCUITest | written, not run |
| Simulators, physical devices | not run |
