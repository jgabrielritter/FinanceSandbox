# Native app redesign: audit and implementation plan

Date: 23 December 2026. Base: draft PR 9 (`claude/project-thread-49179o`, commit a5a9eca), the native
SwiftUI app in `apple/`. The redesign is a presentation-layer change. The financial engine
(`FinanceDomain`), the save format (`FinancePersistence`) and the profile store (`FinanceStore`) are
not changed.

## 1. Audit

### 1.1 Architecture

| Layer | Where | Notes |
|---|---|---|
| Financial engine | `apple/Sources/FinanceDomain` | Pure Swift, Foundation only. Ledger, transaction processor, budget, credit statements, markets (synthetic prices), orders, portfolio, rebalancing, learning catalogue and exercises. Checked against TypeScript golden vectors. |
| Save format | `apple/Sources/FinancePersistence` | `AppDocument` (ledger, budget, goals, investing, learning, settings, profile, audit), schema upgrades, export files. Same format as the React app. |
| Local store | `apple/Sources/FinanceStore` | One SQLite database per player profile, checkpoints, encrypted backups. No network. |
| App state | `apple/App/Sources/App/AppModel.swift` | `@MainActor @Observable` single owner of the open profile. Views read derived values and call actions; every change is committed to SQLite before it is shown. |
| Navigation | `apple/App/Sources/App/RootView.swift` | Six sections (Overview, Learn, Accounts, Budget, Investing, Settings). Tab bar on iPhone (Investing and Settings fall into "More"), sidebar split view on iPad and Mac. |
| Styling | `apple/App/Sources/Shared/DesignSystem.swift` | `Palette` (asset-catalog colours: Primary, Stamp, Positive, Negative, Warning, three chart series), `MoneyText`, `SimulatedTag`, `FieldError`. Serif large titles from the earlier "security paper" identity. |

### 1.2 Screens (all `List`/`Form` based)

| Screen | File | Function kept |
|---|---|---|
| Start, New Game, Load Game, start settings | `Features/Start/StartView.swift`, `Features/Saves/ProfilesView.swift` | Profiles: create, continue, load, rename, delete |
| Overview | `Features/Dashboard/DashboardView.swift` | Net worth and balances, cash flow chart, budget summary, learning path, recommendations, skills, goals, recent activity, new transaction, move the clock |
| Accounts, account detail, transaction detail | `Features/Banking/AccountsView.swift` | Balances, terms, statements, running balances, scheduled transactions, reversal and cancel |
| Budget | `Features/Budgeting/BudgetView.swift` | Plan vs actual by group, line editor, unplanned spending, custom categories |
| Investing | `Features/Investing/InvestingView.swift` | Brokerage and retirement plan, summary, value over time, holdings, target mix and rebalancing, allocation, insights, orders, markets list with watchlist |
| Order ticket, transfers, target editor, rebalance, security detail | `Features/Investing/InvestingForms.swift` | Market and limit orders, review step, idempotency keys, transfers in and out, targets, rebalance, price chart (1M/3M/1Y), position, facts |
| Transactions, clock | `Features/Transactions/TransactionFormView.swift` | Purchases, income, transfers, card payments; advancing the simulation clock |
| Learn, lesson, progress | `Features/Learn/*` | Divisions, modules, lessons, knowledge checks, calculators, explanations, My progress |
| Exercises | `Features/Exercises/*` | First Paycheck, Card Paydown, Portfolio challenge: steps, hints, drafts, attempts, comparison |
| Onboarding | `Features/Onboarding/OnboardingView.swift` | First-run setup |
| Settings, checkpoints, backups | `Features/Settings`, `Features/Saves` | Profile, learning mode, review-before-posting, theme, motion, text size, backups, ledger check, delete |

### 1.3 Data available to the new design (no fabrication)

