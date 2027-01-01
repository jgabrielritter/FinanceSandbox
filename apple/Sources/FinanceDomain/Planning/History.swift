import Foundation

/// Real US stock market history for replays and benchmarks: the S&P 500 (and the series joined to it
/// before 1957) with dividends and the consumer price index, monthly from January 1871.
///
/// Source: Robert Shiller's data (shillerdata.com), as tidied by the datasets/s-and-p-500 project,
/// whose maintainer dedicates it under the ODC Public Domain Dedication and License. Prices are
/// monthly averages of daily closes; dividends are yearly totals interpolated to months. Only months
/// whose dividend is published are included, so the series ends a few months before today.
///
/// A month's total return is (price + dividend ÷ 12) ÷ last month's price − 1: dividends are
/// reinvested monthly, with no fees or taxes. That is the usual way to build a total-return series
/// from this data. Results are history, not a forecast, and an index can't be bought without fees.
/// Growth uses Double over the index (a ratio, not money) and rounds to the cent once at the end.
public enum MarketHistory {
    public struct Month: Hashable, Sendable {
        public var month: MonthKey
        public var price: Double
        public var dividend: Double
        public var cpi: Double
    }

    public static let source = "S&P 500 with dividends reinvested, and US consumer prices. Data: Robert Shiller, shillerdata.com (via datasets/s-and-p-500)."

    /// The bundled series, oldest first.
    public static let months: [Month] = {
        guard let url = Bundle.module.url(forResource: "SP500Shiller", withExtension: "csv"),
              let text = try? String(contentsOf: url, encoding: .utf8) else {
            preconditionFailure("SP500Shiller.csv is missing from the FinanceDomain resources")
        }
        return parse(text)
    }()

    static func parse(_ text: String) -> [Month] {
        text.split(separator: "\n").dropFirst().compactMap { line in
            let f = line.split(separator: ",")
            guard f.count == 4, let key = MonthKey(String(f[0])), let p = Double(f[1]), let d = Double(f[2]), let c = Double(f[3]), p > 0, c > 0 else { return nil }
            return Month(month: key, price: p, dividend: d, cpi: c)
        }
    }

    public static var firstMonth: MonthKey { months.first!.month }
    public static var lastMonth: MonthKey { months.last!.month }

    static func index(of key: MonthKey) -> Int? {
        let i = (key.year - firstMonth.year) * 12 + (key.month - firstMonth.month)
        return months.indices.contains(i) && months[i].month == key ? i : nil
    }

    /// Total return of month `i` (needs month `i − 1`).
    static func monthReturn(_ i: Int) -> Double {
        (months[i].price + months[i].dividend / 12) / months[i - 1].price - 1
    }

    // MARK: - Replay

    public struct ReplayInput: Hashable, Sendable {
        /// The month the first money goes in.
        public var start: MonthKey
        public var years: Int
        public var initial: Cents
        public var monthly: Cents
        public init(start: MonthKey, years: Int, initial: Cents, monthly: Cents) {
            self.start = start
            self.years = years
            self.initial = initial
            self.monthly = monthly
        }
    }

    public struct ReplayYear: Hashable, Sendable {
        public var year: Int
        public var calendarYear: Int
        public var balance: Cents
        public var contributed: Cents
        /// The balance in dollars of the replay's first month.
        public var realBalance: Cents
        /// Total return of the index over this year of the replay, in basis points.
        public var returnBps: Int
    }

    public struct ReplayResult: Hashable, Sendable {
        public var rows: [ReplayYear]
        public var finalBalance: Cents
        public var totalContributed: Cents
        public var finalRealBalance: Cents
        /// Largest fall from a previous high of the balance, in basis points (contributions included).
        public var worstDrawdownBps: Int
        /// The index's annualized total return over the replay, in basis points.
        public var annualizedReturnBps: Int
        /// Prices rose this much over the replay, in basis points.
        public var inflationBps: Int
        public var bestYear: ReplayYear?
        public var worstYear: ReplayYear?
        public var kind: FigureKind { .historical }
    }

    /// The latest month a replay of `years` can start in.
    public static func latestStart(years: Int) -> MonthKey { lastMonth.adding(months: -years * 12 + 1) }

