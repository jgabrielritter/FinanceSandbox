import Foundation

/// A simulation calendar date (YYYY-MM-DD) with no time zone.
///
/// Mirrors `SimDate` in `src/domain/core/dates.ts`. Arithmetic uses a pure
/// days-from-civil conversion on the proleptic Gregorian calendar, so the
/// device's time zone, daylight saving and calendar settings can never move a
/// date. Encodes as the same ISO string the TypeScript engine saves.
public struct SimDate: Hashable, Comparable, Sendable, Codable, CustomStringConvertible, ExpressibleByStringLiteral {
    public let year: Int
    public let month: Int
    public let day: Int

    public init?(year: Int, month: Int, day: Int) {
        guard (0...9999).contains(year), (1...12).contains(month), day >= 1, day <= SimDate.daysIn(year: year, month: month) else { return nil }
        self.year = year
        self.month = month
        self.day = day
    }

    /// Parses exactly "YYYY-MM-DD"; anything else (including impossible dates) is nil.
    public init?(_ text: String) {
        let utf8 = Array(text.utf8)
        guard utf8.count == 10, utf8[4] == UInt8(ascii: "-"), utf8[7] == UInt8(ascii: "-") else { return nil }
        func number(_ range: Range<Int>) -> Int? {
            var value = 0
            for i in range {
                let c = utf8[i]
                guard c >= 48 && c <= 57 else { return nil }
                value = value * 10 + Int(c - 48)
            }
            return value
        }
        guard let y = number(0..<4), let m = number(5..<7), let d = number(8..<10) else { return nil }
        self.init(year: y, month: m, day: d)
    }

    public init(stringLiteral value: String) {
        guard let date = SimDate(value) else { preconditionFailure("Invalid simulation date literal: \(value)") }
        self = date
    }

    public init(from decoder: Decoder) throws {
        let container = try decoder.singleValueContainer()
        let text = try container.decode(String.self)
        guard let date = SimDate(text) else {
            throw DecodingError.dataCorruptedError(in: container, debugDescription: "Invalid simulation date: \(text)")
        }
        self = date
    }

    public func encode(to encoder: Encoder) throws {
        var container = encoder.singleValueContainer()
        try container.encode(description)
    }

    public var description: String {
        func pad(_ value: Int, _ width: Int) -> String {
            let text = String(value)
            return String(repeating: "0", count: max(0, width - text.count)) + text
        }
        return "\(pad(year, 4))-\(pad(month, 2))-\(pad(day, 2))"
    }

    public static func < (lhs: SimDate, rhs: SimDate) -> Bool { lhs.dayNumber < rhs.dayNumber }

    // MARK: - Arithmetic

    /// Days since 1970-01-01 (Howard Hinnant's days_from_civil).
    public var dayNumber: Int {
        let y = month <= 2 ? year - 1 : year
        let era = (y >= 0 ? y : y - 399) / 400
        let yoe = y - era * 400
        let mp = (month + 9) % 12
        let doy = (153 * mp + 2) / 5 + day - 1
        let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy
        return era * 146_097 + doe - 719_468
    }

    public init(dayNumber z0: Int) {
        let z = z0 + 719_468
        let era = (z >= 0 ? z : z - 146_096) / 146_097
        let doe = z - era * 146_097
        let yoe = (doe - doe / 1460 + doe / 36524 - doe / 146_096) / 365
        let doy = doe - (365 * yoe + yoe / 4 - yoe / 100)
        let mp = (5 * doy + 2) / 153
        let d = doy - (153 * mp + 2) / 5 + 1
        let m = mp < 10 ? mp + 3 : mp - 9
        let y = yoe + era * 400 + (m <= 2 ? 1 : 0)
        self.year = y
        self.month = m
        self.day = d
    }

    public func adding(days: Int) -> SimDate { SimDate(dayNumber: dayNumber + days) }

    public static func daysBetween(_ from: SimDate, _ to: SimDate) -> Int { to.dayNumber - from.dayNumber }

    public var monthKey: MonthKey { MonthKey(year: year, month: month) }

    public func isIn(_ month: MonthKey) -> Bool { year == month.year && self.month == month.month }

    static func isLeap(_ year: Int) -> Bool { (year % 4 == 0 && year % 100 != 0) || year % 400 == 0 }

    static func daysIn(year: Int, month: Int) -> Int {
        switch month {
        case 2: return isLeap(year) ? 29 : 28
        case 4, 6, 9, 11: return 30
        default: return 31
        }
    }

    // MARK: - Display

    private static let months = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"]

    /// "Jan 5, 2027" (long) or "Jan 5" (short), matching the TypeScript en-US formatting.
    public func formatted(_ style: DateStyle = .long) -> String {
        let short = String(SimDate.months[month - 1].prefix(3))
        return style == .long ? "\(short) \(day), \(year)" : "\(short) \(day)"
    }

    public enum DateStyle: Sendable { case long, short }
}

/// A calendar month, YYYY-MM.
public struct MonthKey: Hashable, Comparable, Sendable, Codable, CustomStringConvertible, ExpressibleByStringLiteral {
    public let year: Int
    public let month: Int

    public init(year: Int, month: Int) {
        // Normalise overflowing months so addMonths can pass any offset.
        let index = year * 12 + (month - 1)
        self.year = index >= 0 ? index / 12 : (index - 11) / 12
        self.month = index - self.year * 12 + 1
    }

    public init?(_ text: String) {
        guard text.count == 7, let date = SimDate(text + "-01") else { return nil }
        self.init(year: date.year, month: date.month)
    }

    public init(stringLiteral value: String) {
        guard let key = MonthKey(value) else { preconditionFailure("Invalid month literal: \(value)") }
        self = key
    }

    public init(from decoder: Decoder) throws {
        let container = try decoder.singleValueContainer()
        let text = try container.decode(String.self)
        guard let key = MonthKey(text) else { throw DecodingError.dataCorruptedError(in: container, debugDescription: "Invalid month: \(text)") }
        self = key
    }

    public func encode(to encoder: Encoder) throws {
        var container = encoder.singleValueContainer()
        try container.encode(description)
    }

    public var description: String { String(startDate.description.prefix(7)) }

    public static func < (lhs: MonthKey, rhs: MonthKey) -> Bool { (lhs.year, lhs.month) < (rhs.year, rhs.month) }

    public var startDate: SimDate { SimDate(year: year, month: month, day: 1)! }
    public var endDate: SimDate { SimDate(year: year, month: month, day: daysInMonth)! }
    public var daysInMonth: Int { SimDate.daysIn(year: year, month: month) }
    public func adding(months count: Int) -> MonthKey { MonthKey(year: year, month: month + count) }

    private static let names = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"]

    /// "January 2027" (long) or "Jan" (short).
    public func formatted(_ style: SimDate.DateStyle = .long) -> String {
        style == .long ? "\(MonthKey.names[month - 1]) \(year)" : String(MonthKey.names[month - 1].prefix(3))
    }
}
