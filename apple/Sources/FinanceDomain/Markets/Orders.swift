/// Simulated brokerage orders (`src/domain/markets/orders.ts`, docs/technical/INVESTING.md §3).
///
/// End-of-day simulation: a market order placed on a trading day fills at once at the latest
/// close; on a weekend it waits for the next close. A limit order fills at the first close at or
/// better than its limit and expires after `limitOrderDays`. Fills are always at the close.
public enum InvestAccount: String, Codable, Sendable, CaseIterable {
    case brokerage, retirement

    public var cashAccountId: AccountId { self == .brokerage ? "pf:brokerage" : "pf:retirement" }
    public var holdingsAccountId: AccountId { self == .brokerage ? "pf:brokerage:holdings" : "pf:retirement:holdings" }

    /// The retirement plan offers funds only, as most workplace plans do.
    public func offers(_ instrument: MarketData.Instrument) -> Bool { self == .brokerage || instrument.type != .stock }
}

public struct Order: Codable, Hashable, Sendable, Identifiable {
    public enum Side: String, Codable, Sendable { case buy, sell }
    public enum Kind: String, Codable, Sendable { case market, limit }
    public enum Status: String, Codable, Sendable { case open, filled, cancelled, expired, rejected }

    /// "ord-1", "ord-2", … in the order they were placed.
    public var id: String
    /// Absent for the brokerage account.
    public var account: InvestAccount?
    public var requestKey: String
    public var instrumentId: String
    public var side: Side
    public var type: Kind
    public var quantityUnits: Int
    public var limitPriceCents: Cents?
    public var placedOn: SimDate
    public var expiresOn: SimDate?
    public var status: Status
    public var closedOn: SimDate?
    public var fillPriceCents: Cents?
    public var transactionId: TransactionId?
    public var reason: String?

    public var investAccount: InvestAccount { account ?? .brokerage }
}

public struct TargetLine: Codable, Hashable, Sendable {
    public var instrumentId: String
    public var weightBps: Int
    public init(instrumentId: String, weightBps: Int) {
        self.instrumentId = instrumentId
        self.weightBps = weightBps
    }
}

public struct InvestingState: Codable, Hashable, Sendable {
    public var orders: [Order]
    /// Instrument ids the learner follows, in the order they were added.
    public var watchlist: [String]
    /// Target mix per account ("brokerage" / "retirement"), adding up to 100%.
    public var targets: [String: [TargetLine]]?

    public static let defaultWatchlist = ["SBXT", "SBXB"]
    public static var empty: InvestingState { InvestingState(orders: [], watchlist: defaultWatchlist, targets: nil) }

    public init(orders: [Order], watchlist: [String], targets: [String: [TargetLine]]? = nil) {
        self.orders = orders
        self.watchlist = watchlist
        self.targets = targets
    }

    public func target(for account: InvestAccount) -> [TargetLine]? { targets?[account.rawValue] }
}

public struct OrderRequest: Hashable, Sendable {
    public var account: InvestAccount?
    public var instrumentId: String
    public var side: Order.Side
    public var type: Order.Kind
    public var quantityUnits: Int
    public var limitPriceCents: Cents?

    public init(account: InvestAccount? = nil, instrumentId: String, side: Order.Side, type: Order.Kind, quantityUnits: Int, limitPriceCents: Cents? = nil) {
        self.account = account
        self.instrumentId = instrumentId
        self.side = side
        self.type = type
        self.quantityUnits = quantityUnits
        self.limitPriceCents = limitPriceCents
    }

    public var investAccount: InvestAccount { account ?? .brokerage }
}

public enum Orders {
    public static let limitOrderDays = 60
    public static let maxOrderUnits = 1_000_000 * Holdings.shareScale
    public static let maxLimitPrice: Cents = 100_000_000

    public static func hasAccount(_ ledger: LedgerState, _ account: InvestAccount) -> Bool {
        ledger.accounts[account.cashAccountId]?.status == .open && ledger.accounts[account.holdingsAccountId]?.status == .open
    }

