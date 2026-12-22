import Foundation

/// An integer number of minor currency units (cents).
///
/// Mirrors `Cents` in `src/domain/core/money.ts`. Saved documents store it as a
/// bare JSON number, so it encodes as a single integer. Arithmetic traps on
/// overflow (Swift's default), and `isSafe` checks the JavaScript safe-integer
/// range so values the TypeScript engine and server can read are the only ones
/// the Swift engine accepts.
public struct Cents: Hashable, Comparable, Sendable, Codable, CustomStringConvertible, ExpressibleByIntegerLiteral, AdditiveArithmetic {
    public var rawValue: Int

    public init(_ rawValue: Int) { self.rawValue = rawValue }
    public init(integerLiteral value: Int) { self.rawValue = value }

    public static let zero = Cents(0)

    /// Largest magnitude JavaScript can represent exactly (2^53 − 1).
    public static let maxSafe = 9_007_199_254_740_991

    public var isSafe: Bool { rawValue >= -Cents.maxSafe && rawValue <= Cents.maxSafe }

    public init(from decoder: Decoder) throws {
        let container = try decoder.singleValueContainer()
        // Accept 12 and 12.0 (JSON numbers are untyped) but never a fraction of a cent.
        if let int = try? container.decode(Int.self) {
            rawValue = int
        } else {
            let double = try container.decode(Double.self)
            guard double.rounded() == double, abs(double) <= Double(Cents.maxSafe) else {
                throw DecodingError.dataCorruptedError(in: container, debugDescription: "Amount \(double) is not a whole number of cents")
            }
            rawValue = Int(double)
        }
    }

    public func encode(to encoder: Encoder) throws {
        var container = encoder.singleValueContainer()
        try container.encode(rawValue)
    }

    public static func < (lhs: Cents, rhs: Cents) -> Bool { lhs.rawValue < rhs.rawValue }
    public static func + (lhs: Cents, rhs: Cents) -> Cents { Cents(lhs.rawValue + rhs.rawValue) }
    public static func - (lhs: Cents, rhs: Cents) -> Cents { Cents(lhs.rawValue - rhs.rawValue) }
    public static prefix func - (value: Cents) -> Cents { Cents(-value.rawValue) }
    public static func += (lhs: inout Cents, rhs: Cents) { lhs = lhs + rhs }
    public static func -= (lhs: inout Cents, rhs: Cents) { lhs = lhs - rhs }

    public var description: String { MoneyMath.toDecimalString(self) }
}

/// Rates are integer basis points: 550 = 5.50%.
public typealias BasisPoints = Int

public enum CurrencyCode: String, Codable, Sendable, Hashable {
    case usd = "USD"

    public var minorUnits: Int { 2 }
}

/// An amount with its currency, for display and input boundaries.
/// The ledger itself stores `Cents` (every account is USD, as in the TypeScript engine).
public struct Money: Hashable, Sendable {
    public var amount: Cents
    public var currency: CurrencyCode

    public init(_ amount: Cents, currency: CurrencyCode = .usd) {
        self.amount = amount
        self.currency = currency
    }

    public static func + (lhs: Money, rhs: Money) throws -> Money {
        guard lhs.currency == rhs.currency else { throw MoneyError("Cannot add \(lhs.currency.rawValue) to \(rhs.currency.rawValue)") }
        return Money(lhs.amount + rhs.amount, currency: lhs.currency)
    }
}

public struct MoneyError: Error, Equatable, CustomStringConvertible {
    public let description: String
    public init(_ description: String) { self.description = description }
}

/// The money helpers from `money.ts`, with identical rounding.
public enum MoneyMath {
    /// Literal helper for code and tests: dollars(12.34) == 1234. Only for authoring constants.
    public static func dollars(_ amount: Double) -> Cents {
        Cents(Int((amount * 100).rounded(.toNearestOrAwayFromZero)))
    }

