import Foundation
import Testing
@testable import FinancePresentation

@Suite("U.S. exchange calendar")
struct ExchangeCalendarTests {
    let cal = ExchangeCalendar.usEquities
    typealias Day = ExchangeCalendar.Day

    /// Published NYSE holidays for 2025, 2026 and 2027.
    @Test func holidaysMatchThePublishedSchedule() {
        let expected: [Int: [String]] = [
            2025: ["2025-01-01", "2025-01-20", "2025-02-17", "2025-04-18", "2025-05-26", "2025-06-19", "2025-07-04", "2025-09-01", "2025-11-27", "2025-12-25"],
            2026: ["2026-01-01", "2026-01-19", "2026-02-16", "2026-04-03", "2026-05-25", "2026-06-19", "2026-07-03", "2026-09-07", "2026-11-26", "2026-12-25"],
            2027: ["2027-01-01", "2027-01-18", "2027-02-15", "2027-03-26", "2027-05-31", "2027-06-18", "2027-07-05", "2027-09-06", "2027-11-25", "2027-12-24"],
        ]
        for (year, days) in expected {
            #expect(ExchangeCalendar.holidays(in: year).keys.map(\.description).sorted() == days, "\(year)")
        }
    }

    @Test func saturdayNewYearIsNotObservedTheFridayBefore() {
        // 1 January 2028 is a Saturday; NYSE stays open on Friday 31 December 2027.
        #expect(ExchangeCalendar.holidays(in: 2028)[Day(2028, 1, 1)] == nil)
        #expect(cal.isTradingDay(Day(2027, 12, 31)))
    }

    @Test func earlyCloses() {
        #expect(cal.isEarlyClose(Day(2025, 7, 3)))      // Thursday
        #expect(cal.isEarlyClose(Day(2025, 11, 28)))    // day after Thanksgiving
        #expect(cal.isEarlyClose(Day(2025, 12, 24)))    // Wednesday
        #expect(cal.isEarlyClose(Day(2026, 11, 27)))
        #expect(cal.isEarlyClose(Day(2026, 12, 24)))    // Thursday
        #expect(!cal.isEarlyClose(Day(2026, 7, 2)))     // July 3 2026 is the observed holiday
        #expect(!cal.isEarlyClose(Day(2026, 12, 23)))
    }

    @Test func goodFridayFollowsEaster() {
        #expect(ExchangeCalendar.easter(2024) == Day(2024, 3, 31))
        #expect(ExchangeCalendar.easter(2025) == Day(2025, 4, 20))
        #expect(ExchangeCalendar.easter(2026) == Day(2026, 4, 5))
        #expect(ExchangeCalendar.easter(2038) == Day(2038, 4, 25))
    }

    @Test func regularSessionInNewYorkTime() {
        // Winter (EST, UTC-5)
        #expect(!cal.isRegularSessionOpen(at: date("2026-12-22T14:29:00Z")))  // 9:29
        #expect(cal.isRegularSessionOpen(at: date("2026-12-22T14:30:00Z")))   // 9:30
        #expect(cal.isRegularSessionOpen(at: date("2026-12-22T20:59:00Z")))   // 15:59
        #expect(!cal.isRegularSessionOpen(at: date("2026-12-22T21:00:00Z")))  // 16:00
        // Summer (EDT, UTC-4)
        #expect(cal.isRegularSessionOpen(at: date("2026-06-16T13:30:00Z")))
        #expect(!cal.isRegularSessionOpen(at: date("2026-06-16T13:29:00Z")))
        // Early close at 1 p.m. on Christmas Eve 2026
        #expect(cal.isRegularSessionOpen(at: date("2026-12-24T17:59:00Z")))
        #expect(!cal.isRegularSessionOpen(at: date("2026-12-24T18:00:00Z")))
        // Holiday and weekend
        #expect(!cal.isRegularSessionOpen(at: date("2026-12-25T16:00:00Z")))
        #expect(!cal.isRegularSessionOpen(at: date("2026-12-26T16:00:00Z")))
    }

    @Test func statusExplainsWhyAndWhenItOpens() {
        guard case .closed(.holiday(let name), let opens) = cal.status(at: date("2026-12-25T16:00:00Z")) else {
            Issue.record("Christmas should be a holiday"); return
        }
        #expect(name == "Christmas Day")
        #expect(opens == date("2026-12-28T14:30:00Z"))
        guard case .closed(.weekend, _) = cal.status(at: date("2026-12-27T16:00:00Z")) else { Issue.record("Sunday"); return }
        guard case .open(let closes, let early) = cal.status(at: date("2026-12-24T15:00:00Z")) else { Issue.record("open"); return }
        #expect(early && closes == date("2026-12-24T18:00:00Z"))
        #expect(cal.status(at: date("2026-12-24T15:00:00Z")).summary() == "Open until 1:00 PM ET (early close)")
        #expect(cal.nextTransition(after: date("2026-12-22T15:00:00Z")) == date("2026-12-22T21:00:00Z"))
    }
}
