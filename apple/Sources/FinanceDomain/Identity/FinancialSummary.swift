import Foundation

/// Read-only projections of the simulated financial identity (`src/domain/identity/summary.ts`).
/// Every figure is derived from ledger entries; nothing here stores a balance.

public enum ScopeFilter: Hashable, Sendable {
    case profile
    case challenge(String)

    public func includes(_ account: Account) -> Bool {
        switch self {
        case .profile: return account.scope == .profile
        case .challenge(let id): return account.scope == .challenge && account.challengeId == id
        }
    }
}

public struct CategoryAmount: Hashable, Sendable {
    public var accountId: AccountId
    public var name: String
    public var amount: Cents
}

public struct MonthlyCashFlow: Hashable, Sendable {
    public var month: MonthKey
    public var income: Cents
    public var incomeBySource: [CategoryAmount]
    /// Everyday spending categories.
    public var spending: Cents
    /// Interest charges and fees.
    public var financingCosts: Cents
    public var expenses: Cents
    public var expensesByCategory: [CategoryAmount]
    /// Net transfers into savings accounts.
    public var savedToSavings: Cents
    /// Principal repaid on loans and cards (reduces debt; not an expense).
    public var debtPrincipalPaid: Cents
    public var net: Cents
}

public struct SavingsGoal: Codable, Hashable, Sendable, Identifiable {
    public var id: String
    public var name: String
    public var accountId: AccountId
    public var target: Cents
    public var targetDate: SimDate?
    public var createdOn: SimDate

    public init(id: String, name: String, accountId: AccountId, target: Cents, targetDate: SimDate? = nil, createdOn: SimDate) {
        self.id = id
        self.name = name
        self.accountId = accountId
        self.target = target
        self.targetDate = targetDate
        self.createdOn = createdOn
    }
}

/// A price for valuing holdings.
public struct PriceObservation: Hashable, Sendable {
    public var instrumentId: String
    public var asOf: SimDate
    public var priceCents: Cents

    public init(instrumentId: String, asOf: SimDate, priceCents: Cents) {
        self.instrumentId = instrumentId
        self.asOf = asOf
        self.priceCents = priceCents
    }
}

public typealias PriceLookup = @Sendable (_ instrumentId: String, _ asOf: SimDate) -> PriceObservation?

/// The synthetic market's latest close, as `valuePositions` in `src/domain/identity/summary.ts` uses.
public let marketPrices: PriceLookup = { id, asOf in
    MarketData.latestPrice(id, asOf).map { PriceObservation(instrumentId: $0.instrumentId, asOf: $0.asOf, priceCents: $0.priceCents) }
}

public enum FinancialSummary {
    /// The scope a transaction belongs to, from the non-system accounts it touches.
    public static func scope(of transaction: LedgerTransaction, in ledger: LedgerState) -> ScopeFilter? {
        for entry in transaction.entries {
            if let account = ledger.accounts[entry.accountId], account.scope == .challenge, let id = account.challengeId { return .challenge(id) }
        }
        for entry in transaction.entries where ledger.accounts[entry.accountId]?.scope == .profile { return .profile }
        return nil
    }

    public static func isInScope(_ transaction: LedgerTransaction, _ ledger: LedgerState, _ filter: ScopeFilter) -> Bool {
        scope(of: transaction, in: ledger) == filter
    }

    /// Sorts by amount, largest first, keeping first-seen order for ties (JavaScript's stable sort).
    private static func ranked(_ order: [AccountId], _ totals: [AccountId: Int], _ ledger: LedgerState) -> [CategoryAmount] {
        order.enumerated()
            .compactMap { index, id -> (Int, CategoryAmount)? in
                let amount = totals[id] ?? 0
                return amount == 0 ? nil : (index, CategoryAmount(accountId: id, name: ledger.accounts[id]?.name ?? id, amount: Cents(amount)))
            }
            .sorted { $0.1.amount == $1.1.amount ? $0.0 < $1.0 : $0.1.amount > $1.1.amount }
            .map(\.1)
    }