    /// "1250.50": an amount as plain decimal text for an input field (`toDecimalString` in TypeScript).
    public static func decimalString(_ amount: Cents) -> String {
        let magnitude = amount.rawValue.magnitude
        let fraction = String(magnitude % 100)
        return "\(amount.rawValue < 0 ? "-" : "")\(magnitude / 100).\(fraction.count == 1 ? "0" + fraction : fraction)"
    }

    /// Parses user-entered text ("1,234.5", "$20", "19.99") into cents without floating point.
    /// Returns nil for anything that is not an amount with at most two decimal places.
    public static func parse(_ input: String) -> Cents? {
        var cleaned = input.trimmingCharacters(in: .whitespacesAndNewlines)
        cleaned.removeAll { $0 == "$" || $0 == "," || $0.isWhitespace }
        if cleaned.isEmpty || cleaned == "-" || cleaned == "." { return nil }
        var negative = false
        if cleaned.hasPrefix("-") {
            negative = true
            cleaned.removeFirst()
        }
        if cleaned.hasPrefix(".") { cleaned = "0" + cleaned }
        let parts = cleaned.split(separator: ".", omittingEmptySubsequences: false)
        guard parts.count == 1 || parts.count == 2 else { return nil }
        let whole = String(parts[0])
        let fraction = parts.count == 2 ? String(parts[1]) : ""
        guard (1...13).contains(whole.count), whole.allSatisfy(\.isASCIIDigit),
              fraction.count <= 2, fraction.allSatisfy(\.isASCIIDigit) else { return nil }
        guard let wholeValue = Int(whole) else { return nil }
        let fractionValue = Int(fraction.padding(toLength: 2, withPad: "0", startingAt: 0)) ?? 0
        let cents = wholeValue * 100 + fractionValue
        guard cents <= Cents.maxSafe else { return nil }
        return Cents(negative ? -cents : cents)
    }

    /// Plain decimal text for an input field ("1234.50").
    public static func toDecimalString(_ amount: Cents) -> String {
        let negative = amount.rawValue < 0
        let magnitude = amount.rawValue.magnitude
        let fraction = magnitude % 100
        return "\(negative ? "-" : "")\(magnitude / 100).\(fraction < 10 ? "0" : "")\(fraction)"
    }

    /// Sums amounts, refusing a result outside the safe-integer range.
    public static func sum<S: Sequence>(_ amounts: S) throws -> Cents where S.Element == Cents {
        var total = 0
        for amount in amounts {
            let (next, overflow) = total.addingReportingOverflow(amount.rawValue)
            guard !overflow else { throw MoneyError("sum overflowed") }
            total = next
        }
        let result = Cents(total)
        guard result.isSafe else { throw MoneyError("sum must be an integer number of cents") }
        return result
    }

    /// Integer division rounding half to even (banker's rounding), exact for any Int128 inputs.
    public static func divideRoundHalfEven(_ numerator: Int128, _ denominator: Int128) -> Int128 {
        precondition(denominator != 0, "Division by zero")
        var n = numerator
        var d = denominator
        if d < 0 { n = -n; d = -d }
        let negative = n < 0
        let absN = negative ? -n : n
        var quotient = absN / d
        let remainder = absN % d
        let twice = remainder * 2
        if twice > d || (twice == d && quotient % 2 == 1) { quotient += 1 }
        return negative ? -quotient : quotient
    }

    /// amount × numerator ÷ denominator, rounded half to even. applyRatio(10000, 3, 4) == 7500.
    public static func applyRatio(_ amount: Cents, _ numerator: Int, _ denominator: Int) -> Cents {
        let result = divideRoundHalfEven(Int128(amount.rawValue) * Int128(numerator), Int128(denominator))
        return Cents(Int(result))
    }

