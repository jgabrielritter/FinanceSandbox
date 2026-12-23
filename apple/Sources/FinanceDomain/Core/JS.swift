import Foundation

/// JavaScript number behaviour the TypeScript engine relies on in learner-facing text and scores.
/// Ported exactly so the Swift engine produces the same strings and numbers.
public enum JS {
    /// `x.toFixed(digits)`. The spec picks the integer n for which n / 10^digits − x is closest to
    /// zero, taking the larger n on a tie, using the exact value of the double. `printf` rounds ties
    /// to even instead (2.5 → "2"), so it cannot be used.
    public static func toFixed(_ x: Double, _ digits: Int) -> String {
        precondition((0...20).contains(digits))
        guard x.isFinite else { return x.isNaN ? "NaN" : (x < 0 ? "-Infinity" : "Infinity") }
        if x < 0 {
            let positive = toFixed(-x, digits)
            return Double(positive) == 0 ? positive : "-" + positive
        }
        if x == 0 { return digits == 0 ? "0" : "0." + String(repeating: "0", count: digits) }
        // x = significand × 2^exponent exactly, with an integer significand. Subnormals sit at the
        // smallest exponent with no implicit leading bit (their `exponent` property is not that).
        let exponent = (x.isNormal ? Int(x.exponent) : -1022) - Int(Double.significandBitCount)
        let significand = Int128(x.significandBitPattern | (x.isNormal ? (1 << UInt64(Double.significandBitCount)) : 0))
        var scale: Int128 = 1
        for _ in 0..<digits { scale *= 10 }
        let n: Int128
        if exponent >= 0 {
            n = (significand << Int128(exponent)) * scale
        } else if -exponent >= 120 {
            n = 0 // far below 10^-20
        } else {
            let numerator = significand * scale
            let denominator = Int128(1) << Int128(-exponent)
            let q = numerator / denominator, r = numerator % denominator
            n = 2 * r >= denominator ? q + 1 : q
        }
        var text = String(n)
        guard digits > 0 else { return text }
        if text.count <= digits { text = String(repeating: "0", count: digits - text.count + 1) + text }
        let split = text.index(text.endIndex, offsetBy: -digits)
        return text[..<split] + "." + text[split...]
    }

    /// `String(x)` for the values the engine prints: integers without ".0", others shortest round-trip.
    public static func number(_ x: Double) -> String {
        if x.rounded() == x, abs(x) < 1e21 { return String(Int(x)) }
        return "\(x)"
    }

    /// `Math.round(x)`: the nearest integer, ties toward +∞.
    public static func round(_ x: Double) -> Int {
        let down = x.rounded(.down)
        return x - down >= 0.5 ? Int(down) + 1 : Int(down)
    }

    /// `Array.prototype.sort` with a comparator: stable, ascending by `key`.
    public static func stableSorted<T>(_ items: [T], by areInIncreasingOrder: (T, T) -> Bool) -> [T] {
        items.enumerated().sorted { a, b in
            if areInIncreasingOrder(a.element, b.element) { return true }
            if areInIncreasingOrder(b.element, a.element) { return false }
            return a.offset < b.offset
        }.map(\.element)
    }
}
