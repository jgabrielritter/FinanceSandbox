# iOS redesign: implementation log

This log records what the Finance Sandbox Design System redesign changed, how it was checked, and
what it does not do. The plan and audit are in [ios-redesign-plan.md](ios-redesign-plan.md). The
token and component reference is in [design-system.md](design-system.md).

## What did not change

- The financial engine (FinanceDomain), the save format and local storage (FinancePersistence), and
  FinanceStore are unchanged. Every figure on screen still comes from them.
- No accounts, sign-in, network calls or new third-party dependencies.
- Device-only display preferences (appearance, accent, hide balances, default timeframe, chart
  style, swipe to confirm, haptics) are stored in `UserDefaults` under
  `FinanceSandbox.themePreferences.v1`, so the save file format is unchanged. The profile's own
  theme, motion and text-size settings are saved as before.
- Lessons, exercises, budgets, goals, checkpoints, backups, the ledger and every existing screen are
  still reachable.

## Navigation

| Before | After |
|---|---|
| Dashboard | Home |
| Investing | Investing (Discover is opened from Investing and Home) |
| Accounts, Budget | Money (with links to the full Accounts and Budget screens) |
| Learn | Learn |
| Settings | Profile |

## Phases

1. **Audit and plan.** `docs/design/ios-redesign-plan.md`.
2. **Design system and theme engine.** The `FinancePresentation` package target holds the logic that
   can be tested on Linux: colour tokens and contrast checks, accents, preferences, the NYSE
   calendar used by Market Adaptive, chart ranges and series maths, portfolio summaries, search,
   trade amounts, the swipe confirmation state machine and the content standards. The app's
   `DesignSystem/` folder holds the SwiftUI side: palette, type, spacing, motion, components and
   charts.
3. **Navigation and Home.** Five sections; Home shows net worth, the investment chart, quick actions,
   highlights, money cards, the learning path and a discovery feed built from the user's own data.
4. **Investing, Discover and watchlists.** Account picker, value chart, allocation ring, sortable
   holdings, asset detail with a single Trade button, search with watch toggles.
5. **Trade ticket.** Shares or dollars, buying power, estimate, validation, review, optional swipe to
   confirm with a button alternative, a lock against double submission, and success and failure
   states that keep the user's input.
6. **Money, Learn and Profile.** Money overview, Learn header and next lesson, Profile with
   appearance, display, accessibility, learning, data and about sections.
7. **Polish and quality (in progress).**
   - Icon circles now grow with Dynamic Type (`IconBadge`), as do the large result and start-screen
     symbols.
   - The holdings sort animation now respects Reduce Motion, like every other animation.
   - New UI test: Hide balances masks net worth, persists across a relaunch, and turns off again.

## Premium dark mode

An extension of the redesign, using the same `ThemeTokens`, `ThemeManager` and components (no
second theme system). See "Premium dark" in [design-system.md](design-system.md).

- Dark tokens: black canvas, charcoal layers (#111111, #181818, #202020), #292929 card outlines,
  #A1A1AA secondary text, info #60A5FA. Light tokens unchanged (pinned by a test).
- Cards: `cardSurface()` adds the dark outline. Tiles and icon circles use the secondary surface.
- Lists and forms on every screen (lessons, exercises, budgets, accounts, backups, onboarding,
  order forms, settings) now use the card colour for rows and the page colour behind them.
- Remaining system colours on older screens replaced with tokens.
- Theme changes cross-fade; Reduce Motion switches instantly.
- The selected allocation slice steps out; the order review shows a Buy or Sell pill with a symbol.
- Tests: the dark palette, layer order, light stability, every accent on every dark layer,
  appearance resolution including Market Adaptive at weekends, and persistence of Always Dark with
  an accent. UI tests capture every main screen and the investing flow in dark, a purple-accent
  dark check, and Always Dark surviving a relaunch.

## Tests

- `swift test` on Linux (Swift 6.2.3): 131 tests in 35 suites pass, 29 of them new in
  `FinancePresentationTests` (themes and contrast, the exchange calendar against published
  2025–2027 holidays and early closes, chart ranges, series maths, trade amounts, swipe
  confirmation, portfolio summaries, search).
- UI tests (`apple/UITests`) run in the "Native Apple app" workflow on an iPhone 16 and an iPad
  simulator. They cover every section opening, first-run setup, the order ticket's validation, a
  full sell flow from holding to result, hide balances, and screenshots of the main screens in light
  and dark.

## Build verification

The app target can only be compiled on macOS. The "Native Apple app" workflow compiles it for the
iOS Simulator and macOS and runs the UI tests. See the pull request or run linked in the latest
update for the current result; this log does not claim a green build on its own.

## Known limits

- The data has daily closes only, so there is no 1D chart, no candlesticks and no volume. The
  advanced chart offers 20- and 50-day moving averages.
- Market Adaptive follows the published NYSE calendar. It cannot know about unscheduled closures.
- The simulated market's open or closed state is separate from the real exchange and is labelled
  that way.
- There is no news feed: the discovery feed only uses the user's own holdings, watchlist and lessons.
