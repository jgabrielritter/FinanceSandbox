import SwiftUI
import Charts
import FinanceDomain
import FinancePresentation

// Shared building blocks for the planning screens: labelled input fields, result rows, the
// assumptions notice and a year-by-year chart. Every figure shown comes from a FinanceDomain service.

/// A dollar amount field with a visible label. Invalid text shows an inline message.
struct AmountField: View {
    let label: String
    @Binding var text: String
    var hint: String?

    var body: some View {
        let invalid = !text.isEmpty && PlanningInput.cents(text) == nil
        VStack(alignment: .leading, spacing: Spacing.xxs) {
            LabeledContent {
                TextField(label, text: $text, prompt: Text("0"))
                    .multilineTextAlignment(.trailing)
                    .monospacedDigit()
                    #if os(iOS)
                    .keyboardType(.decimalPad)
                    #endif
                    .accessibilityLabel(label)
                    .accessibilityHint(hint ?? "Amount in dollars")
            } label: {
                Text("\(label) ($)")
            }
            if invalid { InputProblem(message: "Enter an amount like 1250 or 1,250.50") }
            if let hint { Text(hint).font(AppFont.caption).foregroundStyle(Palette.textSecondary) }
        }
    }
}

/// A percentage field ("5.5" for 5.5%).
struct RateField: View {
    let label: String
    @Binding var text: String
    var hint: String?

    var body: some View {
        let invalid = !text.isEmpty && PlanningInput.bps(text) == nil
        VStack(alignment: .leading, spacing: Spacing.xxs) {
            LabeledContent {
                TextField(label, text: $text, prompt: Text("0"))
                    .multilineTextAlignment(.trailing)
                    .monospacedDigit()
                    #if os(iOS)
                    .keyboardType(.numbersAndPunctuation)
                    #endif
                    .accessibilityLabel(label)
                    .accessibilityHint(hint ?? "Percent")
            } label: {
                Text("\(label) (%)")
            }
            if invalid { InputProblem(message: "Enter a percentage with up to two decimals, like 5.25") }
            if let hint { Text(hint).font(AppFont.caption).foregroundStyle(Palette.textSecondary) }
        }
    }
}

/// A whole-number field with a range.
struct WholeNumberField: View {
    let label: String
    @Binding var text: String
    let range: ClosedRange<Int>
    var unit: String = ""

    var body: some View {
        let invalid = !text.isEmpty && PlanningInput.integer(text, in: range) == nil
        VStack(alignment: .leading, spacing: Spacing.xxs) {
            LabeledContent {
                TextField(label, text: $text, prompt: Text("\(range.lowerBound)"))
                    .multilineTextAlignment(.trailing)
                    .monospacedDigit()
                    #if os(iOS)
                    .keyboardType(.numberPad)
                    #endif
                    .accessibilityLabel(label)
            } label: {
                Text(unit.isEmpty ? label : "\(label) (\(unit))")
            }
            if invalid { InputProblem(message: "Enter a whole number from \(range.lowerBound) to \(range.upperBound)") }
        }
    }
}

/// The inline message under a field whose text can't be read.
struct InputProblem: View {
    let message: String
    var body: some View {
        Label(message, systemImage: "exclamationmark.circle")
            .font(.footnote)
            .foregroundStyle(Palette.negative)
    }
}

/// A labelled result figure.
struct ResultRow: View {
    let label: String
    let amount: Cents
    var detail: String?
    var style: MoneyText.Style = .plain

    var body: some View {
        LabeledContent {
            MoneyText(amount: amount, style: style, font: AppFont.number, sensitive: false)
        } label: {
            VStack(alignment: .leading, spacing: Spacing.xxs) {
                Text(label)
                if let detail { Text(detail).font(AppFont.caption).foregroundStyle(Palette.textSecondary) }
            }
        }
        .accessibilityElement(children: .combine)
    }
}

/// A labelled text result (a rate, a duration).
struct TextResultRow: View {
    let label: String
    let value: String
    var detail: String?

