import SwiftUI
import FinancePresentation

/// How views enter and leave. With Reduce Motion every transition becomes a plain cross-fade, so
/// nothing slides or scales but the change is still visible.
enum MotionTransition {
    /// A card or empty state appearing in place of other content.
    case card
    /// A banner or inline message appearing at the top of a page.
    case banner
    /// The next stage of a flow (order ticket: edit, review, result).
    case stage
    /// Feedback revealed after an action (an answer checked, a lesson completed).
    case feedback
    /// Plain fade.
    case fade

    var full: AnyTransition {
        let offset = CGFloat(MotionScale.entranceOffset)
        switch self {
        case .card:
            return .opacity.combined(with: .scale(scale: 0.98))
        case .banner:
            return .opacity.combined(with: .offset(y: -offset))
        case .stage:
            return .asymmetric(insertion: .opacity.combined(with: .offset(x: offset * 3)),
                               removal: .opacity.combined(with: .offset(x: -offset * 3)))
        case .feedback:
            return .opacity.combined(with: .offset(y: offset))
        case .fade:
            return .opacity
        }
    }
}

extension View {
    /// A transition from the motion system. The animation comes from the change that inserts or
    /// removes the view (`withMotion` or `.motion(_:value:)` on a parent).
    func motionTransition(_ transition: MotionTransition) -> some View {
        modifier(MotionTransitionModifier(transition: transition))
    }
}

private struct MotionTransitionModifier: ViewModifier {
    let transition: MotionTransition
    @Environment(\.reducedMotion) private var reducedMotion

    func body(content: Content) -> some View {
        content.transition(reducedMotion ? .opacity : transition.full)
    }
}
