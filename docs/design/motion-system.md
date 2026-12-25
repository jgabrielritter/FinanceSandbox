# Finance Sandbox Motion System

How the native app moves, and the rules every new screen follows. Part of the
[design system](design-system.md).

**Every animation has a job.** Motion confirms something the learner did, explains a change in
their numbers, or carries them from one step to the next. Nothing loops, nothing plays on scroll,
and nothing waits on an animation to show a figure.

## Where it lives

| File | What it holds |
|---|---|
| `apple/Sources/FinancePresentation/Motion/MotionTokens.swift` | `MotionToken` (durations, curves, what Reduce Motion does), `MotionScale` (press scale, offsets, shake). No SwiftUI, tested on Linux. |
| `apple/Sources/FinancePresentation/Motion/HapticEvent.swift` | `HapticEvent` (which moments earn a haptic and which feedback), `ChartScrubHaptics` (when scrubbing ticks), `ValueChange`. Tested on Linux. |
| `apple/App/Sources/DesignSystem/Motion/AnimationPresets.swift` | Tokens as SwiftUI animations; `Motion.*` names; `.motion(_:value:)`, `withMotion(_:reduced:_:)`, `Binding.motion`. |
| `apple/App/Sources/DesignSystem/Motion/TransitionPresets.swift` | `MotionTransition` (card, banner, stage, feedback, fade) and `.motionTransition(_:)`. |
| `apple/App/Sources/DesignSystem/Motion/HapticManager.swift` | `.haptic(_:trigger:)` and variants, built on `sensoryFeedback`, gated by Profile › Haptic feedback. |
| `apple/App/Sources/DesignSystem/Motion/InteractiveMotion.swift` | `PressableButtonStyle`, `PressableCardStyle`, `PressableRowStyle`, `.shake(trigger:)`, `.valueChangeHighlight(_:)`, `ChipSelectionIndicator`. |
| `apple/App/Sources/DesignSystem/Motion/MotionAccessibility.swift` | The `reducedMotion` environment value and `AccessibilityAnnouncer`. |

Tests: `apple/Tests/FinancePresentationTests/MotionTests.swift`.

## Tokens

| Token | Duration | Curve | With Reduce Motion | Used for |
|---|---:|---|---|---|
| `micro` (`Motion.interaction`) | 160 ms | ease out | instant | toggles, chip and step indicators, icon swaps |
| `press` (`Motion.press`) | 140 ms | ease out | instant | buttons and cards pressed down |
| `card` (`Motion.card`) | 260 ms | spring, damping 0.86 | 200 ms fade | cards entering, expanding, rows inserted or removed |
| `navigation` (`Motion.navigation`) | 320 ms | smooth | 200 ms fade | order ticket stages, exercise steps, start/game, theme cross-fade |
| `chart` (`Motion.chart`) | 450 ms | ease in-out | 200 ms fade | line draw-in, timeframe cross-fade, ring sweep |
| `modal` (`Motion.modal`) | 300 ms | smooth | 200 ms fade | banners and inline messages |
| `success` (`Motion.success`) | 550 ms | spring, damping 0.72 | 200 ms fade | result mark and summary |
| `value` (`Motion.value`) | 320 ms | smooth | instant | balances, progress bars |
| `loading` (`Motion.loading`) | 250 ms | ease out | 200 ms fade | content replacing a placeholder |

Press scale is 0.97 for buttons and 0.985 for whole cards. Entering things move 8 points at most.

## Rules for new code

1. **Use a token, never a raw duration.** `.motion(Motion.card, value: x)`, `withMotion(Motion.interaction, reduced: reducedMotion) { … }`,
   `$binding.motion(Motion.card, reduced: reducedMotion)`. These apply Reduce Motion for you.
