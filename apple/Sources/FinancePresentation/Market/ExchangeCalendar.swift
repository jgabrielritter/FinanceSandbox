import Foundation

/// The regular trading session of the U.S. stock exchanges (NYSE and Nasdaq), worked out from
/// published rules: 9:30 a.m. to 4 p.m. New York time on weekdays, full-day holidays, and 1 p.m.
/// early closes. It needs no network.
///
/// This is the real exchange calendar, used by the Market Adaptive appearance. It is separate from
/// the simulation's own market, which trades on every weekday of the simulated date.
///
/// Known limit: unscheduled closures (for example a national day of mourning or an emergency)
/// are not announced to the app, so it treats those days as normal.
public struct ExchangeCalendar: Sendable {
    public enum ClosedReason: Hashable, Sendable {
        case beforeOpen
        case afterClose
        case weekend
        case holiday(String)
    }

    public enum Status: Hashable, Sendable {
        case open(closesAt: Date, earlyClose: Bool)
        case closed(ClosedReason, opensAt: Date)

        public var isOpen: Bool { if case .open = self { return true } else { return false } }
    }

    public let timeZone: TimeZone
    public let openMinute: Int
    public let closeMinute: Int
    public let earlyCloseMinute: Int

    public static let usEquities = ExchangeCalendar(
        timeZone: TimeZone(identifier: "America/New_York") ?? TimeZone(secondsFromGMT: -5 * 3600)!,
        openMinute: 9 * 60 + 30, closeMinute: 16 * 60, earlyCloseMinute: 13 * 60
    )

    private var calendar: Calendar {
        var c = Calendar(identifier: .gregorian)
        c.timeZone = timeZone
        return c
    }

    // MARK: - Days

    public struct Day: Hashable, Sendable, Comparable, CustomStringConvertible {
        public let year: Int
        public let month: Int
        public let day: Int
        public init(_ year: Int, _ month: Int, _ day: Int) { self.year = year; self.month = month; self.day = day }
        public static func < (a: Day, b: Day) -> Bool { (a.year, a.month, a.day) < (b.year, b.month, b.day) }
        public var description: String { String(format: "%04d-%02d-%02d", year, month, day) }
    }

    /// 1 = Sunday ... 7 = Saturday (Gregorian, Zeller-free: Sakamoto's method).
    static func weekday(_ d: Day) -> Int {
        let t = [0, 3, 2, 5, 0, 3, 5, 1, 4, 6, 2, 4]
        let y = d.month < 3 ? d.year - 1 : d.year
        return (y + y / 4 - y / 100 + y / 400 + t[d.month - 1] + d.day) % 7 + 1
    }

    static func daysIn(_ year: Int, _ month: Int) -> Int {
        switch month {
        case 2: return (year % 4 == 0 && year % 100 != 0) || year % 400 == 0 ? 29 : 28
        case 4, 6, 9, 11: return 30
        default: return 31
        }
    }

    static func adding(_ d: Day, days: Int) -> Day {
        var (y, m, day) = (d.year, d.month, d.day + days)
        while day > daysIn(y, m) { day -= daysIn(y, m); m += 1; if m > 12 { m = 1; y += 1 } }
        while day < 1 { m -= 1; if m < 1 { m = 12; y -= 1 }; day += daysIn(y, m) }
        return Day(y, m, day)
    }

    /// The nth given weekday of a month (n = 1...4), or the last one when n is nil.
    static func nthWeekday(_ weekdayWanted: Int, _ n: Int?, _ month: Int, _ year: Int) -> Day {
        if let n {
            let first = weekday(Day(year, month, 1))
            let offset = (weekdayWanted - first + 7) % 7
            return Day(year, month, 1 + offset + 7 * (n - 1))
        }
        let lastDay = daysIn(year, month)
        let last = weekday(Day(year, month, lastDay))
        return Day(year, month, lastDay - (last - weekdayWanted + 7) % 7)
    }

    /// Western (Gregorian) Easter Sunday: anonymous Gregorian algorithm.
    static func easter(_ year: Int) -> Day {
        let a = year % 19, b = year / 100, c = year % 100
        let d = b / 4, e = b % 4, f = (b + 8) / 25, g = (b - f + 1) / 3
        let h = (19 * a + b - d - g + 15) % 30
        let i = c / 4, k = c % 4
        let l = (32 + 2 * e + 2 * i - h - k) % 7
        let m = (a + 11 * h + 22 * l) / 451
        let month = (h + l - 7 * m + 114) / 31
        let day = (h + l - 7 * m + 114) % 31 + 1
        return Day(year, month, day)
    }

    /// A fixed-date holiday moved off the weekend: Saturday to Friday, Sunday to Monday.
    static func observed(_ d: Day) -> Day {
        switch weekday(d) {
        case 7: return adding(d, days: -1)
        case 1: return adding(d, days: 1)
        default: return d
        }
    }