    public static func monthlyCashFlow(_ ledger: LedgerState, _ filter: ScopeFilter, _ month: MonthKey) -> MonthlyCashFlow {
        var incomeOrder: [AccountId] = []
        var income: [AccountId: Int] = [:]
        var expenseOrder: [AccountId] = []
        var expenses: [AccountId: Int] = [:]
        var saved = 0
        var principal = 0
        for t in ledger.transactions where t.status == .posted && t.effectiveDate.isIn(month) && t.type != .openingBalance {
            guard isInScope(t, ledger, filter) else { continue }
            for entry in t.entries {
                guard let account = ledger.accounts[entry.accountId] else { continue }
                if account.accountClass == .income {
                    if income[account.id] == nil { incomeOrder.append(account.id) }
                    income[account.id, default: 0] += entry.direction == .credit ? entry.amount.rawValue : -entry.amount.rawValue
                } else if account.accountClass == .expense {
                    if expenses[account.id] == nil { expenseOrder.append(account.id) }
                    expenses[account.id, default: 0] += entry.signed
                } else if account.kind == .savings && filter.includes(account) && (t.type == .transfer || t.type == .reversal) {
                    saved += entry.signed
                } else if account.accountClass == .liability && filter.includes(account) && (t.type == .loanPayment || t.type == .creditCardPayment) {
                    principal += entry.signed
                }
            }
        }
        let byCategory = ranked(expenseOrder, expenses, ledger)
        let spending = byCategory.filter { SystemAccounts.isSpendingCategory($0.accountId) }.reduce(Cents.zero) { $0 + $1.amount }
        let totalExpenses = byCategory.reduce(Cents.zero) { $0 + $1.amount }
        let bySource = ranked(incomeOrder, income, ledger)
        let totalIncome = bySource.reduce(Cents.zero) { $0 + $1.amount }
        return MonthlyCashFlow(month: month, income: totalIncome, incomeBySource: bySource, spending: spending,
                               financingCosts: totalExpenses - spending, expenses: totalExpenses, expensesByCategory: byCategory,
                               savedToSavings: Cents(saved), debtPrincipalPaid: Cents(principal), net: totalIncome - totalExpenses)
    }

    public static func cashFlowHistory(_ ledger: LedgerState, _ filter: ScopeFilter, asOf: SimDate, months: Int) -> [MonthlyCashFlow] {
        let end = asOf.monthKey
        return (0..<months).map { monthlyCashFlow(ledger, filter, end.adding(months: $0 - months + 1)) }
    }

    public struct GoalProgress: Hashable, Sendable {
        public var goal: SavingsGoal
        public var saved: Cents
        public var remaining: Cents
        /// 0...10000
        public var progressBps: Int
    }

    public static func goalProgress(_ ledger: LedgerState, _ goal: SavingsGoal) -> GoalProgress {
        let saved = max(.zero, Ledger.balance(ledger, goal.accountId)?.posted ?? .zero)
        let progress = goal.target <= .zero ? 10_000 : min(10_000, (saved.rawValue * 10_000) / goal.target.rawValue)
        return GoalProgress(goal: goal, saved: saved, remaining: max(.zero, goal.target - saved), progressBps: progress)
    }

    /// Recent posted and pending transactions in scope, newest first.
    public static func recentTransactions(_ ledger: LedgerState, _ filter: ScopeFilter, limit: Int = 8) -> [LedgerTransaction] {
        Array(ledger.transactions
            .filter { $0.type != .openingBalance && isInScope($0, ledger, filter) }
            .sorted { $0.effectiveDate == $1.effectiveDate ? $0.sequence > $1.sequence : $0.effectiveDate > $1.effectiveDate }
            .prefix(limit))
    }

    public struct DisplayFlow: Hashable, Sendable {
        public enum Direction: String, Sendable { case incoming = "in", outgoing = "out", internalMove = "internal" }
        /// Signed from the learner's point of view (negative = money out).
        public var amount: Cents
        public var direction: Direction
    }

    /// Money in, money out, or a move between the learner's own accounts.
    public static func displayFlow(_ ledger: LedgerState, _ t: LedgerTransaction) -> DisplayFlow {
        var assetNet = 0
        var liabilityNet = 0
        var gross = 0
        for entry in t.entries {
            if entry.direction == .debit { gross += entry.amount.rawValue }
            guard let account = ledger.accounts[entry.accountId], account.scope != .system else { continue }
            if account.accountClass == .asset { assetNet += entry.signed }
            if account.accountClass == .liability { liabilityNet += entry.signed }
        }
        if assetNet != 0 { return DisplayFlow(amount: Cents(assetNet), direction: assetNet > 0 ? .incoming : .outgoing) }
        if liabilityNet != 0 { return DisplayFlow(amount: Cents(liabilityNet), direction: liabilityNet > 0 ? .incoming : .outgoing) }
        return DisplayFlow(amount: Cents(gross), direction: .internalMove)
    }

