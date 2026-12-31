import Foundation

/// Paying off several debts: minimum payments only, snowball, avalanche or a custom order.
///
/// Monthly rules (the same as `Amortization`): interest = balance × APR ÷ 12, rounded half to even,
/// added at the start of the month; then every debt gets its minimum (or what it still owes); then
/// the rest of the monthly budget goes to the first unpaid debt in the strategy's order. When a debt is
/// paid off, its minimum stays in the budget and rolls to the next debt (except under `.minimumOnly`,
/// which never pays more than the minimums).
public enum DebtPayoff {
    public struct Debt: Hashable, Sendable, Codable, Identifiable {
        public var id: String
        public var name: String
        public var balance: Cents
        public var aprBps: BasisPoints
        public var minimumPayment: Cents

        public init(id: String, name: String, balance: Cents, aprBps: BasisPoints, minimumPayment: Cents) {
            self.id = id
            self.name = name
            self.balance = balance
            self.aprBps = aprBps
            self.minimumPayment = minimumPayment
        }
    }

    public enum Strategy: Hashable, Sendable, Codable {
        case minimumOnly
        /// Smallest balance first.
        case snowball
        /// Highest APR first.
        case avalanche
        /// The order given by debt ids.
        case custom([String])

        public var label: String {
            switch self {
            case .minimumOnly: return "Minimum payments"
            case .snowball: return "Snowball (smallest balance first)"
            case .avalanche: return "Avalanche (highest rate first)"
            case .custom: return "Your order"
            }
        }
    }

    public struct DebtOutcome: Hashable, Sendable, Identifiable {
        public var id: String
        public var name: String
        /// Month (1-based) the debt reached zero; nil when it is not paid off within the limit.
        public var paidOffMonth: Int?
        public var interestPaid: Cents
        public var totalPaid: Cents
    }

    public struct MonthRow: Hashable, Sendable {
        public var month: Int
        public var totalBalance: Cents
        public var interest: Cents
        public var paid: Cents
    }

    public struct Result: Hashable, Sendable {
        public var strategy: Strategy
        /// Months until every debt is paid; nil when the plan never finishes (payments don't cover interest).
        public var months: Int?
        public var totalInterest: Cents
        public var totalPaid: Cents
        public var payoffOrder: [String]
        public var debts: [DebtOutcome]
        public var timeline: [MonthRow]
        public var paysOff: Bool { months != nil }
    }

    /// The longest plan simulated: 50 years.
    public static let monthLimit = 600

    public static func validate(_ debts: [Debt], budget: Cents, strategy: Strategy) -> DomainError? {
        if debts.isEmpty { return DomainError(.validation, "Add at least one debt", field: "debts") }
        if debts.count > 20 { return DomainError(.validation, "Compare up to 20 debts", field: "debts") }
        if Set(debts.map(\.id)).count != debts.count { return DomainError(.validation, "Each debt needs its own id", field: "debts") }
        for debt in debts {
            if let error = PlanningMath.first(
                PlanningMath.checkAmount(debt.balance, "balance", "A balance"),
                PlanningMath.checkAmount(debt.minimumPayment, "minimumPayment", "A minimum payment"),
                PlanningMath.checkRate(debt.aprBps, "aprBps", "An APR")
            ) { return error }
        }
        let minimums = debts.reduce(Cents.zero) { $0 + min($1.minimumPayment, $1.balance) }
        if strategy != .minimumOnly && budget < minimums {
            return DomainError(.invalidAmount, "The monthly budget must cover the minimum payments (\(MoneyFormat.string(minimums)))", field: "budget")
        }
        if case .custom(let order) = strategy, Set(order) != Set(debts.map(\.id)) {
            return DomainError(.validation, "Put every debt in the order once", field: "order")
        }
        return nil
    }

    /// Order of attack for the extra money. Ties keep the order the debts were given in.
    public static func order(_ debts: [Debt], _ strategy: Strategy) -> [String] {
        let indexed = Array(debts.enumerated())
        switch strategy {
        case .minimumOnly: return debts.map(\.id)
        case .snowball:
            return indexed.sorted { $0.element.balance == $1.element.balance ? $0.offset < $1.offset : $0.element.balance < $1.element.balance }.map(\.element.id)
        case .avalanche:
            return indexed.sorted { $0.element.aprBps == $1.element.aprBps ? $0.offset < $1.offset : $0.element.aprBps > $1.element.aprBps }.map(\.element.id)
        case .custom(let ids): return ids
        }
    }