- Prices: one synthetic close per weekday per fictional instrument, from 2025-12-01 (`MarketData.priceHistory`). **No intraday prices, no open/high/low, no volume.** So 1D charts, candlesticks and volume bars cannot be shown honestly; moving averages can be computed from the closes.
- Portfolio: `Portfolio.view` per account (brokerage, workplace retirement plan) gives holdings, day change per holding, cost basis, unrealized and realized gain, dividends, buying power, allocation by asset class plus cash, insights, orders.
- Value history: `Portfolio.valueHistory` per account (weekday closes, up to 260 points, with money added and time-weighted return).
- Personal finance: `FinancialSummary.snapshot` (net worth, cash, checking, savings, investments, owed, scheduled outflows), monthly cash flow, budget view, goals, recent transactions.
- Watchlist: `InvestingState.watchlist`, changed through `AppModel.setWatching` (saved in the profile).
- Simulation date: `AppDocument.today` (a date, no time of day). Weekends are closed in the simulation; it has no holidays.

### 1.4 Tests

- Swift package: 89+ tests (engine, conformance vectors, persistence, store) on Linux and in CI.
- UI tests: 8 XCUITests (start screen, new game, relaunch, checkpoint, every section opens, setup, validation, screenshots) on iPhone and iPad simulators in `.github/workflows/apple-native.yml`.
- No tests cover presentation logic yet.

### 1.5 Design inconsistencies found

- Colours come from asset catalogue entries with no dark/high-contrast variants defined per role; no surface or background tokens; positive/negative are used both for performance and for form errors.
- Large figures use a serif face, everything else system type; no type scale.
- Every screen is a grouped `List`; the most important number does not stand out from the rows around it.
- Investing and Settings are hidden behind "More" on iPhone.
- Charts: three different styles (bar, two line charts), static, no touch inspection, ranges differ per screen (1M/3M/1Y on security detail, none on the portfolio).
- Watchlist uses stars in one place only; the order ticket has no success state; validation copy varies.

## 2. Constraints

- No engine, ledger, save-format or store changes. New preferences that are only about how the app looks are kept **on the device** (`UserDefaults`), not in the save document, so the save format shared with the React app is unchanged. The existing profile settings (theme, motion, text size, learning mode, review before posting) stay where they are and keep working.
- Every number shown comes from the engine or is arithmetic over engine values (sums, ratios, moving averages), labelled as such.
- The app stays local-only: no accounts, no network. The Market Adaptive appearance uses the device clock and a built-in U.S. exchange calendar; it does not fetch anything.
- Nothing is a static mock-up: a feature that is not supported by the data is shown as not available with the reason.

## 3. Design system architecture

New Swift package target **`FinancePresentation`** (Foundation + FinanceDomain, no SwiftUI) holds the presentation logic, so it is unit-tested on Linux like the engine:

| File | Contents |
|---|---|
| `Theme/ColorValue.swift` | sRGB colour value, hex parsing, WCAG luminance and contrast |
| `Theme/ThemeTokens.swift` | Semantic tokens for light, dark and both increased-contrast variants |
| `Theme/AccentChoice.swift` | The seven accent colours with accessible light and dark values and on-accent text colour |
| `Theme/ThemePreferences.swift` | Device preferences (Market Adaptive, accent, accent mode, hide balances, chart defaults, swipe to confirm), JSON in `UserDefaults`, and appearance resolution |
| `Market/ExchangeCalendar.swift` | U.S. equity market regular hours in New York time, full-day holidays (rule based, including Good Friday and Juneteenth) and 1 p.m. early closes |
| `Performance/PerformanceDirection.swift` | Gain/loss/flat classification and spoken/sign text |
| `Charts/ChartRange.swift`, `Charts/ChartSeries.swift` | Timeframes offered only when the data covers them, slicing, nearest point for scrubbing, change over range, simple moving averages |
| `Portfolio/PortfolioOverview.swift` | Totals across the brokerage account and the retirement plan, combined value history, top mover and biggest decliner, sorting holdings |
| `Discover/AssetSearch.swift` | Search and category filters over the fictional instruments |
| `Trading/TradeAmount.swift`, `Trading/SwipeConfirmation.swift` | Shares or dollars input, conversion to shares, the confirm gesture's state machine with a one-shot lock |
| `Content/ContentStandards.swift` | Standard copy: empty states, errors, validation, success, loading |

