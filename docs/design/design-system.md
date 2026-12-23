# Finance Sandbox Design System

The native app's visual and interaction standards. Source: `apple/Sources/FinancePresentation`
(logic and tokens, unit-tested on Linux) and `apple/App/Sources/DesignSystem` (SwiftUI).

## Colour

All colours are semantic roles (`ColorRole`) resolved per appearance from `ThemeTokens`:
light, dark, light with Increase Contrast, dark with Increase Contrast. Screens use `Palette`.

| Role | Light | Dark | Use |
|---|---|---|---|
| background | #F2F3F5 | #000000 | Page |
| surface | #FFFFFF | #16181A | Cards, list rows |
| separator | #E3E5E8 | #2A2D31 | Dividers |
| textPrimary | #0B0D0F | #FFFFFF | Text |
| textSecondary | #5F6670 | #A1A7AE | Labels, captions |
| positive | #007E05 | #00C805 | Gains |
| negative | #C23700 | #FF5000 | Losses |
| neutral | #5F6670 | #A1A7AE | No movement |
| warning | #A15C00 | #FFB020 | Caution |
| stamp | #6B4FBB | #B9A6F2 | "Simulated" mark |

The default performance palette (#00C805 / #FF5000) is used as-is on dark. On light the same hues
are darkened to reach 4.5:1, because #00C805 on white is 2.3:1. Tests check every text role
reaches 4.5:1 (7:1 for text with Increase Contrast) on every surface, and chart series reach 3:1.

### Accents

Sandbox Green (#00C805 dark / #007E05 light), Ocean Blue, Electric Purple, Emerald, Amber, Rose,
Monochrome. Each has a light and dark value at 4.5:1 or better on page and card, and a label colour
(black or white) at 4.5:1 or better on the filled accent. The accent tints navigation, buttons and
highlights only. "Follow today's performance" switches the accent to the gain or loss colour when
the learner's investments moved since the previous close.

### Appearance

System Default, Always Light, Always Dark, Market Adaptive. Market Adaptive is light during the
U.S. exchanges' regular session (9:30–16:00 New York, holidays and 1 p.m. early closes from rules,
`ExchangeCalendar`) and dark otherwise; it re-resolves at the next open or close. The simulation's
own market (weekdays of the simulated date) is shown separately as "Simulated market".

## Type

`AppFont`, all Dynamic Type text styles: hero (large title, bold, tabular), title, sectionTitle,
headline, body, callout, detail, caption, label, number, smallNumber, metric. Figures use tabular digits.

## Spacing and shape

4-point grid (`Spacing` xxs 2 … xxl 32). Radii: small 8, control 12, card 18. Readable width 760 on
iPad and Mac; minimum touch target 44.

## Components

| Component | Purpose |
|---|---|
| `CardPage`, `FinancialCard`, `SectionHeader` | Page and card layout |
| `MetricTile`, `MetricGrid`, `ValueRow` | Figures with labels; grid becomes one column at accessibility sizes |
| `MoneyText`, `ChangeText`, `PerformanceLabel` | Amounts and changes with sign, arrow and spoken value; masked by Hide balances |
| `PerformanceChart`, `ChartHeader`, `TimeframePicker`, `Sparkline` | Interactive line chart, drag or VoiceOver adjust to inspect, haptic ticks |
| `AllocationRing` | Tappable ring with an always-visible legend |
| `AssetRow`, `WatchButton`, `TransactionRow` | List rows; plus/checkmark watchlist control |
| `PrimaryButtonStyle`, `SecondaryButtonStyle`, `QuickActionButton`, `ChipButtonStyle` | Actions |
| `StatusPill`, `Banner`, `EmptyStateView`, `ResultStateView` | Status, messages, empty, success/pending/failure |
| `SwipeToConfirm` | Swipe-up confirmation, always with a button; locks after one confirmation |
| `SimulatedTag`, `SimulatedMarketPill`, `ExchangeStatusRow`, `DataNotice` | Simulation transparency |

## Motion and haptics

`Motion` tokens: quick 0.18 s, standard 0.32 s, chart 0.4 s, emphasis spring. Every animation
checks `reducedMotion` (device Reduce Motion or the profile's Reduce motion). Haptics use
`sensoryFeedback` through `appHaptic`, which respects the Haptics setting: selection on chart
scrubbing, timeframe and filter changes; light impact on watchlist changes; success on confirmed
orders.

## Content standards

`ContentStandards` holds empty, validation, success, failure, loading, simulation and action copy.
Orders are always "simulated orders"; nothing implies real money or securities.

## Accessibility

Dynamic Type everywhere; colour never the only cue (signs, arrows, words); charts have spoken
summaries and an adjustable action; the ring has a legend; the swipe has a button and a VoiceOver
action; Increase Contrast swaps to the high-contrast tokens.
