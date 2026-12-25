import Foundation

/// The moments that earn a haptic, and the native feedback each one uses. Haptics confirm what
/// the learner did or what the engine decided; they are never played while scrolling or for
/// changes the learner didn't cause. All of them are optional (Profile › Haptic feedback).
public enum HapticEvent: String, CaseIterable, Sendable {
    case buttonPress
    case watchlistToggle
    /// A chart crosshair moving to a new stretch of the chart (see `ChartScrubHaptics`).
    case chartSelection
    /// A segmented choice, chip or timeframe.
    case selectionChange
    /// The swipe reached the end of its track, or another deliberate confirmation.
    case importantConfirmation
    /// The engine filled or accepted an order, or a transfer posted.
    case transactionSuccess
    /// The engine or validation refused a transaction.
    case transactionFailure
    case exerciseCompletion
    case answerCorrect
    /// Gentler than an error: a wrong answer is part of learning.
    case answerIncorrect

    public enum Feedback: Equatable, Sendable {
        case lightImpact, mediumImpact, selection, success, warning, error
    }

    public var feedback: Feedback {
        switch self {
        case .buttonPress, .watchlistToggle: return .lightImpact
        case .chartSelection, .selectionChange: return .selection
        case .importantConfirmation: return .mediumImpact
        case .transactionSuccess, .exerciseCompletion, .answerCorrect: return .success
        case .transactionFailure: return .error
        case .answerIncorrect: return .warning
        }
    }
}

/// Decides when chart scrubbing earns a selection tick. A tick for every point would buzz
/// continuously on a dense chart; instead the chart is split into about `ticksAcross` stretches and
/// the finger feels a tick on touching down, on entering a new stretch, and at each end of the data.
public struct ChartScrubHaptics: Equatable, Sendable {
    public static let ticksAcross = 12

    public private(set) var lastBucket: Int?

    public init() {}

    /// The number of points in each stretch, so a full sweep gives about `ticksAcross` ticks.
    public static func stride(count: Int) -> Int { max(1, Int((Double(count) / Double(ticksAcross)).rounded(.up))) }

    /// Call with the selected index (nil when the finger lifts). Returns true when a tick should play.
    public mutating func select(index: Int?, count: Int) -> Bool {
        guard let index, count > 0 else { lastBucket = nil; return false }
        let clamped = min(max(index, 0), count - 1)
        // Ends get their own bucket so reaching the first or last close always ticks once.
        let bucket = clamped == 0 ? -1 : clamped == count - 1 ? Int.max : clamped / Self.stride(count: count)
        defer { lastBucket = bucket }
        // The first touch ticks, so the learner feels the chart take hold.
        guard let previous = lastBucket else { return true }
        return previous != bucket
    }
}

/// The direction a figure moved, for a brief highlight behind it. Presentation only: the figure
/// itself is already the new, exact value.
public enum ValueChange: Equatable, Sendable {
    case increased, decreased

    public init?(from old: Int, to new: Int) {
        if new > old { self = .increased } else if new < old { self = .decreased } else { return nil }
    }
}
