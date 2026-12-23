import Foundation

/// Monthly budgeting (`src/domain/budget/budget.ts`). A plan is the learner's
/// intention; actuals always come from the ledger.
public enum BudgetGroup: String, Codable, Sendable, CaseIterable {
    case needs, wants, savings, debt

    public var label: String {
        switch self {
        case .needs: return "Needs"
        case .wants: return "Wants"
        case .savings: return "Savings"
        case .debt: return "Debt payments"
        }
    }

    public static let displayOrder: [BudgetGroup] = [.needs, .debt, .savings, .wants]
}

/// What a category measures. JSON: {"type": "spending" | "savings" | "debt", "accountId": ...}.
public struct BudgetTarget: Codable, Hashable, Sendable {
    public enum Kind: String, Codable, Sendable { case spending, savings, debt }
    public var type: Kind
    public var accountId: AccountId

    public init(_ type: Kind, _ accountId: AccountId) {
        self.type = type
        self.accountId = accountId
    }
}

public struct BudgetCategory: Codable, Hashable, Sendable, Identifiable {
    public var id: String
    public var name: String
    public var group: BudgetGroup
    public var target: BudgetTarget
    public var builtIn: Bool

    public init(id: String, name: String, group: BudgetGroup, target: BudgetTarget, builtIn: Bool) {
        self.id = id
        self.name = name
        self.group = group
        self.target = target
        self.builtIn = builtIn
    }
}

public struct BudgetLine: Codable, Hashable, Sendable {
    public var categoryId: String
    public var planned: Cents
}

public struct BudgetPlan: Codable, Hashable, Sendable {
    public var month: MonthKey
    public var plannedIncome: Cents
    public var lines: [BudgetLine]
    public var updatedAt: String
}

public struct BudgetState: Codable, Hashable, Sendable {
    public var categories: [BudgetCategory]
    public var plans: [String: BudgetPlan]

    public func plan(for month: MonthKey) -> BudgetPlan? { plans[month.description] }
}

public enum Budgeting {
    public enum LineStatus: String, Sendable { case onTrack = "on_track", nearLimit = "near_limit", over, unplanned, notStarted = "not_started" }

    public struct LineView: Hashable, Sendable, Identifiable {
        public var id: String { category.id }
        public var category: BudgetCategory
        public var planned: Cents
        public var actual: Cents
        public var remaining: Cents
        public var utilizationBps: BasisPoints
        public var status: LineStatus
    }

    public struct GroupView: Hashable, Sendable {
        public var group: BudgetGroup
        public var planned: Cents
        public var actual: Cents
        public var lines: [LineView]
    }

    public struct View: Hashable, Sendable {
        public var month: MonthKey
        public var plannedIncome: Cents
        public var actualIncome: Cents
        public var totalPlanned: Cents
        public var totalActual: Cents
        /// Planned income minus planned lines: positive is money without a job yet.
        public var unallocated: Cents
        public var plannedSavingsRateBps: BasisPoints
        public var actualCashFlow: Cents
        public var groups: [GroupView]
        public var unplannedSpending: [CategoryAmount]
    }

    public static func defaultSpendingCategories() -> [BudgetCategory] {
        func spend(_ id: String, _ name: String, _ group: BudgetGroup, _ accountId: AccountId) -> BudgetCategory {
            BudgetCategory(id: id, name: name, group: group, target: BudgetTarget(.spending, accountId), builtIn: true)
        }
        typealias S = SystemAccounts.Spending
        return [
            spend("housing", "Housing", .needs, S.housing), spend("utilities", "Utilities", .needs, S.utilities),
            spend("groceries", "Groceries", .needs, S.groceries), spend("transportation", "Transportation", .needs, S.transportation),
            spend("insurance", "Insurance", .needs, S.insurance), spend("health", "Health", .needs, S.health),
            spend("dining", "Dining out", .wants, S.dining), spend("entertainment", "Entertainment", .wants, S.entertainment),
            spend("subscriptions", "Subscriptions", .wants, S.subscriptions), spend("personal", "Personal & shopping", .wants, S.personal),
            spend("other", "Other spending", .wants, S.other),
        ]
    }

    /// Ledger-measured activity for one category in a month.
    public static func categoryActual(_ ledger: LedgerState, _ filter: ScopeFilter, _ month: MonthKey, _ target: BudgetTarget) -> Cents {
        var total = 0
        for t in ledger.transactions where t.status == .posted && t.effectiveDate.isIn(month) {
            guard FinancialSummary.isInScope(t, ledger, filter) else { continue }
            if target.type == .debt {
                if (t.type == .loanPayment || t.type == .creditCardPayment) && t.details?.debtAccountId == target.accountId {
                    total += t.entries.filter { $0.direction == .credit }.reduce(0) { $0 + $1.amount.rawValue }
                }
                continue
            }
            for entry in t.entries where entry.accountId == target.accountId {
                if target.type == .spending { total += entry.signed } else if t.type == .transfer || t.type == .reversal { total += entry.signed }
            }
        }
        return Cents(total)
    }

