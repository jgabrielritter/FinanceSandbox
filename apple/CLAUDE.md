# Native app: working rules

- The design system is in `docs/design/design-system.md`; motion and haptics are in
  `docs/design/motion-system.md`. New screens and components follow both.
- Animate only through the motion system: `.motion(Motion.x, value:)`, `withMotion(Motion.x, reduced:)`,
  `$binding.motion(Motion.x, reduced:)` and `.motionTransition(_:)`. No raw durations, no timers to
  sequence animations, no animation on scroll, nothing that loops.
- Haptics only through `.haptic(_:trigger:)` with a `HapticEvent`. Success feedback only after the
  engine has confirmed the action.
- Motion is presentation: never delay or change a calculation, a save or an order for it, and never
  show a figure that isn't the exact current value.
- Test rules that don't need SwiftUI in `FinancePresentation` (`swift test`, runs on Linux).
