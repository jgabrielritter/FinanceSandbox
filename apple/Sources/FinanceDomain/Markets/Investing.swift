/// Brokerage state transitions (`src/services/investing.ts`): opening the account, placing and
/// cancelling orders, filling open orders as the clock moves, payouts, watchlist, targets and
/// rebalancing. Pure functions over the ledger and the investing state.
public enum Investing {
    public static let brokerageInstitution = "Sandbox Brokerage"

    public struct State: Hashable, Sendable {
        public var ledger: LedgerState
        public var investing: InvestingState
        public var today: SimDate

        public init(ledger: LedgerState, investing: InvestingState, today: SimDate) {
            self.ledger = ledger
            self.investing = investing
            self.today = today
        }
    }

    /// Opens the brokerage cash account and its holdings sub-account. Opening again is a no-op.
    public static func openBrokerage(_ state: State) -> DomainResult<(state: State, opened: Bool)> {
        if Orders.hasAccount(state.ledger, .brokerage) { return .success((state, false)) }
        let cash = Account(id: InvestAccount.brokerage.cashAccountId, name: "Sandbox Brokerage Account", kind: .brokerageCash, scope: .profile, openedOn: state.today, institution: brokerageInstitution, mask: "7720")
        let holdings = Account(id: InvestAccount.brokerage.holdingsAccountId, name: "Sandbox Brokerage Account — holdings", kind: .securities, scope: .profile, openedOn: state.today, institution: brokerageInstitution, parentAccountId: InvestAccount.brokerage.cashAccountId)
        switch Ledger.openAccount(state.ledger, cash).flatMap({ Ledger.openAccount($0, holdings) }) {
        case .failure(let error): return .failure(error)
        case .success(let ledger):
            var next = state
            next.ledger = ledger
            return .success((next, true))
        }
    }

    static func fillCommand(_ order: Order, _ price: MarketData.PriceObservation) -> FinancialCommand {
        let symbol = MarketData.instrument(order.instrumentId)?.symbol ?? order.instrumentId
        let account = order.investAccount
        let description = "\(order.account == .retirement ? "Retirement plan: " : "")\(order.side == .buy ? "Buy" : "Sell") \(Holdings.formatShares(order.quantityUnits)) \(symbol) at \(MoneyFormat.string(price.priceCents)) (\(order.type.rawValue) order \(order.id))"
        let action: FinancialCommand.Action = order.side == .buy
            ? .investmentBuy(cashAccountId: account.cashAccountId, securitiesAccountId: account.holdingsAccountId, instrumentId: order.instrumentId, quantityUnits: order.quantityUnits, priceCents: price.priceCents, fee: .zero)
            : .investmentSell(cashAccountId: account.cashAccountId, securitiesAccountId: account.holdingsAccountId, instrumentId: order.instrumentId, quantityUnits: order.quantityUnits, priceCents: price.priceCents, fee: .zero)
        return FinancialCommand(action, idempotencyKey: "order:\(order.id):fill", source: TransactionSource(.brokerage), date: price.asOf > order.placedOn ? price.asOf : order.placedOn, description: description)
    }

    public struct OrderEvent: Hashable, Sendable {
        public var order: Order
        public var transaction: LedgerTransaction?
    }

    /// Applies a fill decision to one order. A fill the ledger refuses rejects the order with the ledger's reason.
    static func settle(_ ledger: LedgerState, _ order: Order, today: SimDate, placing: Bool, now: String) -> (ledger: LedgerState, order: Order, transaction: LedgerTransaction?) {
        var closed = order
        switch Orders.decideFill(order, today: today, placing: placing) {
        case .wait:
            return (ledger, order, nil)
        case .expire:
            closed.status = .expired
            closed.closedOn = today
            return (ledger, closed, nil)
        case .fill(let price):
            switch TransactionProcessor.process(ledger, fillCommand(order, price), PostingContext(recordedAt: now, today: today)) {
            case .failure(let error):
                closed.status = .rejected
                closed.closedOn = today
                closed.reason = error.message
                return (ledger, closed, nil)
            case .success(let outcome):
                closed.status = .filled
                closed.closedOn = today
                closed.fillPriceCents = price.priceCents
                closed.transactionId = outcome.transaction.id
                return (outcome.ledger, closed, outcome.transaction)
            }
        }
    }