    /// One month of the rules above. Returns the interest added and the amount paid.
    /// Used by the calculator, the what-if projection and the scenarios.
    public static func step(_ balances: inout [String: Cents], debts: [Debt], order: [String], budget: Cents, rollover: Bool) -> (interest: Cents, paid: Cents, perDebt: [String: (interest: Cents, paid: Cents)]) {
        var perDebt: [String: (interest: Cents, paid: Cents)] = [:]
        var totalInterest = Cents.zero
        for debt in debts {
            let balance = balances[debt.id] ?? .zero
            guard balance > .zero else { continue }
            let interest = MoneyMath.applyRatio(balance, debt.aprBps, 120_000)
            balances[debt.id] = balance + interest
            totalInterest += interest
            perDebt[debt.id] = (interest, .zero)
        }
        var available = rollover ? budget : debts.reduce(Cents.zero) { $0 + (balances[$1.id] ?? .zero > .zero ? $1.minimumPayment : .zero) }
        var paid = Cents.zero
        func pay(_ id: String, _ amount: Cents) {
            let owed = balances[id] ?? .zero
            let payment = min(amount, owed, available)
            guard payment > .zero else { return }
            balances[id] = owed - payment
            available -= payment
            paid += payment
            perDebt[id, default: (.zero, .zero)].paid += payment
        }
        for debt in debts { pay(debt.id, debt.minimumPayment) }
        if rollover { for id in order { pay(id, available) } }
        return (totalInterest, paid, perDebt)
    }

    public static func plan(_ debts: [Debt], monthlyBudget: Cents, strategy: Strategy) -> DomainResult<Result> {
        if let error = validate(debts, budget: monthlyBudget, strategy: strategy) { return .failure(error) }
        let order = order(debts, strategy)
        var balances = Dictionary(uniqueKeysWithValues: debts.map { ($0.id, $0.balance) })
        var outcomes = Dictionary(uniqueKeysWithValues: debts.map { ($0.id, DebtOutcome(id: $0.id, name: $0.name, paidOffMonth: $0.balance <= .zero ? 0 : nil, interestPaid: .zero, totalPaid: .zero)) })
        var payoffOrder: [String] = debts.filter { $0.balance <= .zero }.map(\.id)
        var timeline: [MonthRow] = []
        var totalInterest = Cents.zero
        var totalPaid = Cents.zero
        var month = 0
        while balances.values.contains(where: { $0 > .zero }) && month < monthLimit {
            month += 1
            let before = balances.values.reduce(Cents.zero, +)
            let result = step(&balances, debts: debts, order: order, budget: monthlyBudget, rollover: strategy != .minimumOnly)
            totalInterest += result.interest
            totalPaid += result.paid
            for (id, flow) in result.perDebt {
                outcomes[id]!.interestPaid += flow.interest
                outcomes[id]!.totalPaid += flow.paid
                if balances[id]! <= .zero && outcomes[id]!.paidOffMonth == nil {
                    outcomes[id]!.paidOffMonth = month
                    payoffOrder.append(id)
                }
            }
            let after = balances.values.reduce(Cents.zero, +)
            timeline.append(MonthRow(month: month, totalBalance: after, interest: result.interest, paid: result.paid))
            // Stop early when the balance can only grow: payments no longer cover interest.
            if after >= before && month >= 12 && after > .zero { break }
        }
        let finished = !balances.values.contains(where: { $0 > .zero })
        return .success(Result(strategy: strategy, months: finished ? month : nil, totalInterest: totalInterest, totalPaid: totalPaid,
                               payoffOrder: payoffOrder, debts: debts.map { outcomes[$0.id]! }, timeline: timeline))
    }

    /// Every built-in strategy side by side.
    public static func compare(_ debts: [Debt], monthlyBudget: Cents) -> DomainResult<[Result]> {
        var results: [Result] = []
        for strategy in [Strategy.minimumOnly, .snowball, .avalanche] {
            switch plan(debts, monthlyBudget: monthlyBudget, strategy: strategy) {
            case .failure(let error): return .failure(error)
            case .success(let result): results.append(result)
            }
        }
        return .success(results)
    }
}
