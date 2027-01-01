import Foundation

/// Spending and income analysis over a chosen period, compared with the period just before it.
/// Built only from `FinancialSummary.monthlyCashFlow`, so every figure matches the rest of the app.
/// Periods count whole calendar months ending with the current simulated month, which is included
/// up to today (so a period that ends this month is partly complete; `Report.includesPartialMonth`).
public enum Analytics {
    public enum Period: String, CaseIterable, Sendable, Hashable, Identifiable {
        case month, threeMonths, sixMonths, year, yearToDate
        public var id: String { rawValue }
        public var label: String {
            switch self {
            case .month: return "This month"
            case .threeMonths: return "3 months"
            case .sixMonths: return "6 months"
            case .year: return "12 months"
            case .yearToDate: return "Year to date"
            }
        }
        public func months(asOf: SimDate) -> Int {
            switch self {
            case .month: return 1
            case .threeMonths: return 3
            case .sixMonths: return 6
            case .year: return 12
            case .yearToDate: return asOf.month
            }
        }
    }

    public struct CategoryShare: Hashable, Sendable, Identifiable {
        public var id: AccountId { accountId }
        public var accountId: AccountId
        public var name: String
        public var amount: Cents
        /// Share of the period's expenses, in basis points.
        public var shareBps: BasisPoints
        /// The same category in the previous period.
        public var previous: Cents
        public var change: Cents { amount - previous }
    }

    public struct Totals: Hashable, Sendable {
        public var income: Cents
        public var spending: Cents
        public var financingCosts: Cents
        public var expenses: Cents
        public var savedToSavings: Cents
        public var debtPrincipalPaid: Cents
        public var net: Cents
    }

    public struct Report: Hashable, Sendable {
        public var period: Period
        public var months: [MonthlyCashFlow]
        public var totals: Totals
        public var previous: Totals
        public var categories: [CategoryShare]
        /// (income − expenses) ÷ income, in basis points; nil without income.
        public var savingsRateBps: BasisPoints?
        public var averageMonthlySpending: Cents
        public var includesPartialMonth: Bool
        public var kind: FigureKind { .deterministic }
    }

    static func totals(_ months: [MonthlyCashFlow]) -> Totals {
        func sum(_ value: (MonthlyCashFlow) -> Cents) -> Cents { months.reduce(Cents.zero) { $0 + value($1) } }
        return Totals(income: sum(\.income), spending: sum(\.spending), financingCosts: sum(\.financingCosts), expenses: sum(\.expenses),
                      savedToSavings: sum(\.savedToSavings), debtPrincipalPaid: sum(\.debtPrincipalPaid), net: sum(\.net))
    }

    static func byCategory(_ months: [MonthlyCashFlow]) -> (order: [AccountId], names: [AccountId: String], amounts: [AccountId: Cents]) {
        var order: [AccountId] = [], names: [AccountId: String] = [:], amounts: [AccountId: Cents] = [:]
        for month in months {
            for c in month.expensesByCategory {
                if amounts[c.accountId] == nil { order.append(c.accountId) }
                names[c.accountId] = c.name
                amounts[c.accountId, default: .zero] += c.amount
            }
        }
        return (order, names, amounts)
    }

    public static func report(_ ledger: LedgerState, _ filter: ScopeFilter = .profile, asOf: SimDate, period: Period) -> Report {
        let count = period.months(asOf: asOf)
        let end = asOf.monthKey
        let months = (0..<count).map { FinancialSummary.monthlyCashFlow(ledger, filter, end.adding(months: $0 - count + 1)) }
        let before = (0..<count).map { FinancialSummary.monthlyCashFlow(ledger, filter, end.adding(months: $0 - 2 * count + 1)) }
        let now = totals(months), prev = totals(before)
        let current = byCategory(months), earlier = byCategory(before)
        let ids = current.order + earlier.order.filter { current.amounts[$0] == nil }
        var categories: [CategoryShare] = []
        for id in ids {
            let amount: Cents = current.amounts[id] ?? .zero
            let share: Int = now.expenses > .zero ? MoneyMath.applyRatio(amount, 10_000, now.expenses.rawValue).rawValue : 0
            let name: String = current.names[id] ?? earlier.names[id] ?? id
            categories.append(CategoryShare(accountId: id, name: name, amount: amount, shareBps: share, previous: earlier.amounts[id] ?? .zero))
        }
        categories.sort { $0.amount == $1.amount ? $0.name < $1.name : $0.amount > $1.amount }
        let savingsRate = now.income > .zero ? MoneyMath.applyRatio(now.net, 10_000, now.income.rawValue).rawValue : nil
        return Report(period: period, months: months, totals: now, previous: prev, categories: categories, savingsRateBps: savingsRate,
                      averageMonthlySpending: MoneyMath.applyRatio(now.spending, 1, count),
                      includesPartialMonth: asOf.day < asOf.monthKey.daysInMonth)
    }
}
