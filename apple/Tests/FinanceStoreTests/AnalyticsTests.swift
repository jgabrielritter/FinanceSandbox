import Foundation
import Testing
@testable import FinanceDomain
@testable import FinancePersistence

@Suite("Spending and income analysis")
struct AnalyticsTests {
    let doc: AppDocument

    init() throws {
        let url = try #require(Bundle.module.url(forResource: "InitialState", withExtension: "json", subdirectory: "Fixtures"))
        doc = try AppDocument(json: Data(contentsOf: url))
    }

    @Test func totalsMatchTheMonthlyCashFlow() {
        for period in Analytics.Period.allCases {
            let report = Analytics.report(doc.ledger, asOf: doc.today, period: period)
            let count = period.months(asOf: doc.today)
            let history = FinancialSummary.cashFlowHistory(doc.ledger, .profile, asOf: doc.today, months: 2 * count)
            let current = history.suffix(count), earlier = history.prefix(count)
            #expect(report.months == Array(current))
            #expect(report.totals.income == current.reduce(.zero) { $0 + $1.income })
            #expect(report.totals.expenses == current.reduce(.zero) { $0 + $1.expenses })
            #expect(report.previous.spending == earlier.reduce(.zero) { $0 + $1.spending })
            #expect(report.categories.reduce(Cents.zero) { $0 + $1.amount } == report.totals.expenses)
            #expect(report.categories.reduce(Cents.zero) { $0 + $1.previous } == report.previous.expenses)
            let shares = report.categories.reduce(0) { $0 + $1.shareBps }
            #expect(report.totals.expenses == .zero ? shares == 0 : abs(shares - 10_000) <= report.categories.count, "shares add up to 100% within rounding")
            if report.totals.income > .zero {
                #expect(report.savingsRateBps == MoneyMath.applyRatio(report.totals.net, 10_000, report.totals.income.rawValue).rawValue)
            }
        }
    }

    @Test func yearToDateCountsCalendarMonths() {
        #expect(Analytics.Period.yearToDate.months(asOf: SimDate(year: 2026, month: 3, day: 9)!) == 3)
        #expect(Analytics.Period.year.months(asOf: SimDate(year: 2026, month: 3, day: 9)!) == 12)
        let report = Analytics.report(doc.ledger, asOf: doc.today, period: .month)
        #expect(report.includesPartialMonth == (doc.today.day < doc.today.monthKey.daysInMonth))
    }
}
