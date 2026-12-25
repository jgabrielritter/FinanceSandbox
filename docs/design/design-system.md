# Finance Sandbox Design System

The native app's visual and interaction standards. Source: `apple/Sources/FinancePresentation`
(logic and tokens, unit-tested on Linux) and `apple/App/Sources/DesignSystem` (SwiftUI).

## Colour

All colours are semantic roles (`ColorRole`) resolved per appearance from `ThemeTokens`:
light, dark, light with Increase Contrast, dark with Increase Contrast. Screens use `Palette`.

| Role | Light | Dark | Use |
|---|---|---|---|
| background | #F2F3F5 | #000000 | Page (true black on OLED) |
| backgroundSecondary | #F2F3F5 | #080808 | Behind grouped content |
| surface | #FFFFFF | #111111 | Cards, list rows |
| surfaceSecondary | #F2F3F5 | #181818 | Wells inside cards: tiles, icon circles |
| surfaceElevated | #FFFFFF | #202020 | Sheets, menus |
| border | #FFFFFF (none) | #292929 | Card outline |
| separator | #E3E5E8 | #222222 | Dividers |
| textPrimary | #0B0D0F | #FFFFFF | Text, balances |
| textSecondary | #5F6670 | #A1A1AA | Labels, captions |
| textMuted | #5F6670 | #8A8A93 | Footnotes, timestamps |
| positive | #007E05 | #00C805 | Gains |
| negative | #C23700 | #FF5000 | Losses |
| neutral | #5F6670 | #A1A1AA | No movement |
| warning | #A15C00 | #FFB020 | Caution |
| info | #0066D6 | #60A5FA | Notes |
| stamp | #6B4FBB | #B9A6F2 | "Simulated" mark |

The default performance palette (#00C805 / #FF5000) is used as-is on dark. On light the same hues
are darkened to reach 4.5:1, because #00C805 on white is 2.3:1. Tests check every text role
reaches 4.5:1 (7:1 for text with Increase Contrast) on every surface, and chart series reach 3:1.

### Premium dark

Dark is designed on its own, not inverted from light:

- **Canvas and layers.** The page is pure black. Charcoal is kept for raised things, and each layer
  is a step lighter than the one below: page #000000, cards #111111, wells #181818, sheets #202020.
- **Outlines, not glow.** Dark cards carry a 1 pt #292929 border (`cardSurface()`), because a
  shadow is invisible on black. Light cards have no outline (the border token is the card colour),
  so light mode looks exactly as before.
- **Native lists match the cards.** Every `List` and `Form` puts its rows on `surface` and its page
  on `background`, so Profile, lessons and forms use the same charcoal as the cards, not the
  system grey.
- **Figures.** Balances are white; labels are #A1A1AA; gains #00C805 and losses #FF5000, always with
  a sign, arrow or word as well.
- **Charts.** No grid or axes, a dotted baseline at the range's start, a vivid line in the range's
  performance colour over a soft fade, and a thin crosshair. The selected value is shown in the
  header in white.
- **Materials.** Only where content scrolls under chrome: the tab bar, navigation bar, and the
  asset page's Trade bar use the system's translucent material. Cards are opaque so figures stay
  readable.
- **Muted text.** The brief suggests #71717A; that is 3.4:1 on sheets (#202020), so muted text is
  #8A8A93, which stays at 4.5:1 or better on every dark layer.
- **Increase Contrast** keeps the black canvas, brightens secondary text to #D4D4D8 and makes
  borders and dividers clearly visible (3:1 or better).
- **Switching.** Light and dark cross-fade when the appearance changes; with Reduce Motion they
  switch instantly. The choice and the accent are stored on the device and restored on launch.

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

See [motion-system.md](motion-system.md): tokens (`MotionToken`), presets (`Motion.*`),
transitions, haptic events, press styles and the Reduce Motion rules. In short: every animation
uses a token through `.motion`, `withMotion` or `.motionTransition`, which apply Reduce Motion;
haptics go through `.haptic(_:trigger:)`, which respects the Haptics setting; and nothing claims
success before the engine has confirmed it.

## Content standards

`ContentStandards` holds empty, validation, success, failure, loading, simulation and action copy.
Orders are always "simulated orders"; nothing implies real money or securities.

## Accessibility

Dynamic Type everywhere; colour never the only cue (signs, arrows, words); charts have spoken
summaries and an adjustable action; the ring has a legend; the swipe has a button and a VoiceOver
action; Increase Contrast swaps to the high-contrast tokens.
