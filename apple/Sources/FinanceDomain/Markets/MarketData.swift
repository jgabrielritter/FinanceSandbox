import Synchronization

/// Fictional instruments and their synthetic end-of-day prices (`src/domain/scenarios/marketData.ts`).
///
/// The price walk uses only integer arithmetic (mulberry32 and round-half-even ratios), so the
/// Swift series is identical to the TypeScript one, day for day. Nothing may read a price after
/// the simulation's today: callers pass `today` as the upper bound.
public enum MarketData {
    public enum InstrumentType: String, Codable, Sendable { case etf, mutualFund = "mutual_fund", stock }
    public enum AssetClass: String, Codable, Sendable, CaseIterable {
        case usEquity = "us_equity", internationalEquity = "international_equity", bonds, cashEquivalent = "cash_equivalent"

        public var label: String {
            switch self {
            case .usEquity: return "U.S. stocks"
            case .internationalEquity: return "International stocks"
            case .bonds: return "Bonds"
            case .cashEquivalent: return "Cash equivalents"
            }
        }
    }
    public enum Risk: String, Codable, Sendable { case lower, moderate, higher }

    public struct Anchor: Sendable, Hashable {
        public var asOf: SimDate
        public var priceCents: Cents
    }

    public struct PriceModel: Sendable, Hashable {
        public var anchors: [Anchor]
        public var driftBpsPerDay: Int
        public var volatilityBpsPerDay: Int
        public var seed: UInt32
    }

    public struct Distribution: Sendable, Hashable {
        public enum Frequency: String, Sendable { case monthly, quarterly }
        public var yieldBps: BasisPoints
        public var frequency: Frequency
        public var periodsPerYear: Int { frequency == .monthly ? 12 : 4 }
    }

    public struct Instrument: Sendable, Hashable, Identifiable {
        public var id: String
        public var symbol: String
        public var name: String
        public var type: InstrumentType
        public var assetClass: AssetClass
        public var expenseRatioBps: BasisPoints?
        public var risk: Risk
        public var description: String
        public var holdingsSummary: String
        public var priceModel: PriceModel
        public var distribution: Distribution?

        public var typeLabel: String {
            switch type {
            case .etf: return "Exchange-traded fund"
            case .mutualFund: return "Mutual fund"
            case .stock: return "Stock"
            }
        }
    }

    public struct PriceObservation: Sendable, Hashable {
        public var instrumentId: String
        public var asOf: SimDate
        public var priceCents: Cents
    }

    public static let provenanceNote = "Fictional instrument with synthetic prices generated for teaching. Not real market data and not predictive of any real investment."

    /// First day of generated history (one year before the simulation starts).
    public static let historyStart: SimDate = "2025-12-01"
    /// Generated prices after the anchors begin on the first trading day after this date.
    public static let forwardAfter: SimDate = "2026-12-01"

    private static func model(_ anchors: [(SimDate, Int)], drift: Int, volatility: Int, seed: UInt32) -> PriceModel {
        PriceModel(anchors: anchors.map { Anchor(asOf: $0.0, priceCents: Cents($0.1)) }, driftBpsPerDay: drift, volatilityBpsPerDay: volatility, seed: seed)
    }

