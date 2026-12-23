import Foundation
import FinanceDomain

/// One point on a chart: a date and a value in dollars.
public struct ChartPoint: Hashable, Sendable, Identifiable {
    public var date: SimDate
    public var value: Double
    public var id: Int { date.dayNumber }
    public var x: Int { date.dayNumber }

    public init(date: SimDate, value: Double) {
        self.date = date
        self.value = value
    }

    public init(date: SimDate, cents: Cents) {
        self.init(date: date, value: Double(cents.rawValue) / 100)
    }
}

/// A moving average line computed from the series' own closes.
public struct MovingAverage: Hashable, Sendable, Identifiable {
    public var window: Int
    public var points: [ChartPoint]
    public var id: Int { window }
    public var label: String { "\(window)-day average" }
}

public enum ChartSeries {
    /// The points inside a range ending today.
    public static func slice(_ points: [ChartPoint], range: ChartRange, today: SimDate) -> [ChartPoint] {
        guard let days = range.days else { return points.filter { $0.date <= today } }
        let start = today.adding(days: -days)
        return points.filter { $0.date >= start && $0.date <= today }
    }

    /// The point closest to an x position (a day number), for touch inspection.
    public static func nearest(_ points: [ChartPoint], toX x: Int) -> ChartPoint? {
        guard !points.isEmpty else { return nil }
        var low = 0, high = points.count - 1
        while low < high {
            let mid = (low + high) / 2
            if points[mid].x < x { low = mid + 1 } else { high = mid }
        }
        if low > 0 && abs(points[low - 1].x - x) <= abs(points[low].x - x) { return points[low - 1] }
        return points[low]
    }

    public struct Change: Hashable, Sendable {
        public var start: ChartPoint
        public var end: ChartPoint
        public var amount: Double { end.value - start.value }
        /// Basis points, rounded; nil when the start is zero.
        public var bps: Int? { start.value == 0 ? nil : Int((amount / abs(start.value) * 10_000).rounded()) }
        public var direction: PerformanceDirection { PerformanceDirection(from: start.value, to: end.value) }
        public var amountCents: Cents { Cents(Int((amount * 100).rounded())) }
    }

    /// From the first point to `upTo` (the selected point) or the last point.
    public static func change(_ points: [ChartPoint], upTo selected: ChartPoint? = nil) -> Change? {
        guard let first = points.first, let last = selected ?? points.last, points.count >= 2 || selected != nil else { return nil }
        return Change(start: first, end: last)
    }

    /// Simple moving average over `window` observations. The first `window - 1` points have no value
    /// and are left out rather than padded.
    public static func movingAverage(_ points: [ChartPoint], window: Int) -> [ChartPoint] {
        guard window > 0, points.count >= window else { return [] }
        var result: [ChartPoint] = []
        result.reserveCapacity(points.count - window + 1)
        var sum = points[0..<window].reduce(0) { $0 + $1.value }
        result.append(ChartPoint(date: points[window - 1].date, value: sum / Double(window)))
        for i in window..<points.count {
            sum += points[i].value - points[i - window].value
            result.append(ChartPoint(date: points[i].date, value: sum / Double(window)))
        }
        return result
    }

    /// The 20- and 50-day averages that the full history supports, trimmed to the visible range.
    /// Computed over the full history so the line is right from the first visible day.
    public static func movingAverages(_ full: [ChartPoint], visible: [ChartPoint], windows: [Int] = [20, 50]) -> [MovingAverage] {
        guard let start = visible.first?.date, let end = visible.last?.date else { return [] }
        return windows.compactMap { window in
            let line = movingAverage(full, window: window).filter { $0.date >= start && $0.date <= end }
            return line.count >= 2 ? MovingAverage(window: window, points: line) : nil
        }
    }

    /// Lower and upper bounds with a little padding so a flat line does not sit on the frame.
    public static func domain(_ series: [[ChartPoint]]) -> ClosedRange<Double>? {
        let values = series.flatMap { $0.map(\.value) }
        guard let low = values.min(), let high = values.max() else { return nil }
        let pad = max((high - low) * 0.08, max(abs(high), 1) * 0.002)
        return (low - pad)...(high + pad)
    }
}