2. **Transitions through `.motionTransition(_:)`.** With Reduce Motion they become a plain fade.
3. **Haptics through `.haptic(_:trigger:)`.** Pick the `HapticEvent`, not a raw `SensoryFeedback`.
   Trigger on the state change that earned it (a counter of refusals, the engine's result), never
   on scrolling or on values the learner didn't change.
4. **Presentation only.** Animations never delay, batch or alter a calculation, a save or an
   order. Figures are set to their exact new value at once; `MoneyText` rolls the digits with
   `numericText`, which never shows amounts in between.
5. **Never claim success early.** Success haptics and marks play only after the engine has
   accepted the order or submission (`ResultStateView`, `ExerciseWork.completions`).
6. **No timers to sequence animations.** Use state: `withAnimation(_:completion:)`, a shared
   spring, or a trigger value.
7. **Animate on change, not on scroll.** Pages animate in once (`CardPage`), not as cards scroll
   into view. Lists animate inserts and removals only.
8. **Motion is never the only signal.** Every state change also has words, a symbol or a spoken
   announcement.
9. **Native first.** Navigation pushes, sheets, the tab bar, the sidebar, menus and dialogs use the
   system's own animations and gestures.

## What moves where

**Navigation.** Native push and back-swipe everywhere. The start screen, the game and the blocked
state cross-fade. Pages fade and rise 8 points the first time they appear. The order ticket moves
edit → review → result like pages, with a short horizontal slide. Exercise steps animate, and the
step highlight slides to the current step.

**Figures.** Money rolls to the new value (`numericText`). Net worth briefly tints green or red
behind the figure when it rises or falls. While a chart is scrubbed, its header follows the
finger with no animation, so it never lags.

**Charts.** The line draws in from the left on first appearance. Changing timeframe cross-fades to
the new range: one range is never morphed into another, which would draw prices that never
existed. A new close in the same range moves the line in place. The selected point has a soft
halo. Scrubbing ticks on touch-down, about twelve times across the chart, and at the first and
latest close (`ChartScrubHaptics`). The allocation ring sweeps in clockwise once; the selected
slice steps out and the others dim; allocation changes animate between the real values.

**Cards and controls.** Cards that open something sink slightly and lift a shade when pressed;
rows dim. Timeframe and filter chips slide their selected fill. Watchlist plus turns into a
checkmark with a symbol replace, a light haptic and a spoken confirmation; watchlist rows leave
smoothly. Explanations expand with the card spring.

**Trading.** Buy and Sell are two labelled choices with a sliding tint (gain colour for buy, loss
for sell) and a selection haptic. The amount field is outlined while typing and in the loss
colour when refused; a refusal shakes the field once, plays the error haptic and keeps the entry.
The swipe follows the finger directly, gives a medium impact at the threshold, and springs back if
released early. It locks after one confirmation, so neither a second swipe nor the button can
place a second order. The result mark and its summary rise on one spring; success or error is
played only then, and announced to VoiceOver.

**Learning.** A checked answer reveals its feedback (never before submitting), with a success
haptic when right and a gentle warning when not. Completing a lesson or submitting an exercise
plays the success haptic and is announced.

**Theme.** Light, dark, Market Adaptive and accent changes cross-fade every surface at once; with
Reduce Motion they switch instantly.

## Haptics

| Event | Feedback |
|---|---|
| `buttonPress`, `watchlistToggle` | light impact |
| `chartSelection`, `selectionChange` | selection |
| `importantConfirmation` (swipe threshold) | medium impact |
| `transactionSuccess`, `exerciseCompletion`, `answerCorrect` | success |
| `transactionFailure` | error |
| `answerIncorrect` | warning |

All haptics are optional: Profile › Accessibility › Haptic feedback.

## Reduce Motion

`AppearanceModifier` sets `reducedMotion` from the device's Reduce Motion or the profile's
"Reduce motion". Then: nothing slides, scales, bounces or sweeps; things that appear fade in 200
ms; figures, presses and selection indicators change at once; the chart line and ring are simply
there; the order ticket's stages fade; the field shake is off. Haptics and announcements are
unchanged, because they are feedback, not movement. The profile's "Reduce motion" also turns off
the system's own animations inside the app.

## Performance

- Only opacity, offset, scale and masks animate; no blurs, no continuous effects.
- Nothing repeats forever. The swipe's chevron nudges twice when the review appears, then stops.
- The chart's draw-in is a mask on the existing chart, not a second render; scrub haptics are
  computed from the selected index with no timers.
- Sparklines in long lists are not animated.
- Value highlights run two short state-driven steps and stop.

## Not done, and why

- **Skeleton loaders.** The app is local-only: everything loads from the device in one step, so
  there is nothing to show a skeleton for. The start-up progress view cross-fades away.
- **Candlesticks.** The simulator has one synthetic close per weekday, no open, high or low, so
  there is nothing honest to draw.
- **Custom tab bar and zoom transitions.** The native tab bar, sidebar and push are kept, so system
  gestures and accessibility behave as people expect.
