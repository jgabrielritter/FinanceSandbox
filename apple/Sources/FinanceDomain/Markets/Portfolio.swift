import Foundation

/// Read-only view of an investment account (`src/domain/markets/portfolio.ts`).
public enum Portfolio {
    public struct Holding: Hashable, Sendable, Identifiable {
        public var instrument: MarketData.Instrument
        public var quantityUnits: Int
        public var costBasis: Cents
        public var price: MarketData.PriceObservation?
        public var marketValue: Cents
        public var unrealizedGain: Cents
        public var weightBps: BasisPoints
        public var dayChange: Cents?
        public var id: String { instrument.id }
    }

    public enum SliceKey: Hashable, Sendable {
        case assetClass(MarketData.AssetClass)
        case cash
    }

    public struct AllocationSlice: Hashable, Sendable {
        public var key: SliceKey
        public var label: String
        public var value: Cents
        public var weightBps: BasisPoints
    }

    public struct Insight: Hashable, Sendable, Identifiable {
        public enum Tone: String, Sendable { case info, caution }
        public var id: String
        public var tone: Tone
        public var title: String
        public var body: String
    }

    public struct View: Hashable, Sendable {
        public var account: InvestAccount
        public var opened: Bool
        public var asOf: SimDate
        public var buyingPower: Orders.BuyingPower
        public var holdings: [Holding]
        public var holdingsValue: Cents
        public var costBasis: Cents
        public var unrealizedGain: Cents
        public var realizedGain: Cents
        public var dividendsReceived: Cents
        public var estimatedAnnualIncome: Cents
        public var totalValue: Cents
        public var allocation: [AllocationSlice]
        public var weightedExpenseRatioBps: BasisPoints
        public var openOrders: [Order]
        public var closedOrders: [Order]
        public var insights: [Insight]
    }

    /// JavaScript `Math.round` for a non-negative ratio of integers.
    static func roundHalfUp(_ n: Int, _ d: Int) -> Int { MarketData.jsRound(n, d) }

    public static func view(_ ledger: LedgerState, _ allOrders: [Order], today: SimDate, account: InvestAccount = .brokerage) -> View {
        let orders = allOrders.filter { $0.investAccount == account }
        let opened = Orders.hasAccount(ledger, account)
        let power = Orders.buyingPower(ledger, orders, today: today, account: account)
        let positions = Holdings.positions(ledger).filter { $0.securitiesAccountId == account.holdingsAccountId && $0.quantityUnits > 0 }

        var holdings: [Holding] = []
        for position in positions {
            guard let instrument = MarketData.instrument(position.instrumentId) else { continue }
            let price = MarketData.latestPrice(instrument.id, today)
            let marketValue = price.map { Holdings.extendedValue(quantityUnits: position.quantityUnits, priceCents: $0.priceCents) } ?? position.costBasis
            let previous = price.flatMap { MarketData.latestPrice(instrument.id, $0.asOf.adding(days: -1)) }
            holdings.append(Holding(instrument: instrument, quantityUnits: position.quantityUnits, costBasis: position.costBasis, price: price, marketValue: marketValue,
                                    unrealizedGain: marketValue - position.costBasis, weightBps: 0,
                                    dayChange: previous.map { marketValue - Holdings.extendedValue(quantityUnits: position.quantityUnits, priceCents: $0.priceCents) }))
        }
        let holdingsValue = holdings.reduce(Cents.zero) { $0 + $1.marketValue }
        for i in holdings.indices { holdings[i].weightBps = MoneyMath.ratioBps(holdings[i].marketValue, holdingsValue) }
        holdings = holdings.enumerated().sorted { a, b in
            if a.element.marketValue != b.element.marketValue { return a.element.marketValue > b.element.marketValue }
            if a.element.instrument.symbol != b.element.instrument.symbol { return a.element.instrument.symbol < b.element.instrument.symbol }
            return a.offset < b.offset
        }.map(\.element)

        let costBasis = holdings.reduce(Cents.zero) { $0 + $1.costBasis }
        let totalValue = holdingsValue + power.cash

        var classOrder: [MarketData.AssetClass] = []
        var byClass: [MarketData.AssetClass: Cents] = [:]
        for h in holdings {
            if byClass[h.instrument.assetClass] == nil { classOrder.append(h.instrument.assetClass) }
            byClass[h.instrument.assetClass, default: .zero] += h.marketValue
        }
        var allocation = classOrder.map { AllocationSlice(key: .assetClass($0), label: $0.label, value: byClass[$0]!, weightBps: MoneyMath.ratioBps(byClass[$0]!, totalValue)) }
        if power.cash > .zero {
            allocation.append(AllocationSlice(key: .cash, label: account == .brokerage ? "Brokerage cash" : "Plan cash", value: power.cash, weightBps: MoneyMath.ratioBps(power.cash, totalValue)))
        }
        allocation = allocation.enumerated().sorted { a, b in
            a.element.value != b.element.value ? a.element.value > b.element.value : a.offset < b.offset
        }.map(\.element)

        var realized = Cents.zero
        var dividends = Cents.zero
        for t in ledger.transactions where t.status == .posted {
            if t.type == .investmentSell && t.entries.contains(where: { $0.accountId == account.holdingsAccountId }) { realized += t.details?.realizedGain ?? .zero }
            if t.type == .dividend { dividends += t.entries.first { $0.accountId == account.cashAccountId && $0.direction == .debit }?.amount ?? .zero }
        }

        let weightedExpense = holdingsValue > .zero
            ? roundHalfUp(holdings.filter { $0.instrument.expenseRatioBps != nil }.reduce(0) { $0 + $1.marketValue.rawValue * ($1.instrument.expenseRatioBps ?? 0) }, holdingsValue.rawValue)
            : 0

        var view = View(account: account, opened: opened, asOf: today, buyingPower: power, holdings: holdings, holdingsValue: holdingsValue, costBasis: costBasis,
                        unrealizedGain: holdingsValue - costBasis, realizedGain: realized, dividendsReceived: dividends,
                        estimatedAnnualIncome: holdings.reduce(Cents.zero) { $0 + Distributions.estimatedAnnualIncome($1.instrument, marketValue: $1.marketValue) },
                        totalValue: totalValue, allocation: allocation, weightedExpenseRatioBps: weightedExpense,
                        openOrders: orders.filter { $0.status == .open }, closedOrders: orders.filter { $0.status != .open }.reversed(), insights: [])
        view.insights = insights(view)
        return view
    }