    /// Cash an open buy order holds back: its quantity at the limit, or at the latest close for a market order.
    public static func reservedCash(_ order: Order, today: SimDate) -> Cents {
        guard order.status == .open, order.side == .buy else { return .zero }
        let price = order.type == .limit ? order.limitPriceCents : MarketData.latestPrice(order.instrumentId, today)?.priceCents
        guard let price, price != .zero else { return .zero }
        return Holdings.extendedValue(quantityUnits: order.quantityUnits, priceCents: price)
    }

    public struct BuyingPower: Hashable, Sendable {
        public var cash: Cents
        public var reserved: Cents
        public var available: Cents
    }

    public static func buyingPower(_ ledger: LedgerState, _ orders: [Order], today: SimDate, account: InvestAccount = .brokerage) -> BuyingPower {
        let cash = Ledger.balances(ledger)[account.cashAccountId]?.available ?? .zero
        let reserved = orders.reduce(Cents.zero) { $0 + ($1.investAccount == account ? reservedCash($1, today: today) : .zero) }
        return BuyingPower(cash: cash, reserved: reserved, available: max(.zero, cash - reserved))
    }

    public struct SharesAvailable: Hashable, Sendable {
        public var held: Int
        public var reserved: Int
        public var available: Int
    }

    public static func sharesAvailable(_ ledger: LedgerState, _ orders: [Order], instrumentId: String, account: InvestAccount = .brokerage) -> SharesAvailable {
        let held = Holdings.positions(ledger).first { $0.securitiesAccountId == account.holdingsAccountId && $0.instrumentId == instrumentId }?.quantityUnits ?? 0
        let reserved = orders.filter { $0.status == .open && $0.side == .sell && $0.instrumentId == instrumentId && $0.investAccount == account }.reduce(0) { $0 + $1.quantityUnits }
        return SharesAvailable(held: held, reserved: reserved, available: max(0, held - reserved))
    }

    /// Checks an order before it is placed. Returns the quote the checks used.
    public static func check(_ ledger: LedgerState, _ orders: [Order], _ request: OrderRequest, today: SimDate) -> DomainResult<MarketData.PriceObservation> {
        let account = request.investAccount
        if !hasAccount(ledger, account) { return fail(.notFound, account == .brokerage ? "Open a brokerage account first" : "This profile has no retirement plan") }
        guard let instrument = MarketData.instrument(request.instrumentId) else { return fail(.notFound, "Choose an investment from the list", field: "instrumentId") }
        if request.side == .buy && !account.offers(instrument) {
            return fail(.validation, "The retirement plan offers funds only, so \(instrument.symbol) can be bought in the brokerage account", field: "instrumentId")
        }
        if request.quantityUnits <= 0 || request.quantityUnits > Cents.maxSafe { return fail(.validation, "Enter a number of shares greater than zero", field: "quantity") }
        if request.quantityUnits > maxOrderUnits { return fail(.validation, "Enter at most 1,000,000 shares", field: "quantity") }
        if request.type == .limit {
            guard let limit = request.limitPriceCents, limit > .zero else { return fail(.invalidAmount, "Enter a limit price greater than $0", field: "limitPrice") }
            if limit > maxLimitPrice { return fail(.invalidAmount, "Enter a limit price of at most $1,000,000", field: "limitPrice") }
        } else if request.limitPriceCents != nil {
            return fail(.validation, "Only limit orders take a limit price", field: "limitPrice")
        }
        guard let quote = MarketData.latestPrice(instrument.id, today) else { return fail(.notFound, "\(instrument.symbol) has no price yet", field: "instrumentId") }

        let checkPrice = request.type == .limit ? request.limitPriceCents! : quote.priceCents
        if request.side == .buy {
            let cost = Holdings.extendedValue(quantityUnits: request.quantityUnits, priceCents: checkPrice)
            if cost <= .zero { return fail(.invalidAmount, "The order must be worth at least $0.01", field: "quantity") }
            let power = buyingPower(ledger, orders, today: today, account: account)
            if cost > power.available {
                return fail(.insufficientFunds, "This order needs about \(MoneyFormat.string(cost)), and \(MoneyFormat.string(power.available)) is available to invest\(power.reserved > .zero ? " after your open orders" : "")", field: "quantity")
            }
        } else {
            let shares = sharesAvailable(ledger, orders, instrumentId: instrument.id, account: account)
            if request.quantityUnits > shares.available {
                return fail(.insufficientHoldings, shares.held == 0
                    ? "You do not own any \(instrument.symbol)"
                    : "You can sell up to \(Holdings.formatShares(shares.available)) shares of \(instrument.symbol)\(shares.reserved > 0 ? " after your open orders" : "")", field: "quantity")
            }
            if Holdings.extendedValue(quantityUnits: request.quantityUnits, priceCents: checkPrice) <= .zero {
                return fail(.invalidAmount, "The order must be worth at least $0.01", field: "quantity")
            }
        }
        return .success(quote)
    }