    /// Full-day closures for a year, by name.
    public static func holidays(in year: Int) -> [Day: String] {
        var days: [Day: String] = [:]
        // New Year's Day: a Saturday New Year is not moved back into the previous year.
        let newYear = Day(year, 1, 1)
        if weekday(newYear) == 1 { days[Day(year, 1, 2)] = "New Year's Day" } else if weekday(newYear) != 7 { days[newYear] = "New Year's Day" }
        if year >= 1998 { days[nthWeekday(2, 3, 1, year)] = "Martin Luther King Jr. Day" }
        days[nthWeekday(2, 3, 2, year)] = "Washington's Birthday"
        days[adding(easter(year), days: -2)] = "Good Friday"
        days[nthWeekday(2, nil, 5, year)] = "Memorial Day"
        if year >= 2022 { days[observed(Day(year, 6, 19))] = "Juneteenth" }
        days[observed(Day(year, 7, 4))] = "Independence Day"
        days[nthWeekday(2, 1, 9, year)] = "Labor Day"
        days[nthWeekday(5, 4, 11, year)] = "Thanksgiving Day"
        days[observed(Day(year, 12, 25))] = "Christmas Day"
        return days
    }

    public func holiday(on d: Day) -> String? { Self.holidays(in: d.year)[d] }

    /// Days the session ends at 1 p.m.: July 3 and December 24 when they fall Monday to Thursday,
    /// and the day after Thanksgiving.
    public func isEarlyClose(_ d: Day) -> Bool {
        let wd = Self.weekday(d)
        if d.month == 7 && d.day == 3 && (2...5).contains(wd) { return true }
        if d.month == 12 && d.day == 24 && (2...5).contains(wd) { return true }
        return d == Self.adding(Self.nthWeekday(5, 4, 11, d.year), days: 1)
    }

    public func isTradingDay(_ d: Day) -> Bool {
        let wd = Self.weekday(d)
        return wd != 1 && wd != 7 && holiday(on: d) == nil
    }

    // MARK: - Instants

    public func day(of date: Date) -> Day {
        let c = calendar.dateComponents([.year, .month, .day], from: date)
        return Day(c.year!, c.month!, c.day!)
    }

    func instant(_ d: Day, minute: Int) -> Date {
        calendar.date(from: DateComponents(timeZone: timeZone, year: d.year, month: d.month, day: d.day, hour: minute / 60, minute: minute % 60))!
    }

    func nextOpen(after d: Day) -> Date {
        var next = Self.adding(d, days: 1)
        while !isTradingDay(next) { next = Self.adding(next, days: 1) }
        return instant(next, minute: openMinute)
    }

    public func status(at date: Date) -> Status {
        let today = day(of: date)
        let c = calendar.dateComponents([.hour, .minute], from: date)
        let minute = c.hour! * 60 + c.minute!
        let wd = Self.weekday(today)
        if wd == 1 || wd == 7 { return .closed(.weekend, opensAt: nextOpen(after: today)) }
        if let name = holiday(on: today) { return .closed(.holiday(name), opensAt: nextOpen(after: today)) }
        let early = isEarlyClose(today)
        let close = early ? earlyCloseMinute : closeMinute
        if minute < openMinute { return .closed(.beforeOpen, opensAt: instant(today, minute: openMinute)) }
        if minute >= close { return .closed(.afterClose, opensAt: nextOpen(after: today)) }
        return .open(closesAt: instant(today, minute: close), earlyClose: early)
    }

    public func isRegularSessionOpen(at date: Date) -> Bool { status(at: date).isOpen }

    /// When the open/closed state next changes, so the appearance can switch on time.
    public func nextTransition(after date: Date) -> Date {
        switch status(at: date) {
        case .open(let closesAt, _): return closesAt
        case .closed(_, let opensAt): return opensAt
        }
    }
}

extension ExchangeCalendar.Status {
    /// "Open until 4:00 PM ET" / "Closed for Good Friday".
    public func summary(in calendar: ExchangeCalendar = .usEquities) -> String {
        let formatter = DateFormatter()
        formatter.locale = Locale(identifier: "en_US")
        formatter.timeZone = calendar.timeZone
        formatter.dateFormat = "h:mm a"
        switch self {
        case .open(let closesAt, let early):
            return "Open until \(formatter.string(from: closesAt)) ET\(early ? " (early close)" : "")"
        case .closed(let reason, let opensAt):
            let day = DateFormatter()
            day.locale = Locale(identifier: "en_US")
            day.timeZone = calendar.timeZone
            day.dateFormat = "EEEE"
            let when = "\(day.string(from: opensAt)) \(formatter.string(from: opensAt)) ET"
            switch reason {
            case .beforeOpen: return "Closed. Opens at \(formatter.string(from: opensAt)) ET"
            case .afterClose: return "Closed. Opens \(when)"
            case .weekend: return "Closed for the weekend. Opens \(when)"
            case .holiday(let name): return "Closed for \(name). Opens \(when)"
            }
        }
    }
}
