import SwiftUI
import FinancePresentation

/// Haptics for the app's moments (`HapticEvent` in FinancePresentation says which feedback each
/// one uses). Built on SwiftUI's `sensoryFeedback`, so a haptic is tied to the state change that
/// earned it, and every one respects Profile › Haptic feedback.
enum HapticManager {
    static var isEnabled: Bool { ThemeManager.shared.hapticsEnabled }
}

extension HapticEvent.Feedback {
    var sensoryFeedback: SensoryFeedback {
        switch self {
        case .lightImpact: return .impact(weight: .light)
        case .mediumImpact: return .impact(weight: .medium)
        case .selection: return .selection
        case .success: return .success
        case .warning: return .warning
        case .error: return .error
        }
    }
}

extension View {
    /// Plays `event` whenever `trigger` changes.
    func haptic<T: Equatable>(_ event: HapticEvent, trigger: T) -> some View {
        sensoryFeedback(event.feedback.sensoryFeedback, trigger: trigger) { _, _ in HapticManager.isEnabled }
    }

    /// Plays `event` when `trigger` changes and `condition(old, new)` says the change is meaningful.
    func haptic<T: Equatable>(_ event: HapticEvent, trigger: T, when condition: @escaping (T, T) -> Bool) -> some View {
        sensoryFeedback(event.feedback.sensoryFeedback, trigger: trigger) { old, new in HapticManager.isEnabled && condition(old, new) }
    }

    /// Picks the event from the change (for example correct or incorrect), or none.
    func haptic<T: Equatable>(trigger: T, _ event: @escaping (T, T) -> HapticEvent?) -> some View {
        sensoryFeedback(trigger: trigger) { old, new in
            guard HapticManager.isEnabled, let chosen = event(old, new) else { return nil }
            return chosen.feedback.sensoryFeedback
        }
    }
}
