/// Dividends and money market interest (`src/domain/markets/distributions.ts`).
///
/// Monthly or quarterly, on the first trading day on or after the 15th of a payment month, to
/// whoever holds shares as that day starts: the period's share of the annual yield applied to
/// the holding's value at the previous close. Never reinvested automatically.
public enum Distributions {
    public static let payoutDay = 15

    public static func isPayoutMonth(_ distribution: MarketData.Distribution, _ month: MonthKey) -> Bool {
        distribution.frequency == .monthly || [3, 6, 9, 12].contains(month.month)
    }

    /// The first trading day on or after the 15th.
    public static func payoutDate(_ month: MonthKey) -> SimDate {
        var date = month.startDate.adding(days: payoutDay - 1)
        while !MarketData.isTradingDay(date) { date = date.adding(days: 1) }
        return date
    }

    public static func nextPayoutDate(_ instrument: MarketData.Instrument, after: SimDate) -> SimDate? {
        guard let distribution = instrument.distribution else { return nil }
        for i in 0...12 {
            let month = after.monthKey.adding(months: i)
            guard isPayoutMonth(distribution, month) else { continue }
            let date = payoutDate(month)
            if date > after { return date }
        }
        return nil
    }

    /// A year of payouts at the stated yield: an estimate, not a promise.
    public static func estimatedAnnualIncome(_ instrument: MarketData.Instrument, marketValue: Cents) -> Cents {
        guard let distribution = instrument.distribution, marketValue > .zero else { return .zero }
        return MoneyMath.applyRatio(marketValue, distribution.yieldBps, 10_000)
    }

    public struct DuePayout: Hashable, Sendable {
        public var instrumentId: String
        public var quantityUnits: Int
        public var priceCents: Cents
        public var amount: Cents
        public var date: SimDate
    }

    /// Payouts due today on the given holdings.
    public static func duePayouts(_ holdings: [Holdings.Position], today: SimDate) -> [DuePayout] {
        let month = today.monthKey
        guard payoutDate(month) == today else { return [] }
        var due: [DuePayout] = []
        for holding in holdings {
            guard let distribution = MarketData.instrument(holding.instrumentId)?.distribution, holding.quantityUnits > 0, isPayoutMonth(distribution, month),
                  let price = MarketData.latestPrice(holding.instrumentId, today.adding(days: -1)) else { continue }
            let value = Holdings.extendedValue(quantityUnits: holding.quantityUnits, priceCents: price.priceCents)
            let amount = MoneyMath.applyRatio(value, distribution.yieldBps, 10_000 * distribution.periodsPerYear)
            if amount > .zero { due.append(DuePayout(instrumentId: holding.instrumentId, quantityUnits: holding.quantityUnits, priceCents: price.priceCents, amount: amount, date: today)) }
        }
        return due
    }
}
