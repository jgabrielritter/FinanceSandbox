import SwiftUI
import Charts
import FinanceDomain
import FinancePresentation

/// The interactive line chart used for portfolio and price history.
///
/// Minimal by default: no grid, no axes, a dotted line at the range's starting value, the line and
/// a soft fill in the performance colour of the range. Dragging (or VoiceOver's adjust gesture)
/// selects a point; the owner shows the selected value and date in its header.
///
/// Motion: the line draws in from the left the first time the chart appears; a new timeframe
/// cross-fades to the new data (never morphing one range into another, which would draw prices that
/// never existed); a new close added to the same range animates in place. Scrubbing gives a
/// selection tick on touch-down, every twelfth or so of the chart, and at the ends, never one per point.
struct PerformanceChart: View {
    let points: [ChartPoint]
    @Binding var selection: ChartPoint?
    var overlays: [MovingAverage] = []
    var height: CGFloat = Layout.chartHeight
    /// Spoken name, such as "Account value" or "ALPH closing price".
    var accessibilityTitle: String
    var valueFormatter: (Double) -> String = { MoneyFormat.string(Cents(Int(($0 * 100).rounded()))) }

    @Environment(\.reducedMotion) private var reducedMotion
    @State private var rawX: Int?
    /// False until the first appearance has drawn the line in.
    @State private var revealed = false
    @State private var scrubHaptics = ChartScrubHaptics()
    @State private var scrubTicks = 0

    private var lineColor: Color {
        Palette.performance(ChartSeries.change(points)?.direction ?? .flat)
    }

    private var yDomain: ClosedRange<Double> {
        ChartSeries.domain([points] + overlays.map(\.points)) ?? 0...1
    }

    private var xDomain: ClosedRange<Int> {
        let first = points.first?.x ?? 0
        let last = points.last?.x ?? 1
        return first...max(last, first + 1)
    }

    /// Changes when the range changes (its first close moves), not when a close is added.
    private var rangeIdentity: Int? { points.first?.x }

    var body: some View {
        ZStack {
            chart
                .chartXSelection(value: $rawX)
                .id(rangeIdentity)
                .transition(.opacity)
        }
        .frame(height: height)
        .mask(alignment: .leading) {
            // Draws the line in from the left on first appearance. Slightly larger than the chart so
            // the line's caps and the selected point are never clipped.
            GeometryReader { geo in
                Rectangle()
                    .frame(width: revealed ? geo.size.width + 24 : 0, height: geo.size.height + 24)
                    .offset(x: -12, y: -12)
            }
        }
        .onAppear {
            guard !revealed else { return }
            // With Reduce Motion the line is simply there; the page's own fade covers its arrival.
            if reducedMotion { revealed = true; return }
            withAnimation(Motion.chart.animation) { revealed = true }
        }
        .onChange(of: rawX) { _, x in
            selection = x.flatMap { ChartSeries.nearest(points, toX: $0) }
        }
        .onChange(of: points) { _, _ in selection = nil }
        .onChange(of: selection?.x) { _, x in
            let index = x.flatMap { x in points.firstIndex { $0.x == x } }
            if scrubHaptics.select(index: index, count: points.count) { scrubTicks += 1 }
        }
        .haptic(.chartSelection, trigger: scrubTicks)
        .motion(Motion.chart, value: rangeIdentity)
        // A close added to the same range moves the line in place; with Reduce Motion it just updates.
        .animation(reducedMotion ? nil : Motion.chart.animation, value: points)
        .accessibilityElement()
        .accessibilityLabel(accessibilityTitle)
        .accessibilityValue(spokenValue(ChartSeries.change(points, upTo: selection)))
        .accessibilityHint("Swipe up or down to move through the dates.")
        .accessibilityAdjustableAction { direction in
            adjust(direction)
        }
    }

    private var chart: some View {
        let color = lineColor
        let domain = yDomain
        return Chart {
            baseline
            valueMarks(color: color, base: domain.lowerBound)
            overlayMarks
            selectionMarks(color: color)
        }
        .chartXScale(domain: xDomain)
        .chartYScale(domain: domain)
        .chartXAxis(.hidden)
        .chartYAxis(.hidden)
        .chartLegend(.hidden)
    }

    @ChartContentBuilder
    private var baseline: some ChartContent {
        if let start = points.first {
            RuleMark(y: .value("Start", start.value))
                .foregroundStyle(Palette.textSecondary.opacity(0.5))
                .lineStyle(StrokeStyle(lineWidth: 1, dash: [2, 4]))
        }
    }

    @ChartContentBuilder
    private func valueMarks(color: Color, base: Double) -> some ChartContent {
        let fill = LinearGradient(colors: [color.opacity(0.22), color.opacity(0.0)], startPoint: .top, endPoint: .bottom)
        let stroke = StrokeStyle(lineWidth: 2.2, lineCap: .round, lineJoin: .round)
        ForEach(points) { (p: ChartPoint) in
            AreaMark(x: .value("Date", p.x), yStart: .value("Base", base), yEnd: .value("Value", p.value))
                .foregroundStyle(fill)
                .interpolationMethod(.monotone)
            LineMark(x: .value("Date", p.x), y: .value("Value", p.value), series: .value("Series", "value"))
                .foregroundStyle(color)
                .lineStyle(stroke)
                .interpolationMethod(.monotone)
        }
    }