    /// Observations, not advice.
    public static func insights(_ view: View) -> [Insight] {
        var out: [Insight] = []
        guard view.holdingsValue > .zero else { return out }
        if let biggest = view.holdings.first(where: { $0.instrument.type == .stock }), biggest.weightBps > 2_000 {
            out.append(Insight(id: "concentration", tone: .caution, title: "\(biggest.instrument.symbol) is \(roundHalfUp(biggest.weightBps, 100))% of your holdings",
                               body: "A single company can fall sharply for reasons that have nothing to do with the wider market. Funds spread that risk across hundreds or thousands of companies."))
        }
        var classes: [MarketData.AssetClass] = []
        for h in view.holdings where !classes.contains(h.instrument.assetClass) { classes.append(h.instrument.assetClass) }
        if classes.count == 1 {
            out.append(Insight(id: "single-asset-class", tone: .info, title: "Everything is in \(classes[0].label.lowercased())",
                               body: "Different asset classes tend to rise and fall at different times. Mixing them changes how bumpy the ride is."))
        }
        if !classes.contains(.bonds) && !classes.contains(.cashEquivalent) && classes.count > 1 {
            out.append(Insight(id: "no-bonds", tone: .info, title: "No bonds or cash equivalents",
                               body: "An all-stock portfolio can grow more over long periods but drops further in bad years. Bonds usually move less."))
        }
        if view.totalValue > .zero && view.buyingPower.cash > .zero && MoneyMath.ratioBps(view.buyingPower.cash, view.totalValue) > 5_000 {
            out.append(Insight(id: "idle-cash", tone: .info, title: "Most of this account is uninvested cash",
                               body: "Cash in an investment account is safe from market swings, but it does not grow with the market either."))
        }
        if view.weightedExpenseRatioBps > 0 {
            let yearly = MoneyMath.applyRatio(view.holdingsValue, view.weightedExpenseRatioBps, 10_000)
            out.append(Insight(id: "fees", tone: .info, title: "Fund costs: about \(MoneyMath.formatFixed(Double(view.weightedExpenseRatioBps) / 100, digits: 2))% a year",
                               body: "At today’s value that is about \(MoneyFormat.string(yearly)) a year, taken out of the funds’ prices rather than billed to you. Low-cost index funds keep this small; over decades, small percentages still add up."))
        }
        return out
    }