    static func status(planned: Cents, actual: Cents) -> LineStatus {
        if planned == .zero { return actual > .zero ? .unplanned : .notStarted }
        if actual > planned { return .over }
        if actual == .zero { return .notStarted }
        return MoneyMath.ratioBps(actual, planned) >= 9000 ? .nearLimit : .onTrack
    }

    public static func view(_ ledger: LedgerState, _ filter: ScopeFilter, _ state: BudgetState, _ month: MonthKey) -> View {
        let plan = state.plan(for: month)
        var planned: [String: Cents] = [:]
        for line in plan?.lines ?? [] { planned[line.categoryId] = line.planned }
        let lines = state.categories.map { category -> LineView in
            let p = planned[category.id] ?? .zero
            let actual = categoryActual(ledger, filter, month, category.target)
            return LineView(category: category, planned: p, actual: actual, remaining: p - actual,
                            utilizationBps: p == .zero ? 0 : MoneyMath.ratioBps(actual, p), status: status(planned: p, actual: actual))
        }
        let groups = BudgetGroup.displayOrder.map { group -> GroupView in
            let groupLines = lines.filter { $0.category.group == group }
            return GroupView(group: group, planned: groupLines.reduce(.zero) { $0 + $1.planned }, actual: groupLines.reduce(.zero) { $0 + $1.actual }, lines: groupLines)
        }
        let cashFlow = FinancialSummary.monthlyCashFlow(ledger, filter, month)
        let tracked = Set(state.categories.filter { $0.target.type == .spending }.map(\.target.accountId))
        let unplanned = cashFlow.expensesByCategory.filter { !tracked.contains($0.accountId) }
        let plannedIncome = plan?.plannedIncome ?? .zero
        let totalPlanned = lines.reduce(Cents.zero) { $0 + $1.planned }
        let totalActual = lines.reduce(Cents.zero) { $0 + $1.actual } + unplanned.reduce(Cents.zero) { $0 + $1.amount }
        let plannedSavings = groups.first { $0.group == .savings }?.planned ?? .zero
        return View(month: month, plannedIncome: plannedIncome, actualIncome: cashFlow.income, totalPlanned: totalPlanned, totalActual: totalActual,
                    unallocated: plannedIncome - totalPlanned, plannedSavingsRateBps: MoneyMath.ratioBps(plannedSavings, plannedIncome),
                    actualCashFlow: cashFlow.income - totalActual, groups: groups, unplannedSpending: unplanned)
    }

    /// A new plan with one line set; zero removes the line.
    public static func settingLine(_ plan: BudgetPlan, categoryId: String, planned: Cents, updatedAt: String) -> DomainResult<BudgetPlan> {
        if planned < .zero || !planned.isSafe { return fail(.invalidAmount, "Planned amounts must be zero or more", field: "amount") }
        var next = plan
        next.lines.removeAll { $0.categoryId == categoryId }
        if planned > .zero { next.lines.append(BudgetLine(categoryId: categoryId, planned: planned)) }
        next.updatedAt = updatedAt
        return .success(next)
    }

    /// The month's plan, or a copy of the latest earlier plan, or an empty plan.
    public static func plan(for month: MonthKey, in state: BudgetState, updatedAt: String) -> BudgetPlan {
        if let existing = state.plan(for: month) { return existing }
        let previous = state.plans.values.filter { $0.month < month }.max { $0.month < $1.month }
        return BudgetPlan(month: month, plannedIncome: previous?.plannedIncome ?? .zero, lines: previous?.lines ?? [], updatedAt: updatedAt)
    }

    public static func slugify(_ name: String) -> String {
        var out = ""
        var lastWasDash = false
        for scalar in name.lowercased().trimmingCharacters(in: .whitespacesAndNewlines).unicodeScalars {
            if ("a"..."z").contains(scalar) || ("0"..."9").contains(scalar) {
                out.unicodeScalars.append(scalar)
                lastWasDash = false
            } else if !lastWasDash {
                out += "-"
                lastWasDash = true
            }
        }
        if out.hasPrefix("-") { out.removeFirst() }
        if out.hasSuffix("-") { out.removeLast() }
        return String(out.prefix(40))
    }
}
