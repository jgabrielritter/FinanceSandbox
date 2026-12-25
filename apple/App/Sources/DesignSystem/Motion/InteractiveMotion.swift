import SwiftUI
import FinancePresentation

/// Press feedback for custom buttons and round shortcuts: a slight scale, no bounce.
struct PressableButtonStyle: ButtonStyle {
    @Environment(\.reducedMotion) private var reducedMotion

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .scaleEffect(configuration.isPressed && !reducedMotion ? MotionScale.buttonPressed : 1)
            .opacity(configuration.isPressed ? MotionScale.pressedOpacity : 1)
            .animation(MotionToken.press.animation(reduced: reducedMotion), value: configuration.isPressed)
    }
}

/// Press feedback for whole cards that open something: they sink a little and the surface lifts
/// a shade, like pressing a physical card. The label keeps its own look otherwise.
struct PressableCardStyle: ButtonStyle {
    var cornerRadius: CGFloat = Radius.card
    @Environment(\.reducedMotion) private var reducedMotion

    func makeBody(configuration: Configuration) -> some View {
        let pressed = configuration.isPressed
        configuration.label
            .overlay {
                RoundedRectangle(cornerRadius: cornerRadius, style: .continuous)
                    .fill(Palette.textPrimary.opacity(pressed ? 0.05 : 0))
                    .allowsHitTesting(false)
            }
            .scaleEffect(pressed && !reducedMotion ? MotionScale.cardPressed : 1)
            .animation(MotionToken.press.animation(reduced: reducedMotion), value: pressed)
    }
}

/// Press feedback for rows inside a card: the row dims while held.
struct PressableRowStyle: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .opacity(configuration.isPressed ? 0.6 : 1)
            .contentShape(Rectangle())
    }
}

extension ButtonStyle where Self == PressableCardStyle {
    static var pressableCard: PressableCardStyle { PressableCardStyle() }
    static func pressableCard(cornerRadius: CGFloat) -> PressableCardStyle { PressableCardStyle(cornerRadius: cornerRadius) }
}

extension ButtonStyle where Self == PressableRowStyle {
    static var pressableRow: PressableRowStyle { PressableRowStyle() }
}

/// A short horizontal shake, for an invalid entry. Used only together with a written error, never
/// on its own, and not at all with Reduce Motion.
struct ShakeEffect: GeometryEffect {
    var travel = CGFloat(MotionScale.shakeDistance)
    var shakes = CGFloat(MotionScale.shakeCount)
    var animatableData: CGFloat

    func effectValue(size: CGSize) -> ProjectionTransform {
        ProjectionTransform(CGAffineTransform(translationX: travel * sin(animatableData * .pi * 2 * shakes), y: 0))
    }
}

extension View {
    /// Shakes once each time `trigger` increases.
    func shake(trigger: Int) -> some View { modifier(ShakeModifier(trigger: trigger)) }

    /// A brief tint behind a figure when it rises or falls, in the gain or loss colour. The figure
    /// already shows the new exact value; the tint only draws the eye to the change.
    func valueChangeHighlight(_ value: Int) -> some View { modifier(ValueChangeHighlight(value: value)) }
}

private struct ShakeModifier: ViewModifier {
    let trigger: Int
    @Environment(\.reducedMotion) private var reducedMotion

    func body(content: Content) -> some View {
        content
            .modifier(ShakeEffect(animatableData: reducedMotion ? 0 : CGFloat(trigger)))
            .animation(reducedMotion ? nil : .linear(duration: 0.36), value: trigger)
    }
}

private struct ValueChangeHighlight: ViewModifier {
    let value: Int
    @Environment(\.reducedMotion) private var reducedMotion
    @State private var change: ValueChange?
    @State private var strength = 0.0

    func body(content: Content) -> some View {
        content
            .background {
                RoundedRectangle(cornerRadius: Radius.small, style: .continuous)
                    .fill(color.opacity(0.16 * strength))
                    .padding(.horizontal, -Spacing.xs)
                    .allowsHitTesting(false)
                    .accessibilityHidden(true)
            }
            .onChange(of: value) { old, new in
                guard !reducedMotion, let direction = ValueChange(from: old, to: new) else { return }
                change = direction
                // In, then out: two state-driven steps, no timers.
                withAnimation(.easeOut(duration: 0.15)) { strength = 1 } completion: {
                    withAnimation(.easeInOut(duration: 0.6)) { strength = 0 }
                }
            }
    }

    private var color: Color {
        switch change {
        case .increased?: return Palette.positive
        case .decreased?: return Palette.negative
        case nil: return .clear
        }
    }
}

/// A row of chips with a selection indicator that slides to the chosen one.
/// Used for timeframes, filters and steps; selection changes play a selection haptic.
struct ChipSelectionIndicator: View {
    let namespace: Namespace.ID

    var body: some View {
        Capsule()
            .fill(Palette.accent)
            .matchedGeometryEffect(id: "chip.selection", in: namespace)
    }
}
