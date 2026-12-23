import Foundation
import FinanceDomain

/// Gain, loss or no meaningful movement. Colour follows this, and so do the words and symbols
/// that go with it, so performance is never shown by colour alone.
public enum PerformanceDirection: String, Sendable, Hashable, CaseIterable {
    case up, down, flat

    public init(cents: Cents) {
        self = cents.rawValue > 0 ? .up : cents.rawValue < 0 ? .down : .flat
    }

    /// Basis points; anything under half a basis point either way is flat.
    public init(bps: Int) {
        self = bps > 0 ? .up : bps < 0 ? .down : .flat
    }

    public init(from start: Double, to end: Double) {
        let delta = end - start
        let tolerance = max(abs(start), 1) * 0.000_05
        self = delta > tolerance ? .up : delta < -tolerance ? .down : .flat
    }

    /// An SF Symbol that carries the direction without colour.
    public var symbol: String {
        switch self {
        case .up: return "arrowtriangle.up.fill"
        case .down: return "arrowtriangle.down.fill"
        case .flat: return "minus"
        }
    }

    /// Spoken by VoiceOver before the amount.
    public var spokenWord: String {
        switch self {
        case .up: return "up"
        case .down: return "down"
        case .flat: return "unchanged"
        }
    }

    public var sign: String {
        switch self {
        case .up: return "+"
        case .down: return "−"
        case .flat: return ""
        }
    }
}

public enum PerformanceText {
    /// "+$12.30" / "−$4.10" / "$0.00".
    public static func money(_ amount: Cents) -> String {
        let direction = PerformanceDirection(cents: amount)
        return direction.sign + MoneyFormat.string(Cents(abs(amount.rawValue)))
    }

    /// "+1.25%" / "−0.40%" / "0.00%".
    public static func percent(bps: Int, digits: Int = 2) -> String {
        PerformanceDirection(bps: bps).sign + MoneyMath.formatRate(abs(bps), digits: digits)
    }

    /// "+$12.30 (+1.25%)".
    public static func change(_ amount: Cents, bps: Int?) -> String {
        guard let bps else { return money(amount) }
        return "\(money(amount)) (\(percent(bps: bps)))"
    }

    /// "up $12.30, 1.25 percent" for VoiceOver.
    public static func spoken(_ amount: Cents, bps: Int?) -> String {
        let direction = PerformanceDirection(cents: amount)
        let value = MoneyFormat.string(Cents(abs(amount.rawValue)))
        let rate = bps.map { ", \(MoneyMath.formatRate(abs($0), digits: 2).replacingOccurrences(of: "%", with: " percent"))" } ?? ""
        return direction == .flat ? "unchanged, \(value)" : "\(direction.spokenWord) \(value)\(rate)"
    }
}