    var body: some View {
        LabeledContent {
            Text(value).font(AppFont.number).monospacedDigit()
        } label: {
            VStack(alignment: .leading, spacing: Spacing.xxs) {
                Text(label)
                if let detail { Text(detail).font(AppFont.caption).foregroundStyle(Palette.textSecondary) }
            }
        }
        .accessibilityElement(children: .combine)
    }
}

/// States what kind of figure a result is, and the assumptions behind it, every time.
struct AssumptionsNotice: View {
    let kind: FigureKind
    let lines: [String]

    var body: some View {
        VStack(alignment: .leading, spacing: Spacing.xs) {
            Label(kind.label, systemImage: kind == .projection ? "chart.line.uptrend.xyaxis" : "function")
                .font(AppFont.label)
                .foregroundStyle(kind == .projection ? Palette.warning : Palette.accent)
            ForEach(lines, id: \.self) { line in
                Text(line).font(AppFont.caption).foregroundStyle(Palette.textSecondary).fixedSize(horizontal: false, vertical: true)
            }
            if kind == .projection {
                Text("A projection is not a prediction or a guarantee. Real returns vary from year to year and can be negative.")
                    .font(AppFont.caption).foregroundStyle(Palette.textSecondary).fixedSize(horizontal: false, vertical: true)
            }
            Text("Educational estimate for the simulation. Not financial, tax or legal advice.")
                .font(AppFont.caption).foregroundStyle(Palette.textSecondary)
        }
        .accessibilityElement(children: .combine)
    }
}

/// The message for a refused input, next to the results.
struct PlanningErrorView: View {
    let error: DomainError

    var body: some View {
        Label(error.message, systemImage: "exclamationmark.triangle.fill")
            .font(AppFont.detail)
            .foregroundStyle(Palette.negative)
            .accessibilityLabel("Can’t calculate: \(error.message)")
    }
}

/// One line on a year-by-year chart.
struct YearPoint: Identifiable, Hashable {
    var id: String { "\(series)-\(year)" }
    let year: Int
    let amount: Cents
    let series: String
}

/// A line chart of yearly values with an accessible summary. Series are told apart by line style as
/// well as colour, so colour is never the only cue.
struct YearChart: View {
    let points: [YearPoint]
    let title: String
    var xLabel = "Year"

    var body: some View {
        Chart(points) { point in
            LineMark(x: .value(xLabel, point.year), y: .value("Amount", Double(point.amount.rawValue) / 100))
                .foregroundStyle(by: .value("Series", point.series))
                .lineStyle(by: .value("Series", point.series))
                .interpolationMethod(.monotone)
        }
        .chartYAxis {
            AxisMarks { value in
                AxisGridLine()
                AxisValueLabel {
                    if let v = value.as(Double.self) { Text(MoneyFormat.string(Cents(Int(v * 100)), compact: true, wholeDollars: true)) }
                }
            }
        }
        .chartXAxisLabel(xLabel)
        .frame(height: Layout.chartHeight)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(title)
        .accessibilityValue(summary(seriesNames))
    }

    private var seriesNames: [String] {
        var names: [String] = []
        for point in points where !names.contains(point.series) { names.append(point.series) }
        return names
    }

    private func summary(_ series: [String]) -> String {
        series.compactMap { name in
            let line = points.filter { $0.series == name }
            guard let first = line.first, let last = line.last else { return nil }
            return "\(name): \(MoneyFormat.string(first.amount, wholeDollars: true)) in \(xLabel.lowercased()) \(first.year), \(MoneyFormat.string(last.amount, wholeDollars: true)) in \(xLabel.lowercased()) \(last.year)"
        }.joined(separator: ". ")
    }
}

/// A form section's footer-style explanation, kept short and expandable.
struct ExplainerDisclosure: View {
    let title: String
    let text: String
    @State private var expanded = false

    var body: some View {
        DisclosureGroup(isExpanded: $expanded) {
            Text(text).font(AppFont.detail).foregroundStyle(Palette.textSecondary).fixedSize(horizontal: false, vertical: true)
                .padding(.top, Spacing.xs)
        } label: {
            Label(title, systemImage: "lightbulb").font(AppFont.label)
        }
    }
}