    public enum FillDecision: Sendable, Hashable {
        case fill(MarketData.PriceObservation)
        case expire
        case wait
    }

    /// What happens to an open order on `today`. `placing` allows the latest close; later days only their own close.
    public static func decideFill(_ order: Order, today: SimDate, placing: Bool) -> FillDecision {
        guard order.status == .open else { return .wait }
        if let expires = order.expiresOn, today > expires { return .expire }
        guard MarketData.isTradingDay(today) else { return .wait }
        let price = placing ? MarketData.latestPrice(order.instrumentId, today) : MarketData.closeOn(order.instrumentId, today)
        guard let price else { return .wait }
        if order.type == .market { return .fill(price) }
        let limit = order.limitPriceCents!
        let crosses = order.side == .buy ? price.priceCents <= limit : price.priceCents >= limit
        return crosses ? .fill(price) : .wait
    }

    public static func newOrder(id: String, requestKey: String, _ request: OrderRequest, today: SimDate) -> Order {
        Order(id: id, account: request.account == .retirement ? .retirement : nil, requestKey: requestKey, instrumentId: request.instrumentId,
              side: request.side, type: request.type, quantityUnits: request.quantityUnits,
              limitPriceCents: request.type == .limit ? request.limitPriceCents : nil,
              placedOn: today, expiresOn: request.type == .limit ? today.adding(days: limitOrderDays) : nil, status: .open)
    }

    public static func describe(side: Order.Side, type: Order.Kind, quantityUnits: Int, instrumentId: String, limitPriceCents: Cents?, account: InvestAccount?) -> String {
        let symbol = MarketData.instrument(instrumentId)?.symbol ?? instrumentId
        let verb = side == .buy ? "Buy" : "Sell"
        let kind = type == .limit ? "limit \(MoneyFormat.string(limitPriceCents ?? .zero))" : "market"
        return "\(verb) \(Holdings.formatShares(quantityUnits)) \(symbol) (\(kind)\(account == .retirement ? ", retirement plan" : ""))"
    }

    public static func describe(_ order: Order) -> String {
        describe(side: order.side, type: order.type, quantityUnits: order.quantityUnits, instrumentId: order.instrumentId, limitPriceCents: order.limitPriceCents, account: order.account)
    }
}

extension Holdings {
    /// "1,234.5" with at most four decimals, like `toLocaleString('en-US', { maximumFractionDigits: 4 })`.
    public static func formatShares(_ units: Int) -> String {
        let negative = units < 0
        let magnitude = abs(units)
        let whole = magnitude / shareScale
        var fraction = String(magnitude % shareScale)
        fraction = String(repeating: "0", count: 4 - fraction.count) + fraction
        while fraction.hasSuffix("0") { fraction.removeLast() }
        var digits = String(whole)
        var grouped = ""
        while digits.count > 3 {
            grouped = "," + digits.suffix(3) + grouped
            digits.removeLast(3)
        }
        grouped = digits + grouped
        return (negative ? "-" : "") + grouped + (fraction.isEmpty ? "" : "." + fraction)
    }
}
