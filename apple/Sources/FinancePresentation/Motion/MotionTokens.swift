import Foundation

/// The kinds of motion in Finance Sandbox, from the smallest acknowledgement to a completed order.
///
/// Every animation in the app belongs to one of these, so similar things move the same way. The
/// values live here, without SwiftUI, so the rules (durations, curves, what Reduce Motion does) are
/// unit-tested on Linux with the engine. `apple/App/Sources/DesignSystem/Motion` turns them into
/// SwiftUI animations and transitions.
public enum MotionToken: String, CaseIterable, Sendable {
    /// Toggles, selection indicators, icon swaps.
    case micro
    /// A button or card pressed down and released.
    case press
    /// Cards appearing, expanding, collapsing; list rows inserted or removed.
    case card
    /// Moving between stages of a flow, switching sections.
    case navigation
    /// Chart drawing, timeframe changes, allocation updates.
    case chart
    /// Overlays and banners that appear over or within a screen.
    case modal
    /// A confirmed order or a completed exercise.
    case success
    /// A balance or figure that changed.
    case value
    /// Replacing a placeholder with content.
    case loading

    /// How the motion accelerates. Springs settle naturally and can be interrupted mid-flight.
    public enum Curve: Equatable, Sendable {
        case easeOut
        case easeInOut
        case smooth
        /// `response` in seconds and `dampingFraction` (1 = no overshoot).
        case spring(response: Double, dampingFraction: Double)
    }

    /// What happens to this motion when Reduce Motion is on (the device setting or the profile's).
    public enum Reduced: Equatable, Sendable {
        /// The change happens at once.
        case instant
        /// Movement and scaling are dropped; a short cross-fade remains, so the change is still seen.
        case fade
    }

    public var duration: Double {
        switch self {
        case .micro: return 0.16
        case .press: return 0.14
        case .card: return 0.26
        case .navigation: return 0.32
        case .chart: return 0.45
        case .modal: return 0.30
        case .success: return 0.55
        case .value: return 0.32
        case .loading: return 0.25
        }
    }

    public var curve: Curve {
        switch self {
        case .micro, .press: return .easeOut
        case .card: return .spring(response: duration, dampingFraction: 0.86)
        case .navigation: return .smooth
        case .chart: return .easeInOut
        case .modal: return .smooth
        case .success: return .spring(response: duration, dampingFraction: 0.72)
        case .value: return .smooth
        case .loading: return .easeOut
        }
    }

    public var reduced: Reduced {
        switch self {
        // Small acknowledgements and number changes happen at once; a fade would only add delay.
        case .micro, .press, .value: return .instant
        // Things that appear or change place keep a short fade, so the change is not missed.
        case .card, .navigation, .chart, .modal, .success, .loading: return .fade
        }
    }

    /// The cross-fade used in place of movement when motion is reduced.
    public static let reducedFadeDuration = 0.2

    /// The motion to run: this token, a plain fade, or nothing.
    public func resolved(reduceMotion: Bool) -> Resolved? {
        guard reduceMotion else { return Resolved(duration: duration, curve: curve, movement: true) }
        switch reduced {
        case .instant: return nil
        case .fade: return Resolved(duration: Self.reducedFadeDuration, curve: .easeInOut, movement: false)
        }
    }

    /// A motion after Reduce Motion is applied.
    public struct Resolved: Equatable, Sendable {
        public let duration: Double
        public let curve: Curve
        /// False when only opacity may change (no slide, scale, bounce or rotation).
        public let movement: Bool
    }
}

/// How far a pressed control shrinks, and how strongly a highlight shows. Kept small: feedback,
/// not decoration.
public enum MotionScale {
    /// Buttons and round shortcuts.
    public static let buttonPressed = 0.97
    /// Whole cards, which are larger, so they move less.
    public static let cardPressed = 0.985
    /// Opacity of a pressed control.
    public static let pressedOpacity = 0.85
    /// Offset in points of an entering card or banner.
    public static let entranceOffset = 8.0
    /// How far an invalid field shakes, in points, and how many times.
    public static let shakeDistance = 6.0
    public static let shakeCount = 3
}
