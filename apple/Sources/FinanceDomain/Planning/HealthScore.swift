import Foundation

/// An educational financial health score for the simulated finances, from documented rules.
///
/// It is not a credit score, says nothing about creditworthiness, and is not an assessment by any
/// financial institution. Each factor scores 0–100 from a stated rule; the total is the weighted
/// average of the factors that can be scored. A factor without enough data (no income yet, no
/// investments, no goals) is left out and named as such rather than scored as zero.
public enum HealthScore {
    public enum FactorId: String, Sendable, Hashable, CaseIterable {
        case emergencySavings, savingsRate, debtLoad, cashFlowStability, diversification, goalProgress
    }

    public struct Inputs: Hashable, Sendable {
        /// Cash in checking, savings and cash accounts.
        public var cash: Cents
        /// Average monthly spending (expenses and financing costs) over recent months.
        public var averageMonthlySpending: Cents
        /// Average monthly income over recent months.
        public var averageMonthlyIncome: Cents
        /// Average monthly amount moved to savings or kept (income − spending), may be negative.
        public var averageMonthlyNet: Cents
        /// Average monthly debt payments (principal and interest).
        public var averageMonthlyDebtPayments: Cents
        /// Months of history used; each entry is that month's net cash flow.
        public var monthlyNets: [Cents]
        /// Market value of each holding.
        public var holdingValues: [Cents]
        /// Progress of each goal, 0…10,000 bps.
        public var goalProgressBps: [BasisPoints]

        public init(cash: Cents, averageMonthlySpending: Cents, averageMonthlyIncome: Cents, averageMonthlyNet: Cents,
                    averageMonthlyDebtPayments: Cents, monthlyNets: [Cents], holdingValues: [Cents], goalProgressBps: [BasisPoints]) {
            self.cash = cash
            self.averageMonthlySpending = averageMonthlySpending
            self.averageMonthlyIncome = averageMonthlyIncome
            self.averageMonthlyNet = averageMonthlyNet
            self.averageMonthlyDebtPayments = averageMonthlyDebtPayments
            self.monthlyNets = monthlyNets
            self.holdingValues = holdingValues
            self.goalProgressBps = goalProgressBps
        }
    }

    public struct Factor: Hashable, Sendable, Identifiable {
        public var id: FactorId
        public var title: String
        /// nil when there isn't enough data to score it.
        public var score: Int?
        public var weight: Int
        /// The measured value in words ("2.4 months of spending").
        public var measurement: String
        /// The documented rule.
        public var rule: String
        public var howToImprove: String
    }

    public struct Result: Hashable, Sendable {
        /// 0–100, nil when no factor can be scored yet.
        public var score: Int?
        public var band: String
        public var factors: [Factor]
        public static let disclaimer = "An educational score for this simulation only. It is not a credit score and doesn’t reflect how any lender or institution would assess you."
    }

    /// Linear interpolation from `zeroAt` (score 0) to `fullAt` (score 100), clamped. Works in either direction.
    static func scale(_ value: Double, zeroAt: Double, fullAt: Double) -> Int {
        guard zeroAt != fullAt else { return value >= fullAt ? 100 : 0 }
        let t = (value - zeroAt) / (fullAt - zeroAt)
        return Int((min(1, max(0, t)) * 100).rounded())
    }