    @ChartContentBuilder
    private var overlayMarks: some ChartContent {
        ForEach(overlays.indices, id: \.self) { (index: Int) in
            overlayLine(overlays[index], index: index)
        }
    }

    @ChartContentBuilder
    private func overlayLine(_ average: MovingAverage, index: Int) -> some ChartContent {
        let color = Palette.series[index % Palette.series.count]
        let stroke = StrokeStyle(lineWidth: 1.4, dash: index == 0 ? [] : [5, 3])
        ForEach(average.points) { (p: ChartPoint) in
            LineMark(x: .value("Date", p.x), y: .value("Average", p.value), series: .value("Series", average.label))
                .foregroundStyle(color)
                .lineStyle(stroke)
        }
    }

    @ChartContentBuilder
    private func selectionMarks(color: Color) -> some ChartContent {
        if let selection {
            RuleMark(x: .value("Selected", selection.x))
                .foregroundStyle(Palette.textSecondary)
                .lineStyle(StrokeStyle(lineWidth: 1))
            // A soft halo under the point, so the selection reads at a glance on light and dark.
            PointMark(x: .value("Selected", selection.x), y: .value("Value", selection.value))
                .foregroundStyle(color.opacity(0.22))
                .symbolSize(420)
            PointMark(x: .value("Selected", selection.x), y: .value("Value", selection.value))
                .foregroundStyle(color)
                .symbolSize(90)
        }
    }

    private func adjust(_ direction: AccessibilityAdjustmentDirection) {
        guard !points.isEmpty else { return }
        let current = selection.flatMap { s in points.firstIndex { $0.x == s.x } } ?? (points.count - 1)
        switch direction {
        case .increment: selection = points[min(current + 1, points.count - 1)]
        case .decrement: selection = points[max(current - 1, 0)]
        @unknown default: break
        }
    }

    private func spokenValue(_ change: ChartSeries.Change?) -> String {
        guard let change else { return ContentStandards.Empty.chart }
        let value = ThemeManager.shared.hideBalances ? "hidden value" : valueFormatter(change.end.value)
        let rate = change.bps.map { ", \(PerformanceDirection(bps: $0).spokenWord) \(MoneyMath.formatRate(abs($0), digits: 2)) since \(change.start.date.formatted())" } ?? ""
        return "\(value) on \(change.end.date.formatted())\(rate)"
    }
}

/// Timeframe chips. Only ranges the data covers are listed; 1D is explained, not faked. The
/// selected fill slides to the new chip.
struct TimeframePicker: View {
    let ranges: [ChartRange]
    @Binding var selection: ChartRange
    @Namespace private var indicator
    @Environment(\.reducedMotion) private var reducedMotion

    var body: some View {
        HStack(spacing: Spacing.xs) {
            ForEach(ranges) { range in
                Button(range.label) {
                    withMotion(Motion.interaction, reduced: reducedMotion) { selection = range }
                }
                    .buttonStyle(ChipButtonStyle(selected: range == selection, namespace: indicator))
                    .frame(maxWidth: .infinity)
                    .accessibilityLabel(range.spokenLabel)
                    .accessibilityAddTraits(range == selection ? .isSelected : [])
            }
        }
        .haptic(.selectionChange, trigger: selection)
    }
}

/// The header above a chart: the value at the selected point (or the latest), and the change
/// since the start of the range.
struct ChartHeader: View {
    let title: String
    let points: [ChartPoint]
    let selection: ChartPoint?
    let range: ChartRange
    var latest: Cents?
    /// Balances are masked by Hide balances; prices are not.
    var sensitive = true

    var body: some View {
        let change = ChartSeries.change(points, upTo: selection)
        VStack(alignment: .leading, spacing: Spacing.xs) {
            Text(title).font(AppFont.label).foregroundStyle(Palette.textSecondary)
            MoneyText(amount: selection.map { Cents(Int(($0.value * 100).rounded())) } ?? latest ?? change.map(\.end.amountCentsValue) ?? .zero, font: AppFont.hero, sensitive: sensitive,
                      animated: selection == nil)
            if let change {
                PerformanceLabel(amount: change.amountCents, bps: change.bps,
                                 caption: selection.map { $0.date.formatted() } ?? range.caption, sensitive: sensitive)
            }
        }
    }
}

extension ChartPoint {
    var amountCentsValue: Cents { Cents(Int((value * 100).rounded())) }
}

/// A tiny trend line for list rows. Path-based (no Charts) to stay cheap in long lists.
struct Sparkline: View {
    let values: [Double]

    var body: some View {
        let direction: PerformanceDirection = values.count >= 2 ? PerformanceDirection(from: values[0], to: values[values.count - 1]) : .flat
        GeometryReader { geo in
            Path { path in
                guard values.count >= 2, let low = values.min(), let high = values.max() else { return }
                let span = max(high - low, 0.0001)
                for (i, v) in values.enumerated() {
                    let x = geo.size.width * CGFloat(i) / CGFloat(values.count - 1)
                    let y = geo.size.height * (1 - CGFloat((v - low) / span))
                    if i == 0 { path.move(to: CGPoint(x: x, y: y)) } else { path.addLine(to: CGPoint(x: x, y: y)) }
                }
            }
            .stroke(Palette.performance(direction), style: StrokeStyle(lineWidth: 1.5, lineCap: .round, lineJoin: .round))
        }
        .accessibilityHidden(true)
    }
}