    public static let instruments: [Instrument] = [
        Instrument(id: "SBXT", symbol: "SBXT", name: "Sandbox Total Market Index Fund", type: .mutualFund, assetClass: .usEquity, expenseRatioBps: 5, risk: .moderate,
                   description: "A fictional broad stock-market index fund used in Finance Sandbox scenarios.",
                   holdingsSummary: "About 3,500 fictional U.S. companies of every size, weighted by company value.",
                   priceModel: model([("2026-11-02", 112_40), ("2026-11-30", 114_85)], drift: 3, volatility: 95, seed: 7),
                   distribution: Distribution(yieldBps: 130, frequency: .quarterly)),
        Instrument(id: "SBXB", symbol: "SBXB", name: "Sandbox Aggregate Bond Fund", type: .mutualFund, assetClass: .bonds, expenseRatioBps: 7, risk: .lower,
                   description: "A fictional diversified bond fund used in Finance Sandbox scenarios.",
                   holdingsSummary: "Fictional government and high-grade company bonds maturing over 1 to 30 years.",
                   priceModel: model([("2026-11-02", 48_10), ("2026-11-30", 47_92)], drift: 1, volatility: 28, seed: 5),
                   distribution: Distribution(yieldBps: 380, frequency: .monthly)),
        Instrument(id: "SBXL", symbol: "SBXL", name: "Sandbox Large-Cap Index ETF", type: .etf, assetClass: .usEquity, expenseRatioBps: 3, risk: .moderate,
                   description: "A fictional exchange-traded fund that follows the 500 largest companies in the simulation.",
                   holdingsSummary: "The 500 largest fictional U.S. companies, weighted by company value.",
                   priceModel: model([("2026-11-30", 243_50)], drift: 3, volatility: 100, seed: 7),
                   distribution: Distribution(yieldBps: 120, frequency: .quarterly)),
        Instrument(id: "SBXI", symbol: "SBXI", name: "Sandbox International Index ETF", type: .etf, assetClass: .internationalEquity, expenseRatioBps: 8, risk: .moderate,
                   description: "A fictional exchange-traded fund holding companies outside the United States.",
                   holdingsSummary: "About 4,000 fictional companies in developed and emerging markets outside the U.S.",
                   priceModel: model([("2026-11-30", 61_20)], drift: 2, volatility: 105, seed: 32),
                   distribution: Distribution(yieldBps: 290, frequency: .quarterly)),
        Instrument(id: "SBXM", symbol: "SBXM", name: "Sandbox Money Market Fund", type: .mutualFund, assetClass: .cashEquivalent, expenseRatioBps: 11, risk: .lower,
                   description: "A fictional money market fund that aims to hold its price at $1.00 a share.",
                   holdingsSummary: "Very short-term fictional government debt. Like real money market funds, it pays the interest it earns to holders as monthly dividends.",
                   priceModel: model([("2026-11-30", 1_00)], drift: 0, volatility: 0, seed: 505),
                   distribution: Distribution(yieldBps: 390, frequency: .monthly)),
        Instrument(id: "LRKS", symbol: "LRKS", name: "Larkspur Robotics", type: .stock, assetClass: .usEquity, expenseRatioBps: nil, risk: .higher,
                   description: "A fictional young company that builds warehouse robots. One company, so its price swings far more than a fund’s.",
                   holdingsSummary: "A single fictional company: fast-growing, not yet profitable.",
                   priceModel: model([("2026-11-30", 38_75)], drift: 4, volatility: 320, seed: 376),
                   distribution: nil),
        Instrument(id: "MDWB", symbol: "MDWB", name: "Meadowbrook Grocers", type: .stock, assetClass: .usEquity, expenseRatioBps: nil, risk: .higher,
                   description: "A fictional regional grocery chain. A steadier single company, but still one company.",
                   holdingsSummary: "A single fictional company: mature and profitable, with slow growth.",
                   priceModel: model([("2026-11-30", 72_10)], drift: 2, volatility: 140, seed: 80),
                   distribution: Distribution(yieldBps: 240, frequency: .quarterly)),
    ]

    public static func instrument(_ id: String) -> Instrument? { instruments.first { $0.id == id } }

    /// Weekdays are trading days. The simulation has no market holidays.
    public static func isTradingDay(_ date: SimDate) -> Bool {
        // 1970-01-01 (day 0) was a Thursday.
        let weekday = ((date.dayNumber + 4) % 7 + 7) % 7 // 0 = Sunday
        return weekday != 0 && weekday != 6
    }

    /// The first trading day strictly after `date`.
    public static func nextTradingDay(_ date: SimDate) -> SimDate {
        var next = date.adding(days: 1)
        while !isTradingDay(next) { next = next.adding(days: 1) }
        return next
    }

    // MARK: - Generator

    /// mulberry32, bit for bit as in TypeScript.
    struct Generator: Sendable {
        var a: UInt32
        init(seed: UInt32) { a = seed }
        mutating func next() -> UInt32 {
            a = a &+ 0x6d2b_79f5
            var t = a
            t = (t ^ (t >> 15)) &* (t | 1)
            t ^= t &+ ((t ^ (t >> 7)) &* (t | 61))
            return t ^ (t >> 14)
        }
    }

    /// JavaScript `Math.round(n / d)` for integers (halves round up), with d > 0.
    static func jsRound(_ n: Int, _ d: Int) -> Int {
        let twice = 2 * n + d
        let q = twice / (2 * d)
        return (twice % (2 * d) != 0 && twice < 0) ? q - 1 : q
    }

    static func dailyMoveBps(_ generator: inout Generator, _ model: PriceModel) -> Int {
        if model.volatilityBpsPerDay == 0 { return model.driftBpsPerDay }
        var sum = 0
        for _ in 0..<4 { sum += Int(generator.next() % 1000) }
        let shock = jsRound(model.volatilityBpsPerDay * (sum - 1998), 577)
        return max(-4000, min(4000, model.driftBpsPerDay + shock))
    }

    static func forwardStep(_ price: Cents, _ move: Int) -> Cents { max(Cents(1), MoneyMath.applyRatio(price, 10_000 + move, 10_000)) }
    static func backwardStep(_ price: Cents, _ move: Int) -> Cents { max(Cents(1), MoneyMath.applyRatio(price, 10_000, 10_000 + move)) }

    struct Series: Sendable {
        var dates: [SimDate]
        var prices: [Cents]
        var generator: Generator
        var last: Cents
        var lastDate: SimDate
    }

    private static let cache = Mutex<[String: Series]>([:])

