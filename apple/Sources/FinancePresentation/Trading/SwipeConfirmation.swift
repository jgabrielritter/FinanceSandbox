import Foundation

/// The swipe-up confirmation's state. The gesture must travel most of the track and be released
/// there; once it fires it stays locked, so one swipe (or a swipe plus a tap on the button) can
/// submit only once.
public struct SwipeConfirmation: Equatable, Sendable {
    public enum Phase: Equatable, Sendable { case idle, dragging, confirmed }

    /// Fraction of the track that must be covered before release.
    public static let threshold = 0.85

    public private(set) var phase: Phase = .idle
    /// 0...1 along the track.
    public private(set) var progress: Double = 0

    public init() {}

    public var isLocked: Bool { phase == .confirmed }

    /// While the finger moves. Returns true when it crosses the threshold (for a haptic tick).
    @discardableResult
    public mutating func drag(to fraction: Double) -> Bool {
        guard !isLocked else { return false }
        let before = progress
        progress = min(max(fraction, 0), 1)
        phase = .dragging
        return before < Self.threshold && progress >= Self.threshold
    }

    /// On release. Returns true exactly once, when the swipe confirms.
    public mutating func release() -> Bool {
        guard !isLocked else { return false }
        if progress >= Self.threshold {
            phase = .confirmed
            progress = 1
            return true
        }
        phase = .idle
        progress = 0
        return false
    }

    /// The accessible button (or VoiceOver's activate) confirms directly. Returns true once.
    public mutating func confirmWithoutGesture() -> Bool {
        guard !isLocked else { return false }
        phase = .confirmed
        progress = 1
        return true
    }

    /// After a failed submission, so the learner can try again with their input kept.
    public mutating func reset() {
        phase = .idle
        progress = 0
    }
}
