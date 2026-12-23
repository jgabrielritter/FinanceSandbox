import SwiftUI
import Charts
import FinanceDomain
import FinancePresentation

/// The interactive line chart used for portfolio and price history.
///
/// Minimal by default: no grid, no axes, a dotted line at the range's starting value, the line and
/// a soft fill in the performance colour of the range. Dragging (or VoiceOver's adjust gesture)
/// selects a point; the owner shows the selected value and date in its header.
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

    var body: some View {
        let change = ChartSeries.change(points, upTo: selection)
        let direction = ChartSeries.change(points)?.direction ?? .flat
        let color = Palette.performance(direction)
        let domain = ChartSeries.domain([points] + overlays.map(\.points)) ?? 0...1
        let first = points.first?.x ?? 0
        let last = points.last?.x ?? 1
        Chart {
            if let start = points.first {
                RuleMark(y: .value("Start", start.value))
                    .foregroundStyle(Palette.textSecondary.opacity(0.5))
                    .lineStyle(StrokeStyle(lineWidth: 1, dash: [2, 4]))
            }
            ForEach(points) { p in
                AreaMark(x: .value("Date", p.x), yStart: .value("Base", domain.lowerBound), yEnd: .value("Value", p.value))
                    .foregroundStyle(LinearGradient(colors: [color.opacity(0.22), color.opacity(0.0)], startPoint: .top, endPoint: .bottom))
                    .interpolationMethod(.monotone)
                LineMark(x: .value("Date", p.x), y: .value("Value", p.value), series: .value("Series", "value"))
                    .foregroundStyle(color)
                    .lineStyle(StrokeStyle(lineWidth: 2.2, lineCap: .round, lineJoin: .round))
                    .interpolationMethod(.monotone)
            }
            ForEach(Array(overlays.enumerated()), id: \.element.id) { index, average in
                ForEach(average.points) { p in
                    LineMark(x: .value("Date", p.x), y: .value("Average", p.value), series: .value("Series", average.label))
                        .foregroundStyle(Palette.series[index % Palette.series.count])
                        .lineStyle(StrokeStyle(lineWidth: 1.4, dash: index == 0 ? [] : [5, 3]))
                }
            }
            if let selection {
                RuleMark(x: .value("Selected", selection.x))
                    .foregroundStyle(Palette.textSecondary)
                    .lineStyle(StrokeStyle(lineWidth: 1))
                PointMark(x: .value("Selected", selection.x), y: .value("Value", selection.value))
                    .foregroundStyle(color)
                    .symbolSize(90)
            }
        }
        .chartXScale(domain: first...max(last, first + 1))
        .chartYScale(domain: domain)
        .chartXAxis(.hidden)
        .chartYAxis(.hidden)
        .chartLegend(.hidden)
        .chartXSelection(value: $rawX)
        .frame(height: height)
        .onChange(of: rawX) { _, x in
            selection = x.flatMap { ChartSeries.nearest(points, toX: $0) }
        }
        .onChange(of: points) { _, _ in selection = nil }
        .appHaptic(.selection, trigger: selection?.x) { old, new in new != nil && old != new }
        .animation(reducedMotion ? nil : Motion.chart, value: points)
        .accessibilityElement()
        .accessibilityLabel(accessibilityTitle)
        .accessibilityValue(spokenValue(change))
        .accessibilityHint("Swipe up or down to move through the dates.")
        .accessibilityAdjustableAction { direction in
            guard !points.isEmpty else { return }
            let current = selection.flatMap { s in points.firstIndex { $0.x == s.x } } ?? (points.count - 1)
            switch direction {
            case .increment: selection = points[min(current + 1, points.count - 1)]
            case .decrement: selection = points[max(current - 1, 0)]
            @unknown default: break
            }
        }
    }

    private func spokenValue(_ change: ChartSeries.Change?) -> String {
        guard let change else { return ContentStandards.Empty.chart }
        let value = ThemeManager.shared.hideBalances ? "hidden value" : valueFormatter(change.end.value)
        let rate = change.bps.map { ", \(PerformanceDirection(bps: $0).spokenWord) \(MoneyMath.formatRate(abs($0), digits: 2)) since \(change.start.date.formatted())" } ?? ""
        return "\(value) on \(change.end.date.formatted())\(rate)"
    }
}

/// Timeframe chips. Only ranges the data covers are listed; 1D is explained, not faked.
struct TimeframePicker: View {
    let ranges: [ChartRange]
    @Binding var selection: ChartRange

    var body: some View {
        HStack(spacing: Spacing.xs) {
            ForEach(ranges) { range in
                Button(range.label) { selection = range }
                    .buttonStyle(ChipButtonStyle(selected: range == selection))
                    .frame(maxWidth: .infinity)
                    .accessibilityLabel(range.spokenLabel)
                    .accessibilityAddTraits(range == selection ? .isSelected : [])
            }
        }
        .appHaptic(.selection, trigger: selection)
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
            MoneyText(amount: selection.map { Cents(Int(($0.value * 100).rounded())) } ?? latest ?? change.map(\.end.amountCentsValue) ?? .zero, font: AppFont.hero, sensitive: sensitive)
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
