import SwiftUI
import FinanceDomain
import FinancePresentation

/// Spending and income for a chosen period, by category, compared with the period before.
/// Every figure comes from the ledger through `Analytics.report`.
struct AnalyticsView: View {
    @Environment(AppModel.self) private var model
    @State private var period: Analytics.Period = .threeMonths

    var body: some View {
        let report = Analytics.report(model.ledger, asOf: model.today, period: period)
        CardPage {
            Picker("Period", selection: $period) {
                ForEach(Analytics.Period.allCases) { Text($0.label).tag($0) }
            }
            .pickerStyle(.segmented)
            .accessibilityIdentifier("analytics.period")
            FinancialCard(title: period.label, subtitle: report.includesPartialMonth ? "Includes this month up to \(model.today.formatted())" : nil) {
                MetricGrid {
                    MetricTile(label: "Income", detail: change(report.totals.income, report.previous.income)) { MoneyText(amount: report.totals.income) }
                    MetricTile(label: "Spending", detail: change(report.totals.spending, report.previous.spending)) { MoneyText(amount: report.totals.spending) }
                    MetricTile(label: "Interest and fees", detail: change(report.totals.financingCosts, report.previous.financingCosts)) { MoneyText(amount: report.totals.financingCosts) }
                    MetricTile(label: "Left over", detail: report.savingsRateBps.map { "Savings rate \(PlanningInput.percent($0, digits: 1))" }) {
                        MoneyText(amount: report.totals.net, style: .signed)
                    }
                    MetricTile(label: "Moved to savings") { MoneyText(amount: report.totals.savedToSavings) }
                    MetricTile(label: "Debt paid down") { MoneyText(amount: report.totals.debtPrincipalPaid) }
                }
                Text("Average spending \(MoneyFormat.string(report.averageMonthlySpending)) a month. Changes compare with the \(period == .month ? "previous month" : "same length of time just before").")
                    .font(AppFont.caption).foregroundStyle(Palette.textSecondary)
            }
            .accessibilityIdentifier("analytics.totals")
            if report.categories.isEmpty {
                FinancialCard { EmptyStateView(symbol: "chart.pie", title: "No spending yet", message: "Record purchases or move the clock forward, then come back.") }
            } else {
                FinancialCard(title: "Where the money went") {
                    ForEach(report.categories) { category in
                        VStack(alignment: .leading, spacing: Spacing.xxs) {
                            HStack {
                                Text(category.name).font(AppFont.body)
                                Spacer()
                                MoneyText(amount: category.amount)
                            }
                            ProgressView(value: Double(category.shareBps), total: 10_000)
                                .tint(Palette.accent)
                            Text("\(PlanningInput.percent(category.shareBps, digits: 0)) of expenses · \(changeText(category.change))")
                                .font(AppFont.caption).foregroundStyle(Palette.textSecondary)
                        }
                        .accessibilityElement(children: .combine)
                    }
                }
            }
        }
        .navigationTitle("Spending and income")
    }

    private func change(_ now: Cents, _ before: Cents) -> String? {
        guard now != .zero || before != .zero else { return nil }
        return changeText(now - before)
    }

    private func changeText(_ delta: Cents) -> String {
        if delta == .zero { return "same as before" }
        return "\(MoneyFormat.string(Cents(abs(delta.rawValue)))) \(delta > .zero ? "more" : "less") than before"
    }
}