The SwiftUI side lives in `apple/App/Sources/DesignSystem/`:

| Folder | Contents |
|---|---|
| `Theme/` | `ThemeManager` (observable, owns preferences, resolves the colour scheme and accent, refreshes at market open/close), `SemanticColors` (dynamic light/dark/high-contrast `Color`s), `Palette` (kept as the API every screen already uses, now backed by tokens) |
| `Typography/` | `AppTypography` type scale on top of Dynamic Type text styles |
| `Layout/` | Spacing, radii, layout tokens |
| `Components/` | `FinancialCard`, `AccountBalanceHeader`, `MetricTile`, `PerformanceChart`, `TimeframePicker`, `AllocationRing`, `AssetRow`, `TransactionRow`, `PrimaryButtonStyle`, `QuickActionButton`, `StatusPill`, `EmptyStateView`, `SwipeToConfirm`, `SuccessStateView`, `SectionHeader`, `MoneyText`, `ChangeText` |
| `Motion/` | Motion tokens, reduce-motion aware animation helper, haptics through `sensoryFeedback` |

## 4. Navigation

| Tab | Was | Holds |
|---|---|---|
| Home | Overview | Account overview, investments chart, quick actions, highlights, money and learning cards, discovery feed |
| Investing | Investing (under More) | Portfolio, chart, allocation ring, holdings with sorting, target mix, orders, Discover |
| Money | Accounts + Budget | Net worth breakdown, accounts, budget progress, goals, cash flow; links to the full Accounts and Budget screens |
| Learn | Learn | Learning home, divisions, lessons, exercises, progress |
| Profile | Settings (under More) | Profile, appearance, display, accessibility, learning, data and storage, about |

**Discover** (search) is reached from the Investing tab's search field and button, the Home quick actions and the Home discovery feed, rather than as a sixth tab, because a sixth tab would push a section back behind "More" on iPhone. Accounts and Budget keep their full screens. iPad and Mac keep the sidebar with the same five sections.

## 5. Screen plan by phase

| Phase | Work |
|---|---|
| 2 | `FinancePresentation` target and tests; design-system folder; tokens, type, spacing; theme manager with Market Adaptive and accents; `Palette` re-pointed so every existing screen picks up the tokens |
| 3 | Five-section navigation; Home dashboard (overview, chart, quick actions, highlights, money, learning, discovery) |
| 4 | Investing portfolio screen, allocation ring, holdings sort, asset detail with Trade button, Discover search with watchlist add/remove |
| 5 | Order ticket: shares or dollars, buying power, estimate, review, swipe-up confirmation with button alternative, duplicate lock, success and failure states |
| 6 | Money hub, budget and account restyle, Learn home cards |
| 7 | Settings sections (appearance, display, accessibility, data, about), motion and haptics pass, UI tests updated, CI on iPhone and iPad simulators |

## 6. Known limits decided up front

- **1D range**: not offered; the simulation has one close per day.
- **Candlesticks and volume**: not offered; the data has no open, high, low or volume. The advanced chart mode adds 20- and 50-day moving averages computed from closes, labelled as calculated.
- **Market Adaptive**: uses the device clock and rule-based exchange holidays. Unscheduled closures (for example a national day of mourning) are not known to the app. The simulated market's status (weekday or weekend of the simulation date) is shown separately and labelled "Simulated market".
- **Builds**: there is no Mac here. The SwiftUI is compiled and the UI tests run on iPhone and iPad simulators in CI (`apple-native.yml`); nothing has run on a physical device.
