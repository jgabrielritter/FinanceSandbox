import SwiftUI

/// Whether motion should be reduced: the device's Reduce Motion, or the profile's "Reduce motion".
private struct ReducedMotionKey: EnvironmentKey {
    static let defaultValue = false
}

extension EnvironmentValues {
    var reducedMotion: Bool {
        get { self[ReducedMotionKey.self] }
        set { self[ReducedMotionKey.self] = newValue }
    }
}

/// Motion tokens. Short and calm: motion confirms an action or explains a change, never decorates.
enum Motion {
    static let quick = Animation.easeOut(duration: 0.18)
    static let standard = Animation.smooth(duration: 0.32)
    static let chart = Animation.easeInOut(duration: 0.4)
    static let emphasis = Animation.spring(response: 0.42, dampingFraction: 0.82)

    /// The animation, or nil when motion is reduced (changes then happen at once).
    static func animation(_ animation: Animation, reduced: Bool) -> Animation? { reduced ? nil : animation }
}

extension View {
    /// Haptic feedback that respects the Haptics setting.
    func appHaptic<T: Equatable>(_ feedback: SensoryFeedback, trigger: T) -> some View {
        sensoryFeedback(feedback, trigger: trigger) { _, _ in ThemeManager.shared.hapticsEnabled }
    }

    /// Haptic feedback when `condition` says the change is meaningful.
    func appHaptic<T: Equatable>(_ feedback: SensoryFeedback, trigger: T, when condition: @escaping (T, T) -> Bool) -> some View {
        sensoryFeedback(feedback, trigger: trigger) { old, new in ThemeManager.shared.hapticsEnabled && condition(old, new) }
    }

    /// `withAnimation` only when motion is allowed.
    func animate<V: Equatable>(_ animation: Animation, value: V, reduced: Bool) -> some View {
        self.animation(reduced ? nil : animation, value: value)
    }
}

/// Press feedback for custom buttons: a slight scale, no bounce.
struct PressableButtonStyle: ButtonStyle {
    @Environment(\.reducedMotion) private var reducedMotion

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .scaleEffect(configuration.isPressed && !reducedMotion ? 0.97 : 1)
            .opacity(configuration.isPressed ? 0.85 : 1)
            .animation(reducedMotion ? nil : Motion.quick, value: configuration.isPressed)
    }
}
