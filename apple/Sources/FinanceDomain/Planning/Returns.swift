import Foundation

/// Investment return measures. Each is named for what it is, so one metric is never labelled as another:
/// - **Simple gain/loss**: ending value − beginning value − contributions + withdrawals.
/// - **Simple return**: gain ÷ (beginning value + contributions).
/// - **CAGR**: the constant yearly rate that turns the beginning value into the ending value. Only
///   meaningful with no contributions or withdrawals, so it is nil when there were any.
/// - **Modified Dietz**: an approximation of the money-weighted return that weights each flow by the
///   share of the period it was invested. It is not a time-weighted return.
public enum Returns {
    public struct CashFlow: Hashable, Sendable, Codable {
        /// Fraction of the period elapsed when the flow happened, 0…1 (0.5 = halfway).
        public var at: Double
        /// Positive for a contribution, negative for a withdrawal.
        public var amount: Cents
        public init(at: Double, amount: Cents) {
            self.at = at
            self.amount = amount
        }
    }

    public struct Input: Hashable, Sendable, Codable {
        public var beginningValue: Cents
        public var endingValue: Cents
        public var flows: [CashFlow]
        /// Length of the period in years (may be fractional, e.g. 0.5).
        public var years: Double
        public init(beginningValue: Cents, endingValue: Cents, flows: [CashFlow] = [], years: Double) {
            self.beginningValue = beginningValue
            self.endingValue = endingValue
            self.flows = flows
            self.years = years
        }
    }

    public struct Result: Hashable, Sendable {
        public var contributions: Cents
        public var withdrawals: Cents
        public var gain: Cents
        /// nil when nothing was invested.
        public var simpleReturnBps: BasisPoints?
        /// nil when there were flows, no beginning value, or the period is under a year's fraction of zero.
        public var cagrBps: BasisPoints?
        /// nil when the average invested capital is zero or negative.
        public var modifiedDietzBps: BasisPoints?
        /// Modified Dietz expressed per year (compounded), nil when unavailable or the period is under a year.
        public var annualizedModifiedDietzBps: BasisPoints?
    }

    public static func calculate(_ input: Input) -> DomainResult<Result> {
        if let error = PlanningMath.first(
            PlanningMath.checkAmount(input.beginningValue, "beginningValue", "The beginning value"),
            PlanningMath.checkAmount(input.endingValue, "endingValue", "The ending value")
        ) { return .failure(error) }
        if !(input.years > 0 && input.years <= Double(PlanningMath.maxYears)) { return fail(.validation, "Enter a period between 0 and 100 years", field: "years") }
        if input.flows.contains(where: { !(0...1).contains($0.at) }) { return fail(.validation, "Each flow must fall within the period", field: "flows") }
        let contributions = input.flows.filter { $0.amount > .zero }.reduce(Cents.zero) { $0 + $1.amount }
        let withdrawals = -input.flows.filter { $0.amount < .zero }.reduce(Cents.zero) { $0 + $1.amount }
        let gain = input.endingValue - input.beginningValue - contributions + withdrawals
        let invested = input.beginningValue + contributions
        let simple = invested > .zero ? PlanningMath.bps(gain, of: invested) : nil
        var cagr: BasisPoints?
        if input.flows.isEmpty, input.beginningValue > .zero, input.endingValue >= .zero {
            let ratio = Double(input.endingValue.rawValue) / Double(input.beginningValue.rawValue)
            cagr = Int(((pow(ratio, 1 / input.years) - 1) * 10_000).rounded())
        }
        let weighted = Double(input.beginningValue.rawValue) + input.flows.reduce(0) { $0 + Double($1.amount.rawValue) * (1 - $1.at) }
        var dietz: BasisPoints?
        var annualDietz: BasisPoints?
        if weighted > 0 {
            let r = Double(gain.rawValue) / weighted
            dietz = Int((r * 10_000).rounded())
            if input.years >= 1, r > -1 { annualDietz = Int(((pow(1 + r, 1 / input.years) - 1) * 10_000).rounded()) }
        }
        return .success(Result(contributions: contributions, withdrawals: withdrawals, gain: gain, simpleReturnBps: simple,
                               cagrBps: cagr, modifiedDietzBps: dietz, annualizedModifiedDietzBps: annualDietz))
    }
}

/// Dividend income projection, with or without reinvestment.
public enum Dividends {
    public struct Input: Hashable, Sendable, Codable {
        /// Shares held, in units of 1/10,000 of a share (the ledger's `Holdings.shareScale`).
        public var shareUnits: Int
        /// Price per share today, in cents.
        public var sharePrice: Cents
        /// Dividend per share per year, in cents.
        public var annualDividendPerShare: Cents
        public var paymentFrequency: Frequency
        /// Yearly growth of the dividend per share (an assumption).
        public var dividendGrowthBps: BasisPoints
        /// Yearly change of the share price (an assumption).
        public var priceGrowthBps: BasisPoints
        public var reinvest: Bool
        public var years: Int