    public struct Change: Hashable, Sendable {
        public var change: Cents
        public var changeBps: Int
    }

    public struct Quote: Hashable, Sendable {
        public var instrument: MarketData.Instrument
        public var price: MarketData.PriceObservation?
        public var dayChange: Change?
        public var monthChange: Change?
    }

    public static func quote(_ instrument: MarketData.Instrument, today: SimDate) -> Quote {
        guard let price = MarketData.latestPrice(instrument.id, today) else { return Quote(instrument: instrument) }
        let day = MarketData.priceChange(instrument.id, from: price.asOf.adding(days: -1), to: price.asOf)
        let month = MarketData.priceChange(instrument.id, from: price.asOf.adding(days: -30), to: price.asOf)
        return Quote(instrument: instrument, price: price, dayChange: day.map { Change(change: $0.change, changeBps: $0.changeBps) }, monthChange: month.map { Change(change: $0.change, changeBps: $0.changeBps) })
    }

    // MARK: - Value over time (`src/domain/markets/valueHistory.ts`)

    public struct ValuePoint: Hashable, Sendable {
        public var date: SimDate
        public var value: Cents
        public var contributed: Cents
        /// Time-weighted return since opening, in basis points (for display).
        public var returnBps: Int
    }

    public static let maxValuePoints = 260

    /// JavaScript `Math.round` on a double.
    static func jsRound(_ x: Double) -> Int {
        let down = x.rounded(.down)
        return Int(x - down >= 0.5 ? down + 1 : down)
    }

    public static func valueHistory(_ ledger: LedgerState, today: SimDate, account which: InvestAccount = .brokerage) -> [ValuePoint] {
        guard let account = ledger.accounts[which.cashAccountId] else { return [] }
        func dateOf(_ t: LedgerTransaction) -> SimDate { t.postedOn ?? t.effectiveDate }
        let relevant = ledger.transactions
            .filter { t in t.status == .posted && t.entries.contains { $0.accountId == which.cashAccountId || $0.accountId == which.holdingsAccountId } }
            .sorted { dateOf($0) != dateOf($1) ? dateOf($0) < dateOf($1) : $0.sequence < $1.sequence }
        let tradeTypes: Set<TransactionType> = [.investmentBuy, .investmentSell, .dividend]

        var cash = 0, contributed = 0
        var shareOrder: [String] = []
        var shares: [String: Int] = [:]
        var points: [ValuePoint] = []
        var next = 0
        var growth = 1.0
        var lastValue = 0, lastContributed = 0
        let firstPosted = relevant.first.map(dateOf)
        let start: SimDate = { if let f = firstPosted, f > account.openedOn, f <= today { return f }; return account.openedOn }()
        var date = start
        while date <= today {
            while next < relevant.count && dateOf(relevant[next]) <= date {
                let t = relevant[next]
                next += 1
                let change = t.entries.filter { $0.accountId == which.cashAccountId }.reduce(0) { $0 + ($1.direction == .debit ? $1.amount.rawValue : -$1.amount.rawValue) }
                cash += change
                if !tradeTypes.contains(t.type) { contributed += change }
                if let id = t.details?.instrumentId, let units = t.details?.quantityUnits, t.type == .investmentBuy || t.type == .investmentSell {
                    if shares[id] == nil { shareOrder.append(id) }
                    shares[id, default: 0] += t.type == .investmentBuy ? units : -units
                }
            }
            if MarketData.isTradingDay(date) || date == today || date == start {
                var value = cash
                for id in shareOrder {
                    let units = shares[id] ?? 0
                    guard units > 0, let price = MarketData.latestPrice(id, date) else { continue }
                    value += Holdings.extendedValue(quantityUnits: units, priceCents: price.priceCents).rawValue
                }
                if lastValue > 0 { growth *= Double(value - (contributed - lastContributed)) / Double(lastValue) }
                lastValue = value
                lastContributed = contributed
                points.append(ValuePoint(date: date, value: Cents(value), contributed: Cents(contributed), returnBps: jsRound((growth - 1) * 10_000)))
            }
            date = date.adding(days: 1)
        }
        if points.count <= maxValuePoints { return points }
        let step = (points.count + maxValuePoints - 1) / maxValuePoints
        return points.enumerated().filter { $0.offset % step == 0 || $0.offset == points.count - 1 }.map(\.element)
    }
}
