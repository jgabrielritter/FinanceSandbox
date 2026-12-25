import SwiftUI
import FinancePresentation

/// SwiftUI animations for the motion tokens (`FinancePresentation/Motion/MotionTokens.swift`).
///
/// Prefer the helpers below to raw `Animation`s: `.motion(_:value:)`, `withMotion(_:reduced:_:)`
/// and `Binding.motion(_:reduced:)` apply Reduce Motion for you, replacing movement with a short
/// fade or no animation at all, as the token says.
extension MotionToken {
    /// The animation with full motion.
    var animation: Animation { Self.animation(duration: duration, curve: curve) }

    /// The animation after Reduce Motion: this token, a short fade, or nil (the change is instant).
    func animation(reduced: Bool) -> Animation? {
        resolved(reduceMotion: reduced).map { Self.animation(duration: $0.duration, curve: $0.curve) }
    }

    static func animation(duration: Double, curve: Curve) -> Animation {
        switch curve {
        case .easeOut: return .easeOut(duration: duration)
        case .easeInOut: return .easeInOut(duration: duration)
        case .smooth: return .smooth(duration: duration)
        case .spring(let response, let damping): return .spring(response: response, dampingFraction: damping)
        }
    }
}

/// Named presets, for reading code. Each is a token's full-motion animation; use them through the
/// helpers so Reduce Motion still applies.
enum Motion {
    /// Toggles, selection indicators and icon swaps.
    static let interaction = MotionToken.micro
    /// Buttons and cards pressed down.
    static let press = MotionToken.press
    /// Cards appearing, expanding and collapsing; rows inserted and removed.
    static let card = MotionToken.card
    /// Stages of a flow and section changes.
    static let navigation = MotionToken.navigation
    /// Chart drawing, timeframe changes and allocation updates.
    static let chart = MotionToken.chart
    /// Banners and overlays.
    static let modal = MotionToken.modal
    /// A confirmed order or completed exercise.
    static let success = MotionToken.success
    /// Balances and figures.
    static let value = MotionToken.value
    /// Content replacing a placeholder.
    static let loading = MotionToken.loading

    /// While a finger drags something (the swipe to confirm): follows the finger closely.
    static let interactive = Animation.interactiveSpring(response: 0.22, dampingFraction: 0.86)
}

/// `withAnimation` for a token, honouring Reduce Motion.
@discardableResult
func withMotion<Result>(_ token: MotionToken, reduced: Bool, _ body: () throws -> Result) rethrows -> Result {
    try withAnimation(token.animation(reduced: reduced), body)
}

extension View {
    /// Animates changes to `value` with a token, honouring Reduce Motion from the environment.
    func motion<V: Equatable>(_ token: MotionToken, value: V) -> some View {
        modifier(MotionAnimationModifier(token: token, value: value))
    }
}

private struct MotionAnimationModifier<V: Equatable>: ViewModifier {
    let token: MotionToken
    let value: V
    @Environment(\.reducedMotion) private var reducedMotion

    func body(content: Content) -> some View {
        content.animation(token.animation(reduced: reducedMotion), value: value)
    }
}

extension Binding {
    /// A binding whose changes animate with a token (disclosure groups, pickers).
    func motion(_ token: MotionToken, reduced: Bool) -> Binding<Value> {
        animation(token.animation(reduced: reduced))
    }
}