        public init(shareUnits: Int, sharePrice: Cents, annualDividendPerShare: Cents, paymentFrequency: Frequency = .quarterly,
                    dividendGrowthBps: BasisPoints = 0, priceGrowthBps: BasisPoints = 0, reinvest: Bool, years: Int) {
            self.shareUnits = shareUnits
            self.sharePrice = sharePrice
            self.annualDividendPerShare = annualDividendPerShare
            self.paymentFrequency = paymentFrequency
            self.dividendGrowthBps = dividendGrowthBps
            self.priceGrowthBps = priceGrowthBps
            self.reinvest = reinvest
            self.years = years
        }
    }

    public struct YearRow: Hashable, Sendable {
        public var year: Int
        public var dividends: Cents
        public var cumulativeDividends: Cents
        public var shareUnits: Int
        public var sharePrice: Cents
        public var value: Cents
    }

    public struct Result: Hashable, Sendable {
        public var totalDividends: Cents
        public var endingShareUnits: Int
        public var endingValue: Cents
        /// Yearly dividend income in the first year, before growth.
        public var firstYearIncome: Cents
        /// Dividend yield on today's price.
        public var yieldBps: BasisPoints
        public var rows: [YearRow]
    }

    /// Shares are tracked to 1/10,000 (as the ledger does); reinvested dividends buy fractional shares
    /// at that payment's price, rounded down to 1/10,000 of a share. Prices and dividends change once a year.
    public static func project(_ input: Input) -> DomainResult<Result> {
        if input.shareUnits <= 0 || input.shareUnits > 1_000_000_000_000 { return fail(.validation, "Enter a number of shares above zero", field: "shares") }
        if input.sharePrice <= .zero { return fail(.invalidAmount, "Enter a share price above $0", field: "sharePrice") }
        if let error = PlanningMath.first(
            PlanningMath.checkAmount(input.sharePrice, "sharePrice", "The share price"),
            PlanningMath.checkAmount(input.annualDividendPerShare, "annualDividendPerShare", "The dividend"),
            PlanningMath.checkRate(input.dividendGrowthBps, "dividendGrowthBps", "Dividend growth", allowNegative: true),
            PlanningMath.checkRate(input.priceGrowthBps, "priceGrowthBps", "Price growth", allowNegative: true),
            PlanningMath.checkYears(input.years)
        ) { return .failure(error) }
        let payments = input.paymentFrequency.perYear
        var units = input.shareUnits
        var price = input.sharePrice
        var dps = input.annualDividendPerShare
        var cumulative = Cents.zero
        var rows: [YearRow] = []
        let firstYear = Holdings.extendedValue(quantityUnits: units, priceCents: dps)
        func fits(_ units: Int, _ price: Cents) -> Bool {
            Int128(units) * Int128(price.rawValue) / Int128(Holdings.shareScale) <= Int128(PlanningMath.maxResult.rawValue)
        }
        if !fits(units, price) || !fits(units, dps) { return .failure(PlanningMath.tooLarge) }
        for year in 1...input.years {
            var paid = Cents.zero
            let perPayment = MoneyMath.applyRatio(dps, 1, payments)
            for _ in 0..<payments {
                let payment = Holdings.extendedValue(quantityUnits: units, priceCents: perPayment)
                paid += payment
                if input.reinvest && price > .zero {
                    units += Int(Int128(payment.rawValue) * Int128(Holdings.shareScale) / Int128(price.rawValue))
                }
            }
            cumulative += paid
            if !fits(units, price) { return .failure(PlanningMath.tooLarge) }
            price = max(Cents(1), PlanningMath.grow(price, rate: PlanningMath.periodicRate(input.priceGrowthBps, periodsPerYear: 1)))
            dps = max(.zero, PlanningMath.grow(dps, rate: PlanningMath.periodicRate(input.dividendGrowthBps, periodsPerYear: 1)))
            if !fits(units, price) || !fits(units, dps) || PlanningMath.checkResult(cumulative) != nil { return .failure(PlanningMath.tooLarge) }
            rows.append(YearRow(year: year, dividends: paid, cumulativeDividends: cumulative, shareUnits: units, sharePrice: price,
                                value: Holdings.extendedValue(quantityUnits: units, priceCents: price)))
        }
        return .success(Result(totalDividends: cumulative, endingShareUnits: units, endingValue: rows.last!.value, firstYearIncome: firstYear,
                               yieldBps: PlanningMath.bps(input.annualDividendPerShare, of: input.sharePrice), rows: rows))
    }
}