    // MARK: - Snapshot

    public struct ValuedPosition: Hashable, Sendable {
        public var position: Holdings.Position
        public var price: PriceObservation?
        public var marketValue: Cents
        public var unrealizedGain: Cents
    }

    public struct AccountView: Hashable, Sendable, Identifiable {
        public var id: AccountId { account.id }
        public var account: Account
        public var balance: AccountBalance
        public var holdings: [ValuedPosition]
        public var holdingsValue: Cents
        public var totalValue: Cents
    }

    public struct Snapshot: Hashable, Sendable {
        public var asOf: SimDate
        public var accounts: [AccountView]
        public var cash: Cents
        public var checking: Cents
        public var savings: Cents
        public var investments: Cents
        public var investmentCostBasis: Cents
        public var unrealizedGain: Cents
        public var totalAssets: Cents
        public var liabilities: Cents
        public var netWorth: Cents
        public var pendingOutflows: Cents
        public var valuationAsOf: SimDate?
    }

    static let displayOrder: [AccountKind] = [.checking, .savings, .cash, .brokerageCash, .retirementCash, .creditCard, .loan]

    /// Net worth and account views. Holdings without a price are valued at cost, as in the web app.
    public static func snapshot(_ ledger: LedgerState, _ filter: ScopeFilter, asOf: SimDate, prices: PriceLookup = marketPrices) -> Snapshot {
        let balances = Ledger.balances(ledger)
        let positions = Holdings.positions(ledger).map { p -> ValuedPosition in
            let price = prices(p.instrumentId, asOf)
            let value = price.map { Holdings.extendedValue(quantityUnits: p.quantityUnits, priceCents: $0.priceCents) } ?? p.costBasis
            return ValuedPosition(position: p, price: price, marketValue: value, unrealizedGain: value - p.costBasis)
        }
        let accounts = ledger.accounts.values.filter { filter.includes($0) }
        var views: [AccountView] = []
        var cash = Cents.zero, checking = Cents.zero, savings = Cents.zero, investments = Cents.zero
        var costBasis = Cents.zero, liabilities = Cents.zero, pendingOutflows = Cents.zero
        var valuationAsOf: SimDate?
        for account in accounts where account.kind != .securities {
            let balance = balances[account.id]!
            let securityIds = Set(accounts.filter { $0.kind == .securities && $0.parentAccountId == account.id }.map(\.id))
            let holdings = positions.filter { securityIds.contains($0.position.securitiesAccountId) }
            let holdingsValue = holdings.reduce(Cents.zero) { $0 + $1.marketValue }
            for h in holdings {
                costBasis += h.position.costBasis
                if let price = h.price, valuationAsOf == nil || price.asOf < valuationAsOf! { valuationAsOf = price.asOf }
            }
            if account.accountClass == .asset {
                if balance.available < balance.posted { pendingOutflows += balance.posted - balance.available }
                if account.kind == .brokerageCash || account.kind == .retirementCash {
                    investments += holdingsValue + balance.posted
                } else {
                    cash += balance.posted
                    if account.kind == .checking { checking += balance.posted }
                    if account.kind == .savings { savings += balance.posted }
                }
            } else if account.accountClass == .liability {
                liabilities += balance.posted
            }
            views.append(AccountView(account: account, balance: balance, holdings: holdings, holdingsValue: holdingsValue,
                                     totalValue: account.accountClass == .asset ? balance.posted + holdingsValue : balance.posted))
        }
        func rank(_ kind: AccountKind) -> Int { displayOrder.firstIndex(of: kind) ?? -1 }
        views.sort { a, b in
            rank(a.account.kind) == rank(b.account.kind) ? a.account.name.localizedCompare(b.account.name) == .orderedAscending : rank(a.account.kind) < rank(b.account.kind)
        }
        let investedCash = views.filter { $0.account.kind == .brokerageCash || $0.account.kind == .retirementCash }.reduce(Cents.zero) { $0 + $1.balance.posted }
        let totalAssets = cash + investments
        return Snapshot(asOf: asOf, accounts: views, cash: cash, checking: checking, savings: savings, investments: investments,
                        investmentCostBasis: costBasis, unrealizedGain: investments - investedCash - costBasis, totalAssets: totalAssets,
                        liabilities: liabilities, netWorth: totalAssets - liabilities, pendingOutflows: pendingOutflows, valuationAsOf: valuationAsOf)
    }
}
