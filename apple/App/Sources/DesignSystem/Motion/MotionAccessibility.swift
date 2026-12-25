import SwiftUI

/// Whether motion should be reduced: the device's Reduce Motion, or the profile's "Reduce motion".
/// Set once at the root (`AppearanceModifier`); every motion helper reads it, so screens never
/// check `accessibilityReduceMotion` themselves.
private struct ReducedMotionKey: EnvironmentKey {
    static let defaultValue = false
}

extension EnvironmentValues {
    var reducedMotion: Bool {
        get { self[ReducedMotionKey.self] }
        set { self[ReducedMotionKey.self] = newValue }
    }
}

/// Spoken updates for VoiceOver. Motion is never the only sign that something happened: a
/// completed order, a watchlist change or a submitted exercise is also announced.
enum AccessibilityAnnouncer {
    @MainActor
    static func announce(_ message: String) {
        AccessibilityNotification.Announcement(message).post()
    }
}
