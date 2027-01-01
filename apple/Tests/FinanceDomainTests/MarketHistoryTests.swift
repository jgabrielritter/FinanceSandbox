import Testing
@testable import FinanceDomain

/// Expected figures were computed independently (a short Python script over the same bundled CSV).
@Suite("Market history: replays and benchmarks")
struct MarketHistoryTests {
    @Test func theBundledSeriesIsCompleteAndMonthly() {
        let months = MarketHistory.months
        #expect(months.count == 1_869)
        #expect(MarketHistory.firstMonth == MonthKey(year: 1871, month: 1))
        #expect(MarketHistory.lastMonth == MonthKey(year: 2026, month: 9))
        for (a, b) in zip(months, months.dropFirst()) { #expect(b.month == a.month.adding(months: 1)) }
    }

    @Test func aLumpSumReplayMatchesAnIndependentCalculation() throws {
        let r = try MarketHistory.replay(.init(start: MonthKey(year: 1990, month: 1), years: 10, initial: 100_000, monthly: .zero)).get()
        #expect(abs(r.finalBalance.rawValue - 522_886) <= 1)
        #expect(abs(r.finalRealBalance.rawValue - 391_776) <= 1)
        #expect(r.rows.count == 10 && r.rows.last?.calendarYear == 1999)
        #expect(r.totalContributed == Cents(100_000))
        #expect(r.kind == .historical)
    }

    @Test func monthlyInvestingThroughTwoCrashes() throws {
        let r = try MarketHistory.replay(.init(start: MonthKey(year: 2000, month: 1), years: 20, initial: .zero, monthly: 20_000)).get()
        #expect(abs(r.finalBalance.rawValue - 13_727_866) <= 1)
        #expect(r.totalContributed == Cents(4_800_000))
        #expect(r.worstDrawdownBps > 3_000, "2008 shows as a deep fall")
        #expect(r.worstYear?.calendarYear == 2008)
    }

    @Test func twentyYearPeriodsSince1926() throws {
        let b = try MarketHistory.benchmark(years: 20).get()
        #expect(b.periods == 970)
        #expect(b.worstRealBps == 35 && b.worstStart == MonthKey(year: 1962, month: 4))
        #expect(b.medianRealBps == 700 && b.bestRealBps == 1_361)
        #expect(b.positiveRealShareBps == 10_000)
    }

    @Test func startsOutsideTheHistoryAreRefused() {
        #expect(MarketHistory.replay(.init(start: MonthKey(year: 1871, month: 1), years: 1, initial: 100, monthly: 0)).failureValue?.field == "start")
        #expect(MarketHistory.replay(.init(start: MonthKey(year: 2020, month: 1), years: 10, initial: 100, monthly: 0)).failureValue?.field == "start")
        #expect(MarketHistory.latestStart(years: 10) == MonthKey(year: 2016, month: 10))
        #expect(MarketHistory.benchmark(years: 0).failureValue?.field == "years")
    }
}