    /// Simple interest for a number of days on an actual/365 basis, rounded half to even.
    public static func simpleInterest(principal: Cents, annualRateBps: BasisPoints, days: Int) -> Cents {
        precondition(annualRateBps >= 0, "Rate must be non-negative basis points")
        precondition(days >= 0, "Days must be a non-negative integer")
        let result = divideRoundHalfEven(Int128(principal.rawValue) * Int128(annualRateBps) * Int128(days), 10_000 * 365)
        return Cents(Int(result))
    }

    /// Splits a total into parts proportional to integer weights (largest remainder),
    /// so the parts always add up to the total exactly.
    public static func allocate(_ total: Cents, weights: [Int]) throws -> [Cents] {
        if weights.isEmpty { return [] }
        guard weights.allSatisfy({ $0 >= 0 }) else { throw MoneyError("Weights must be non-negative integers") }
        let weightSum = weights.reduce(0, +)
        guard weightSum > 0 else { throw MoneyError("Weights must not all be zero") }
        let big = Int128(total.rawValue)
        let bigSum = Int128(weightSum)
        let raw = weights.map { w -> (floor: Int128, remainder: Int128) in
            let product = big * Int128(w)
            return (product / bigSum, product % bigSum)
        }
        var parts = raw.map(\.floor)
        var leftover = big - parts.reduce(0, +)
        let order = raw.enumerated()
            .map { (index: $0.offset, remainder: $0.element.remainder < 0 ? -$0.element.remainder : $0.element.remainder) }
            .sorted { a, b in a.remainder == b.remainder ? a.index < b.index : a.remainder > b.remainder }
        let step: Int128 = leftover >= 0 ? 1 : -1
        var i = 0
        while leftover != 0 {
            parts[order[i].index] += step
            leftover -= step
            i = (i + 1) % order.count
        }
        return parts.map { Cents(Int($0)) }
    }

    /// part ÷ whole in basis points, rounded half to even; 0 when whole is 0.
    public static func ratioBps(_ part: Cents, _ whole: Cents) -> BasisPoints {
        if whole.rawValue == 0 { return 0 }
        return Int(divideRoundHalfEven(Int128(part.rawValue) * 10_000, Int128(whole.rawValue)))
    }

    /// "5.50%" from 550 basis points.
    public static func formatRate(_ bps: BasisPoints, digits: Int = 2) -> String {
        formatFixed(Double(bps) / 100, digits: digits) + "%"
    }

    /// JavaScript `Number.prototype.toFixed`, exactly (ties round away from zero on the exact binary value).
    static func formatFixed(_ value: Double, digits: Int) -> String { JS.toFixed(value, digits) }
}

/// Display-only currency formatting. Never parse the result back into a number.
public enum MoneyFormat {
    public enum SignDisplay: Sendable { case auto, always, exceptZero, never }

    public static func string(_ amount: Cents, sign: SignDisplay = .auto, compact: Bool = false, wholeDollars: Bool = false, locale: Locale = Locale(identifier: "en_US")) -> String {
        let fractionDigits = (wholeDollars || (compact && amount.rawValue % 100 == 0)) ? 0 : 2
        let formatter = NumberFormatter()
        formatter.locale = locale
        formatter.numberStyle = .currency
        formatter.currencyCode = CurrencyCode.usd.rawValue
        formatter.minimumFractionDigits = fractionDigits
        formatter.maximumFractionDigits = fractionDigits
        let value = Decimal(amount.rawValue) / 100
        let magnitude = formatter.string(from: NSDecimalNumber(decimal: value < 0 ? -value : value)) ?? MoneyMath.toDecimalString(amount)
        let isNegative = amount.rawValue < 0
        let isZero = amount.rawValue == 0
        switch sign {
        case .auto: return isNegative ? "-" + magnitude : magnitude
        case .never: return magnitude
        case .always: return (isNegative ? "-" : "+") + magnitude
        case .exceptZero: return isZero ? magnitude : (isNegative ? "-" : "+") + magnitude
        }
    }
}

extension Character {
    var isASCIIDigit: Bool { ("0"..."9").contains(self) }
}
