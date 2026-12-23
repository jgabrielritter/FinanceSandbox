# Swift migration roadmap

> **Superseded in part (2026-12-22):** the native Apple app is now local-only (no accounts, server or sync). See [migration-validation-report.md](../testing/migration-validation-report.md). The engine-port details below still apply.

The native SwiftUI app replaces the React/Tauri client on iPhone, iPad and Mac only when it
reaches functional parity. Until then the React/Tauri app ships everywhere, and Windows keeps it
permanently. Each phase ends with its tests green and an entry in
`swift-migration-implementation-log.md`.

| Phase | Scope | Status |
|---|---|---|
| A. Audit and architecture | inventory, architecture decision, data migration plan | Done (this branch) |
| B. Foundation | Swift package, toolchain, conformance vectors from TS, CI-able tests on Linux | Done |
| C. Domain | money, dates, ledger, processor, cards, loans, paycheck, budget, summary, clock (banking) | Done for banking/credit/budget. Investing and learning not started |
| D. UI | SwiftUI shell, overview, accounts, transactions, budget, settings | First pass written, **not compiled** |
| E. Data and account migration | schema upgrades, previous-app import, export/import, API client, Keychain, sync engine | Engine done; sign-in UI, sync UI and real-device import not done |
| F. Platform refinement | iPad multitasking, keyboard, pointer, Mac menus/windows, accessibility audit, widgets (optional) | Not started |
| G. Beta and release | TestFlight, Mac App Store, store listing, privacy, review | Not started; blocked on product-owner decisions |

## Next milestone: "it builds and runs" (M1)

1. Generate the project with XcodeGen on a Mac and fix compile errors in `apple/App`.
2. Run on an iPhone simulator, an iPad simulator and the Mac. Run the XCUITest smoke tests.
3. Add a macOS GitHub Actions job: `swift test` in `apple/` plus `xcodebuild build` for iOS
   Simulator and macOS. (Proposed, not added: it costs macOS runner minutes.)

## Then, in order

1. **Investing engine (unblocks the clock for real profiles).** Port `scenarios/marketData.ts`,
   `markets/orders.ts`, `distributions.ts`, `portfolio.ts`, `rebalance.ts`, `valueHistory.ts`
   and the investing day processor, with vectors (orders, fills, dividends, rebalancing,
   time-weighted return). Remove the `NOT_YET_MIGRATED` refusal in the clock.
2. **Sign-in, account and sync UI.** Email code sign-in, sign out, delete account, sync status,
   conflict and "discard local copy". Engine and API client already exist.
3. **Investing UI.** Holdings, security page, order ticket, add money, target mix.
4. **Learning engine.** Curriculum, lesson content, exercises (first paycheck, card paydown,
   portfolio: simulate, evaluate, rules), mastery, drafts, progress, with vectors from the TS
   evaluators so scores match exactly.
5. **Learning UI.** Learn, lessons, demos, challenges, results, progress, onboarding,
   simulations page.
6. **Platform refinement (F).** Keyboard shortcuts and focus on iPad and Mac, multiple windows,
   Dynamic Type sweep, VoiceOver audit, reduce motion, localization readiness.
7. **Parity review.** Walk `docs/release/beta-acceptance-checklist.md` on both apps side by side.
8. **Beta (G).** TestFlight for iPhone/iPad and Mac, real-device data migration test, then App
   Store submission with approval.

Rough size: the remaining domain work (investing + learning) is about the same size as what is
done; the UI is most of the remaining effort.

## Decisions needed from the product owner

- Permanent bundle identifier and Apple Developer team (keeping the Tauri identifier preserves
  iOS guest data and the Keychain item).
- Minimum OS: iOS/iPadOS 18 and macOS 15 (needed for `Int128` rounding; could be lowered with a
  hand-written 128-bit division).
- Mac guest data path (see `docs/migration/existing-user-data-migration.md`).
- Whether the TS engine stays the reference permanently (current plan) or the server later
  moves.
- Hosting: the sync and sign-in paths cannot be tested end to end until a server is deployed.
