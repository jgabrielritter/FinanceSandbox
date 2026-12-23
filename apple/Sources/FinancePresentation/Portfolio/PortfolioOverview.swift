import Foundation
import FinanceDomain

/// Figures across every investment account the learner has (the brokerage account and the
/// workplace retirement plan), added up from `Portfolio.View`. No new financial rules: only sums
/// and ratios of what the engine reports.
public struct PortfolioOverview: Hashable, Sendable {
    public struct Mover: Hashable, Sendable {
        public var instrument: MarketData.Instrument
        public var account: InvestAccount
        public var dayChange: Cents
        public var dayChangeBps: Int
        public var marketValue: Cents
    }

    public var accounts: [InvestAccount]
    /// Cash plus investments.
    public var totalValue: Cents
    public var holdingsValue: Cents
    /// Cash in the investment accounts, including cash held for open orders.
    public var cash: Cents
    public var availableToInvest: Cents
    /// What was paid for the shares still held.
    public var invested: Cents
    public var unrealizedGain: Cents
    public var realizedGain: Cents
    public var dividendsReceived: Cents
    /// Change since each holding's previous close; nil when no holding has a previous close.
    public var dayChange: Cents?
    public var dayChangeBps: Int?
    /// Unrealized gain over cost basis.
    public var totalReturnBps: Int?
    public var topMover: Mover?
    public var biggestDecliner: Mover?
    public var holdingCount: Int

    public var hasInvestments: Bool { holdingsValue > .zero }
    public var todaysDirection: PerformanceDirection? { dayChange.map(PerformanceDirection.init(cents:)) }

    public init(_ views: [Portfolio.View]) {
        let open = views.filter(\.opened)
        accounts = open.map(\.account)
        totalValue = open.reduce(.zero) { $0 + $1.totalValue }
        holdingsValue = open.reduce(.zero) { $0 + $1.holdingsValue }
        cash = open.reduce(.zero) { $0 + $1.buyingPower.cash }
        availableToInvest = open.reduce(.zero) { $0 + $1.buyingPower.available }
        invested = open.reduce(.zero) { $0 + $1.costBasis }
        unrealizedGain = open.reduce(.zero) { $0 + $1.unrealizedGain }
        realizedGain = open.reduce(.zero) { $0 + $1.realizedGain }
        dividendsReceived = open.reduce(.zero) { $0 + $1.dividendsReceived }
        let holdings = open.flatMap { view in view.holdings.map { (view.account, $0) } }
        holdingCount = holdings.count
        let withChange = holdings.filter { $0.1.dayChange != nil }
        if withChange.isEmpty {
            dayChange = nil
            dayChangeBps = nil
        } else {
            let change = withChange.reduce(Cents.zero) { $0 + ($1.1.dayChange ?? .zero) }
            let previous = withChange.reduce(Cents.zero) { $0 + $1.1.marketValue } - change
            dayChange = change
            dayChangeBps = previous > .zero ? MoneyMath.ratioBps(change, previous) : nil
        }
        totalReturnBps = invested > .zero ? MoneyMath.ratioBps(unrealizedGain, invested) : nil
        let movers = withChange.compactMap { account, h -> Mover? in
            guard let change = h.dayChange else { return nil }
            let previous = h.marketValue - change
            guard previous > .zero else { return nil }
            return Mover(instrument: h.instrument, account: account, dayChange: change, dayChangeBps: MoneyMath.ratioBps(change, previous), marketValue: h.marketValue)
        }
        topMover = movers.filter { $0.dayChangeBps > 0 }.max { ($0.dayChangeBps, $1.instrument.symbol) < ($1.dayChangeBps, $0.instrument.symbol) }
        biggestDecliner = movers.filter { $0.dayChangeBps < 0 }.min { ($0.dayChangeBps, $0.instrument.symbol) < ($1.dayChangeBps, $1.instrument.symbol) }
    }

    /// Share of the investment accounts held as cash, in basis points.
    public var cashShareBps: Int? { totalValue > .zero ? MoneyMath.ratioBps(cash, totalValue) : nil }

    /// Value histories of several accounts added up day by day. An account adds nothing before its
    /// first point (it did not exist yet) and its last known value on days it has no point.
    public static func combinedHistory(_ histories: [[Portfolio.ValuePoint]]) -> [ChartPoint] {
        let nonEmpty = histories.filter { !$0.isEmpty }
        if nonEmpty.count == 1 { return nonEmpty[0].map { ChartPoint(date: $0.date, cents: $0.value) } }
        let dates = Set(nonEmpty.flatMap { $0.map(\.date) }).sorted()
        var cursors = Array(repeating: 0, count: nonEmpty.count)
        var last = Array(repeating: 0, count: nonEmpty.count)
        return dates.map { date in
            for (i, series) in nonEmpty.enumerated() {
                while cursors[i] < series.count && series[cursors[i]].date <= date {
                    last[i] = series[cursors[i]].value.rawValue
                    cursors[i] += 1
                }
            }
            return ChartPoint(date: date, cents: Cents(last.reduce(0, +)))
        }
    }
}

/// Holdings list ordering.
public enum HoldingSortOrder: String, CaseIterable, Identifiable, Sendable {
    case marketValue, dayChange, totalReturn, alphabetical

    public var id: String { rawValue }

    public var title: String {
        switch self {
        case .marketValue: return "Market value"
        case .dayChange: return "Today's change"
        case .totalReturn: return "Total return"
        case .alphabetical: return "Name (A–Z)"
        }
    }

    public static func dayChangeBps(_ h: Portfolio.Holding) -> Int? {
        guard let change = h.dayChange else { return nil }
        let previous = h.marketValue - change
        return previous > .zero ? MoneyMath.ratioBps(change, previous) : nil
    }

    public static func totalReturnBps(_ h: Portfolio.Holding) -> Int? {
        h.costBasis > .zero ? MoneyMath.ratioBps(h.unrealizedGain, h.costBasis) : nil
    }

    /// Sorted copy. Ties and missing figures fall back to the symbol, so the order is stable.
    public func sorted(_ holdings: [Portfolio.Holding]) -> [Portfolio.Holding] {
        func key(_ h: Portfolio.Holding) -> Int? {
            switch self {
            case .marketValue: return h.marketValue.rawValue
            case .dayChange: return Self.dayChangeBps(h)
            case .totalReturn: return Self.totalReturnBps(h)
            case .alphabetical: return nil
            }
        }
        return holdings.sorted { a, b in
            if self != .alphabetical {
                switch (key(a), key(b)) {
                case let (x?, y?) where x != y: return x > y
                case (.some, nil): return true
                case (nil, .some): return false
                default: break
                }
            }
            return a.instrument.symbol.localizedStandardCompare(b.instrument.symbol) == .orderedAscending
        }
    }
}