    /// Trading days strictly after `from`, up to and including `to`.
    static func tradingDays(after from: SimDate, through to: SimDate) -> [SimDate] {
        var days: [SimDate] = []
        var d = from.adding(days: 1)
        while d <= to {
            if isTradingDay(d) { days.append(d) }
            d = d.adding(days: 1)
        }
        return days
    }

    static func buildSeries(_ instrument: Instrument) -> Series {
        let model = instrument.priceModel
        let anchors = model.anchors
        let first = anchors[0]
        var dates: [SimDate] = []
        var prices: [Cents] = []

        var back = Generator(seed: model.seed ^ 0x5bd1_e995)
        let before = Array(tradingDays(after: historyStart.adding(days: -1), through: first.asOf.adding(days: -1)).reversed())
        var price = first.priceCents
        var history: [Cents] = []
        for _ in before {
            price = backwardStep(price, dailyMoveBps(&back, model))
            history.append(price)
        }
        for i in stride(from: before.count - 1, through: 0, by: -1) {
            dates.append(before[i])
            prices.append(history[i])
        }
        dates.append(first.asOf)
        prices.append(first.priceCents)

        var bridge = Generator(seed: model.seed ^ 0x27d4_eb2f)
        if anchors.count > 1 {
            for a in 1..<anchors.count {
                let start = anchors[a - 1], end = anchors[a]
                let days = tradingDays(after: start.asOf, through: end.asOf)
                var walk: [Cents] = []
                var p = start.priceCents
                for _ in days {
                    p = forwardStep(p, dailyMoveBps(&bridge, model))
                    walk.append(p)
                }
                let gap = end.priceCents - (walk.last ?? start.priceCents)
                for i in days.indices {
                    let correction = MoneyMath.applyRatio(gap, i + 1, days.count)
                    dates.append(days[i])
                    prices.append(i == days.count - 1 ? end.priceCents : max(Cents(1), walk[i] + correction))
                }
            }
        }
        let last = anchors[anchors.count - 1]
        let forwardFrom = last.asOf > forwardAfter ? last.asOf : forwardAfter
        return Series(dates: dates, prices: prices, generator: Generator(seed: model.seed), last: last.priceCents, lastDate: forwardFrom)
    }

    /// Runs `body` on the instrument's series extended through `through`.
    static func withSeries<T>(_ instrumentId: String, through: SimDate, _ body: (Series) -> T) -> T? {
        guard let instrument = instrument(instrumentId) else { return nil }
        return cache.withLock { cache -> T in
            var series = cache[instrumentId] ?? buildSeries(instrument)
            while series.lastDate < through {
                let day = nextTradingDay(series.lastDate)
                if day > through { break }
                series.last = forwardStep(series.last, dailyMoveBps(&series.generator, instrument.priceModel))
                series.lastDate = day
                series.dates.append(day)
                series.prices.append(series.last)
            }
            cache[instrumentId] = series
            return body(series)
        }
    }

    static func indexOnOrBefore(_ series: Series, _ date: SimDate) -> Int {
        var lo = 0, hi = series.dates.count - 1, found = -1
        while lo <= hi {
            let mid = (lo + hi) >> 1
            if series.dates[mid] <= date { found = mid; lo = mid + 1 } else { hi = mid - 1 }
        }
        return found
    }

    /// Latest close on or before the date.
    public static func latestPrice(_ instrumentId: String, _ asOf: SimDate) -> PriceObservation? {
        withSeries(instrumentId, through: asOf) { series -> PriceObservation? in
            let index = indexOnOrBefore(series, asOf)
            return index < 0 ? nil : PriceObservation(instrumentId: instrumentId, asOf: series.dates[index], priceCents: series.prices[index])
        } ?? nil
    }

    /// The close on exactly this date, if it is a trading day with a price.
    public static func closeOn(_ instrumentId: String, _ date: SimDate) -> PriceObservation? {
        guard let price = latestPrice(instrumentId, date), price.asOf == date else { return nil }
        return price
    }

    /// Closes from `from` to `to`, inclusive, oldest first.
    public static func priceHistory(_ instrumentId: String, from: SimDate, to: SimDate) -> [PriceObservation] {
        withSeries(instrumentId, through: to) { series in
            series.dates.indices.compactMap { i -> PriceObservation? in
                let date = series.dates[i]
                guard date >= from, date <= to else { return nil }
                return PriceObservation(instrumentId: instrumentId, asOf: date, priceCents: series.prices[i])
            }
        } ?? []
    }

    public struct PriceChange: Sendable, Hashable {
        public var from: PriceObservation
        public var to: PriceObservation
        public var change: Cents
        public var changeBps: Int
    }

    public static func priceChange(_ instrumentId: String, from: SimDate, to: SimDate) -> PriceChange? {
        guard let start = latestPrice(instrumentId, from), let end = latestPrice(instrumentId, to) else { return nil }
        let change = end.priceCents - start.priceCents
        return PriceChange(from: start, to: end, change: change, changeBps: MoneyMath.applyRatio(change, 10_000, start.priceCents.rawValue).rawValue)
    }
}
