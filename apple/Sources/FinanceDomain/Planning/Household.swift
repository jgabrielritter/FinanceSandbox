import Foundation

/// A monthly budget from the learner's own numbers, with the 50/30/20 guideline for comparison.
public enum BudgetPlanner {
    public struct Input: Hashable, Sendable, Codable {
        /// Monthly take-home pay.
        public var netIncome: Cents
        public var fixedExpenses: Cents
        public var variableExpenses: Cents
        public var savings: Cents
        public var debtPayments: Cents
        public var investments: Cents
        public init(netIncome: Cents, fixedExpenses: Cents, variableExpenses: Cents, savings: Cents = .zero, debtPayments: Cents = .zero, investments: Cents = .zero) {
            self.netIncome = netIncome
            self.fixedExpenses = fixedExpenses
            self.variableExpenses = variableExpenses
            self.savings = savings
            self.debtPayments = debtPayments
            self.investments = investments
        }
    }

    public struct Result: Hashable, Sendable {
        public var totalPlanned: Cents
        /// Income left after everything planned; negative means the plan spends more than comes in.
        public var unassigned: Cents
        /// (savings + investments) ÷ income.
        public var savingsRateBps: BasisPoints
        /// Income minus fixed expenses and debt payments: what is left to decide on each month.
        public var disposableIncome: Cents
        public var needsBps: BasisPoints
        public var wantsBps: BasisPoints
        public var savingsAndDebtBps: BasisPoints
        /// The 50/30/20 guideline in dollars for this income.
        public var guideline: (needs: Cents, wants: Cents, savings: Cents) { (guidelineNeeds, guidelineWants, guidelineSavings) }
        public var guidelineNeeds: Cents
        public var guidelineWants: Cents
        public var guidelineSavings: Cents
        public var isBalanced: Bool { unassigned >= .zero }
    }

    /// Fixed expenses count as needs, variable as wants, and savings, investments and debt payments as the "20".
    public static func evaluate(_ input: Input) -> DomainResult<Result> {
        for (value, field, label) in [(input.netIncome, "netIncome", "Income"), (input.fixedExpenses, "fixedExpenses", "Fixed expenses"),
                                      (input.variableExpenses, "variableExpenses", "Variable expenses"), (input.savings, "savings", "Savings"),
                                      (input.debtPayments, "debtPayments", "Debt payments"), (input.investments, "investments", "Investments")] {
            if let error = PlanningMath.checkAmount(value, field, label) { return .failure(error) }
        }
        let total = input.fixedExpenses + input.variableExpenses + input.savings + input.debtPayments + input.investments
        let income = input.netIncome
        let parts = (try? MoneyMath.allocate(income, weights: [50, 30, 20])) ?? [.zero, .zero, .zero]
        return .success(Result(
            totalPlanned: total, unassigned: income - total,
            savingsRateBps: PlanningMath.bps(input.savings + input.investments, of: income),
            disposableIncome: income - input.fixedExpenses - input.debtPayments,
            needsBps: PlanningMath.bps(input.fixedExpenses, of: income),
            wantsBps: PlanningMath.bps(input.variableExpenses, of: income),
            savingsAndDebtBps: PlanningMath.bps(input.savings + input.investments + input.debtPayments, of: income),
            guidelineNeeds: parts[0], guidelineWants: parts[1], guidelineSavings: parts[2]))
    }
}

/// A net worth model from items the learner enters (separate from the sandbox's own ledger net worth).
public enum NetWorthModel {
    public enum Category: String, Codable, Sendable, CaseIterable, Hashable {
        case cash, investments, retirement, property, vehicle, otherAsset = "other_asset"
        case creditCard = "credit_card", studentLoan = "student_loan", autoLoan = "auto_loan", mortgage, otherDebt = "other_debt"

        public var isLiability: Bool { [.creditCard, .studentLoan, .autoLoan, .mortgage, .otherDebt].contains(self) }
        public var label: String {
            switch self {
            case .cash: return "Cash and bank accounts"
            case .investments: return "Investments"
            case .retirement: return "Retirement accounts"
            case .property: return "Home or property"
            case .vehicle: return "Vehicles"
            case .otherAsset: return "Other assets"
            case .creditCard: return "Credit cards"
            case .studentLoan: return "Student loans"
            case .autoLoan: return "Auto loans"
            case .mortgage: return "Mortgage"
            case .otherDebt: return "Other debts"
            }
        }
    }

    public struct Item: Hashable, Sendable, Codable, Identifiable {
        public var id: String
        public var name: String
        public var category: Category
        /// Always entered as a positive amount; the category decides whether it is owned or owed.
        public var amount: Cents
        public init(id: String, name: String, category: Category, amount: Cents) {
            self.id = id
            self.name = name
            self.category = category
            self.amount = amount
        }
    }

    public struct Result: Hashable, Sendable {
        public var totalAssets: Cents
        public var totalLiabilities: Cents
        public var netWorth: Cents
        public var byCategory: [Category: Cents]
        /// Liabilities ÷ assets (nil with no assets).
        public var debtToAssetBps: BasisPoints?
    }

    public static func evaluate(_ items: [Item]) -> DomainResult<Result> {
        if items.count > 100 { return fail(.validation, "Use up to 100 items", field: "items") }
        var assets = Cents.zero
        var liabilities = Cents.zero
        var byCategory: [Category: Cents] = [:]
        for item in items {
            if let error = PlanningMath.checkAmount(item.amount, "amount", "“\(item.name)”") { return .failure(error) }
            byCategory[item.category, default: .zero] += item.amount
            if item.category.isLiability { liabilities += item.amount } else { assets += item.amount }
        }
        return .success(Result(totalAssets: assets, totalLiabilities: liabilities, netWorth: assets - liabilities, byCategory: byCategory,
                               debtToAssetBps: assets > .zero ? PlanningMath.bps(liabilities, of: assets) : nil))
    }
}