    public static func evaluate(_ i: Inputs) -> Result {
        var factors: [Factor] = []

        // Emergency savings: months of spending covered by cash. 0 months → 0, 6 months → 100.
        if i.averageMonthlySpending > .zero {
            let months = Double(i.cash.rawValue) / Double(i.averageMonthlySpending.rawValue)
            factors.append(Factor(id: .emergencySavings, title: "Emergency savings", score: scale(months, zeroAt: 0, fullAt: 6), weight: 25,
                                  measurement: "\(JS.toFixed(max(0, months), 1)) months of spending in cash",
                                  rule: "Cash ÷ average monthly spending. 0 months scores 0; 6 months or more scores 100.",
                                  howToImprove: "Move a little to savings each payday until cash covers three to six months of spending."))
        } else {
            factors.append(Factor(id: .emergencySavings, title: "Emergency savings", score: nil, weight: 25, measurement: "No spending recorded yet",
                                  rule: "Cash ÷ average monthly spending.", howToImprove: "Record a month of spending to score this."))
        }

        // Savings rate: (income − spending) ÷ income. 0% or less → 0, 20% or more → 100.
        if i.averageMonthlyIncome > .zero {
            let rate = Double(i.averageMonthlyNet.rawValue) / Double(i.averageMonthlyIncome.rawValue)
            factors.append(Factor(id: .savingsRate, title: "Savings rate", score: scale(rate, zeroAt: 0, fullAt: 0.2), weight: 20,
                                  measurement: "\(JS.toFixed(rate * 100, 1))% of income kept",
                                  rule: "(Income − spending) ÷ income. 0% or less scores 0; 20% or more scores 100.",
                                  howToImprove: "Trim one variable expense or automate a transfer to savings right after payday."))
            // Debt load: debt payments ÷ income. 10% or less → 100, 43% or more → 0.
            let dti = Double(i.averageMonthlyDebtPayments.rawValue) / Double(i.averageMonthlyIncome.rawValue)
            factors.append(Factor(id: .debtLoad, title: "Debt payments", score: scale(dti, zeroAt: 0.43, fullAt: 0.10), weight: 20,
                                  measurement: "\(JS.toFixed(dti * 100, 1))% of income goes to debt",
                                  rule: "Monthly debt payments ÷ monthly income. 10% or less scores 100; 43% or more scores 0.",
                                  howToImprove: "Pay extra on the highest-rate debt first (the avalanche method) to shrink payments sooner."))
        } else {
            factors.append(Factor(id: .savingsRate, title: "Savings rate", score: nil, weight: 20, measurement: "No income recorded yet",
                                  rule: "(Income − spending) ÷ income.", howToImprove: "Record income to score this."))
            factors.append(Factor(id: .debtLoad, title: "Debt payments", score: nil, weight: 20, measurement: "No income recorded yet",
                                  rule: "Monthly debt payments ÷ monthly income.", howToImprove: "Record income to score this."))
        }

        // Cash-flow stability: share of recent months that ended with more coming in than going out.
        if !i.monthlyNets.isEmpty {
            let positive = i.monthlyNets.filter { $0 >= .zero }.count
            factors.append(Factor(id: .cashFlowStability, title: "Cash-flow stability", score: positive * 100 / i.monthlyNets.count, weight: 15,
                                  measurement: "\(positive) of \(i.monthlyNets.count) months ended even or ahead",
                                  rule: "Share of recent months where income covered spending.",
                                  howToImprove: "Plan big purchases ahead with a savings goal so one month doesn’t go negative."))
        }

        // Diversification: largest holding's share of investments. 100% → 0; 25% or less → 100. Needs 2+ dollars invested.
        let invested = i.holdingValues.filter { $0 > .zero }
        let total = invested.reduce(Cents.zero, +)
        if total > .zero {
            let top = Double(invested.max()!.rawValue) / Double(total.rawValue)
            factors.append(Factor(id: .diversification, title: "Diversification", score: scale(top, zeroAt: 1.0, fullAt: 0.25), weight: 10,
                                  measurement: "Largest holding is \(JS.toFixed(top * 100, 0))% of investments",
                                  rule: "Largest holding ÷ all holdings. 100% scores 0; 25% or less scores 100. A broad index fund counts as one holding.",
                                  howToImprove: "Spread new investments across more holdings, or use a broad fund."))
        } else {
            factors.append(Factor(id: .diversification, title: "Diversification", score: nil, weight: 10, measurement: "No investments yet",
                                  rule: "Largest holding ÷ all holdings.", howToImprove: "Not scored until you invest."))
        }

        // Goal progress: average progress across goals.
        if !i.goalProgressBps.isEmpty {
            let average = i.goalProgressBps.reduce(0) { $0 + min(10_000, max(0, $1)) } / i.goalProgressBps.count
            factors.append(Factor(id: .goalProgress, title: "Goal progress", score: average / 100, weight: 10,
                                  measurement: "Goals are \(average / 100)% funded on average",
                                  rule: "Average of each goal’s saved ÷ target.",
                                  howToImprove: "Set a monthly amount for your nearest goal."))
        } else {
            factors.append(Factor(id: .goalProgress, title: "Goal progress", score: nil, weight: 10, measurement: "No goals yet",
                                  rule: "Average of each goal’s saved ÷ target.", howToImprove: "Create a savings goal to score this."))
        }

        let scored = factors.filter { $0.score != nil }
        let weight = scored.reduce(0) { $0 + $1.weight }
        let score: Int? = weight == 0 ? nil : Int((Double(scored.reduce(0) { $0 + $1.score! * $1.weight }) / Double(weight)).rounded())
        return Result(score: score, band: band(score), factors: factors)
    }

    public static func band(_ score: Int?) -> String {
        guard let score else { return "Not enough activity yet" }
        switch score {
        case 80...: return "Strong"
        case 60..<80: return "Steady"
        case 40..<60: return "Building"
        default: return "Needs attention"
        }
    }

    /// Inputs from the simulation's own records: the last `months` complete and current months.
    public static func inputs(ledger: LedgerState, asOf: SimDate, goals: [SavingsGoal], months: Int = 3) -> Inputs {
        let snapshot = FinancialSummary.snapshot(ledger, .profile, asOf: asOf)
        let history = FinancialSummary.cashFlowHistory(ledger, .profile, asOf: asOf, months: months)
            .filter { $0.income > .zero || $0.expenses > .zero }
        let n = max(1, history.count)
        func average(_ value: (MonthlyCashFlow) -> Cents) -> Cents {
            history.isEmpty ? .zero : MoneyMath.applyRatio(history.reduce(Cents.zero) { $0 + value($1) }, 1, n)
        }
        let holdings = snapshot.accounts.flatMap(\.holdings).map(\.marketValue)
        return Inputs(cash: snapshot.cash, averageMonthlySpending: average(\.expenses), averageMonthlyIncome: average(\.income),
                      averageMonthlyNet: average { $0.income - $0.expenses },
                      averageMonthlyDebtPayments: average { Cents(abs($0.debtPrincipalPaid.rawValue)) + $0.financingCosts },
                      monthlyNets: history.map { $0.income - $0.expenses }, holdingValues: holdings,
                      goalProgressBps: goals.map { FinancialSummary.goalProgress(ledger, $0).progressBps })
    }
}