    /// Places an order and fills it at once when the market allows. A retry with the same key returns the first order.
    public static func placeOrder(_ state: State, _ request: OrderRequest, requestKey: String, now: String) -> DomainResult<(state: State, order: Order, duplicate: Bool)> {
        if let existing = state.investing.orders.first(where: { $0.requestKey == requestKey }) { return .success((state, existing, true)) }
        if case .failure(let error) = Orders.check(state.ledger, state.investing.orders, request, today: state.today) { return .failure(error) }
        let order = Orders.newOrder(id: "ord-\(state.investing.orders.count + 1)", requestKey: requestKey, request, today: state.today)
        let settled = settle(state.ledger, order, today: state.today, placing: true, now: now)
        var next = state
        next.ledger = settled.ledger
        next.investing.orders.append(settled.order)
        return .success((next, settled.order, false))
    }

    public static func cancelOrder(_ state: State, orderId: String) -> DomainResult<(state: State, order: Order)> {
        guard let index = state.investing.orders.firstIndex(where: { $0.id == orderId }) else { return fail(.notFound, "Order not found") }
        var order = state.investing.orders[index]
        if order.status != .open { return fail(.invalidState, "This order is already \(order.status.rawValue)") }
        order.status = .cancelled
        order.closedOn = state.today
        var next = state
        next.investing.orders[index] = order
        return .success((next, order))
    }

    public struct PayoutEvent: Hashable, Sendable {
        public var account: InvestAccount
        public var instrumentId: String
        public var amount: Cents
        public var transaction: LedgerTransaction
    }

    /// Pays today's dividends and money market interest into each investment account's cash.
    public static func payDistributions(_ ledger: LedgerState, today: SimDate, now: String) -> (ledger: LedgerState, events: [PayoutEvent]) {
        var next = ledger
        var events: [PayoutEvent] = []
        for account in [InvestAccount.brokerage, .retirement] {
            guard Orders.hasAccount(next, account) else { continue }
            let holdings = Holdings.positions(next).filter { $0.securitiesAccountId == account.holdingsAccountId }
            for payout in Distributions.duePayouts(holdings, today: today) {
                let instrument = MarketData.instrument(payout.instrumentId)
                let symbol = instrument?.symbol ?? payout.instrumentId
                let what = instrument?.assetClass == .cashEquivalent ? "interest dividend" : "dividend"
                let key = account == .brokerage ? "payout:\(payout.instrumentId):\(today)" : "payout:\(account.rawValue):\(payout.instrumentId):\(today)"
                let command = FinancialCommand(.dividend(cashAccountId: account.cashAccountId, instrumentId: payout.instrumentId, amount: payout.amount), idempotencyKey: key, source: TransactionSource(.brokerage), date: today,
                                               description: "\(account == .retirement ? "Retirement plan: " : "")\(symbol) \(what) on \(Holdings.formatShares(payout.quantityUnits)) shares")
                guard case .success(let outcome) = TransactionProcessor.process(next, command, PostingContext(recordedAt: now, today: today)), !outcome.duplicate else { continue }
                next = outcome.ledger
                events.append(PayoutEvent(account: account, instrumentId: payout.instrumentId, amount: payout.amount, transaction: outcome.transaction))
            }
        }
        return (next, events)
    }