    public static func replay(_ input: ReplayInput) -> DomainResult<ReplayResult> {
        if let error = PlanningMath.first(PlanningMath.checkAmount(input.initial, "initial", "The starting amount"),
                                          PlanningMath.checkAmount(input.monthly, "monthly", "The monthly amount")) { return .failure(error) }
        guard input.years >= 1, input.years <= 100 else { return .failure(DomainError(.validation, "Choose 1 to 100 years", field: "years")) }
        let earliest = firstMonth.adding(months: 1)
        guard let startIndex = index(of: input.start), input.start >= earliest else {
            return .failure(DomainError(.validation, "History here starts in \(earliest.year); choose a later start", field: "start"))
        }
        let endIndex = startIndex + input.years * 12 - 1
        guard endIndex < months.count else {
            let latest = latestStart(years: input.years)
            return .failure(DomainError(.validation, "With \(input.years) years, the latest start is \(latest.year)", field: "start"))
        }
        let baseCPI = months[startIndex - 1].cpi
        var balance = PlanningMath.decimal(input.initial).doubleValue
        var contributed = input.initial.rawValue
        var peak = balance, worstDrawdown = 0.0
        var growthIndex = 1.0, yearIndex = 1.0
        var rows: [ReplayYear] = []
        for (offset, i) in (startIndex...endIndex).enumerated() {
            let r = monthReturn(i)
            balance = balance * (1 + r) + Double(input.monthly.rawValue)
            contributed += input.monthly.rawValue
            growthIndex *= 1 + r
            yearIndex *= 1 + r
            peak = max(peak, balance)
            if peak > 0 { worstDrawdown = max(worstDrawdown, (peak - balance) / peak) }
            if (offset + 1) % 12 == 0 {
                let real = balance * baseCPI / months[i].cpi
                rows.append(ReplayYear(year: (offset + 1) / 12, calendarYear: months[i].month.year, balance: Cents(Int(balance.rounded())),
                                       contributed: Cents(contributed), realBalance: Cents(Int(real.rounded())), returnBps: Int(((yearIndex - 1) * 10_000).rounded())))
                yearIndex = 1
            }
        }
        let final = rows.last!
        if let error = PlanningMath.checkResult(final.balance) { return .failure(error) }
        let annualized = pow(growthIndex, 1 / Double(input.years)) - 1
        return .success(ReplayResult(rows: rows, finalBalance: final.balance, totalContributed: final.contributed, finalRealBalance: final.realBalance,
                                     worstDrawdownBps: Int((worstDrawdown * 10_000).rounded()), annualizedReturnBps: Int((annualized * 10_000).rounded()),
                                     inflationBps: Int(((months[endIndex].cpi / baseCPI - 1) * 10_000).rounded()),
                                     bestYear: rows.max { $0.returnBps < $1.returnBps }, worstYear: rows.min { $0.returnBps < $1.returnBps }))
    }

    // MARK: - Benchmarks: every holding period of a given length

    public struct Benchmark: Hashable, Sendable {
        public var years: Int
        /// Number of start months tested (every month with enough history after it).
        public var periods: Int
        /// Annualized real (after inflation) total returns, in basis points.
        public var worstRealBps: Int
        public var medianRealBps: Int
        public var bestRealBps: Int
        /// Share of periods that beat inflation, in basis points.
        public var positiveRealShareBps: Int
        public var worstStart: MonthKey
        public var bestStart: MonthKey
        public var kind: FigureKind { .historical }
    }

    /// Every `years`-long holding period starting from `from` onwards, measured after inflation.
    public static func benchmark(years: Int, from: MonthKey = MonthKey(year: 1926, month: 1)) -> DomainResult<Benchmark> {
        guard years >= 1, years <= 60 else { return .failure(DomainError(.validation, "Choose 1 to 60 years", field: "years")) }
        let first = max(index(of: from) ?? 1, 1)
        let length = years * 12
        guard first + length <= months.count else { return .failure(DomainError(.validation, "Not enough history for \(years)-year periods", field: "years")) }
        // Cumulative log growth makes each window O(1).
        var logGrowth = [0.0]
        logGrowth.reserveCapacity(months.count)
        for i in 1..<months.count { logGrowth.append(logGrowth[i - 1] + log(1 + monthReturn(i))) }
        var results: [(Double, MonthKey)] = []
        for start in first...(months.count - length) {
            let end = start + length - 1
            let nominal = exp(logGrowth[end] - logGrowth[start - 1])
            let real = nominal * months[start - 1].cpi / months[end].cpi
            results.append((pow(real, 1 / Double(years)) - 1, months[start].month))
        }
        let sorted = results.sorted { $0.0 < $1.0 }
        let bps = { (x: Double) in Int((x * 10_000).rounded()) }
        return .success(Benchmark(years: years, periods: sorted.count, worstRealBps: bps(sorted.first!.0), medianRealBps: bps(sorted[sorted.count / 2].0),
                                  bestRealBps: bps(sorted.last!.0),
                                  positiveRealShareBps: sorted.filter { $0.0 > 0 }.count * 10_000 / sorted.count,
                                  worstStart: sorted.first!.1, bestStart: sorted.last!.1))
    }
}

extension Decimal {
    var doubleValue: Double { NSDecimalNumber(decimal: self).doubleValue }
}