    /// Fills or expires open orders on one simulated day, oldest first.
    public static func processOpenOrders(_ ledger: LedgerState, _ investing: InvestingState, today: SimDate, now: String) -> (ledger: LedgerState, investing: InvestingState, events: [OrderEvent]) {
        guard investing.orders.contains(where: { $0.status == .open }) else { return (ledger, investing, []) }
        var next = ledger
        var events: [OrderEvent] = []
        var updated = investing
        for (i, order) in investing.orders.enumerated() where order.status == .open {
            let settled = settle(next, order, today: today, placing: false, now: now)
            next = settled.ledger
            if settled.order != order {
                events.append(OrderEvent(order: settled.order, transaction: settled.transaction))
                updated.orders[i] = settled.order
            }
        }
        return (next, updated, events)
    }

    public static func setWatching(_ investing: InvestingState, instrumentId: String, watching: Bool) -> DomainResult<InvestingState> {
        guard MarketData.instrument(instrumentId) != nil else { return fail(.notFound, "Choose an investment from the list", field: "instrumentId") }
        let has = investing.watchlist.contains(instrumentId)
        if has == watching { return .success(investing) }
        var next = investing
        next.watchlist = watching ? investing.watchlist + [instrumentId] : investing.watchlist.filter { $0 != instrumentId }
        return .success(next)
    }

    /// Saves the target mix for an account. An empty list clears it.
    public static func setTargets(_ state: State, account: InvestAccount, lines: [TargetLine]) -> DomainResult<State> {
        if !Orders.hasAccount(state.ledger, account) { return fail(.notFound, account == .brokerage ? "Open a brokerage account first" : "This profile has no retirement plan") }
        switch Rebalancing.checkTarget(account, lines) {
        case .failure(let error): return .failure(error)
        case .success(let kept):
            var targets = state.investing.targets ?? [:]
            if kept.isEmpty { targets[account.rawValue] = nil } else { targets[account.rawValue] = kept }
            var next = state
            next.investing.targets = targets
            return .success(next)
        }
    }

    /// Places the market orders that bring an account back to its target, sells first, all or nothing.
    public static func rebalance(_ state: State, account: InvestAccount, requestKey: String, now: String) -> DomainResult<(state: State, orders: [Order], duplicate: Bool)> {
        let previous = state.investing.orders.filter { $0.requestKey.hasPrefix("\(requestKey):") }
        if !previous.isEmpty { return .success((state, previous, true)) }
        guard let target = state.investing.target(for: account), !target.isEmpty else { return fail(.invalidState, "Set a target mix first") }
        if !MarketData.isTradingDay(state.today) { return fail(.invalidState, "Markets are closed today. Rebalance on a weekday, when orders fill at that day’s close.") }
        let plan = Rebalancing.plan(state.ledger, state.investing.orders, account: account, target: target, today: state.today)
        if plan.orders.isEmpty { return fail(.invalidState, "The account is already on target") }
        var next = state
        var placed: [Order] = []
        for (i, request) in plan.orders.enumerated() {
            switch placeOrder(next, request, requestKey: "\(requestKey):\(i)", now: now) {
            case .failure(let error): return .failure(error)
            case .success(let result):
                if result.order.status != .filled {
                    let text = "\(Orders.describe(result.order)) could not fill, so nothing was traded. \(result.order.reason ?? "")"
                    return fail(.invalidState, text.trimmingWhitespace())
                }
                next = result.state
                placed.append(result.order)
            }
        }
        return .success((next, placed, false))
    }

    /// One line for the audit log.
    public static func summarize(_ order: Order) -> String {
        let what = Orders.describe(order)
        switch order.status {
        case .open: return "\(order.id) placed: \(what)"
        case .filled: return "\(order.id) filled: \(what) at \(MoneyFormat.string(order.fillPriceCents ?? .zero))"
        case .cancelled: return "\(order.id) cancelled: \(what)"
        case .expired: return "\(order.id) expired unfilled: \(what)"
        case .rejected: return "\(order.id) rejected: \(what). \(order.reason ?? "")".trimmingWhitespace()
        }
    }
}

extension String {
    func trimmingWhitespace() -> String {
        var s = Substring(self)
        while let c = s.first, c.isWhitespace { s.removeFirst() }
        while let c = s.last, c.isWhitespace { s.removeLast() }
        return String(s)
    }
}
