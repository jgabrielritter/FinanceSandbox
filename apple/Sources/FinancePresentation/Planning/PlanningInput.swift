import Foundation
import FinanceDomain

/// Parsing and formatting for the planning forms. No floating point: rates are parsed straight into
/// basis points, amounts into cents (`MoneyMath.parse`).
public enum PlanningInput {
    /// "5", "5.5", "5.25%", "-3" → basis points. At most two decimals; nil for anything else.
    public static func bps(_ text: String) -> BasisPoints? {
        var cleaned = text.trimmingCharacters(in: .whitespacesAndNewlines)
        cleaned.removeAll { $0 == "%" || $0.isWhitespace }
        cleaned = cleaned.replacingOccurrences(of: "−", with: "-")
        guard !cleaned.isEmpty, cleaned != "-", cleaned != "." else { return nil }
        var negative = false
        if cleaned.hasPrefix("-") { negative = true; cleaned.removeFirst() }
        if cleaned.hasPrefix(".") { cleaned = "0" + cleaned }
        let parts = cleaned.split(separator: ".", omittingEmptySubsequences: false)
        guard parts.count <= 2, let wholePart = parts.first, (1...5).contains(wholePart.count), wholePart.allSatisfy(\.isNumber),
              let whole = Int(wholePart) else { return nil }
        let fraction = parts.count == 2 ? String(parts[1]) : ""
        guard fraction.count <= 2, fraction.allSatisfy(\.isNumber) else { return nil }
        let value = whole * 100 + (Int(fraction.padding(toLength: 2, withPad: "0", startingAt: 0)) ?? 0)
        return negative ? -value : value
    }

    /// A whole number in a range, or nil.
    public static func integer(_ text: String, in range: ClosedRange<Int>) -> Int? {
        let cleaned = text.trimmingCharacters(in: .whitespacesAndNewlines).replacingOccurrences(of: ",", with: "")
        guard let value = Int(cleaned), range.contains(value) else { return nil }
        return value
    }

    /// Cents from text; nil when it isn't an amount.
    public static func cents(_ text: String) -> Cents? { MoneyMath.parse(text) }

    /// Shares as text ("12.5") → units of 1/10,000 of a share.
    public static func shareUnits(_ text: String) -> Int? {
        let cleaned = text.trimmingCharacters(in: .whitespacesAndNewlines).replacingOccurrences(of: ",", with: "")
        let parts = cleaned.split(separator: ".", omittingEmptySubsequences: false)
        guard parts.count <= 2, let wholePart = parts.first, (1...9).contains(wholePart.count), wholePart.allSatisfy(\.isNumber), let whole = Int(wholePart) else { return nil }
        let fraction = parts.count == 2 ? String(parts[1]) : ""
        guard fraction.count <= 4, fraction.allSatisfy(\.isNumber) else { return nil }
        return whole * Holdings.shareScale + (Int(fraction.padding(toLength: 4, withPad: "0", startingAt: 0)) ?? 0)
    }

    /// Text for a rate field: 550 → "5.5", 600 → "6", -125 → "-1.25".
    public static func text(bps: BasisPoints) -> String {
        let negative = bps < 0
        let magnitude = abs(bps)
        let whole = magnitude / 100
        let fraction = magnitude % 100
        let body = fraction == 0 ? "\(whole)" : fraction % 10 == 0 ? "\(whole).\(fraction / 10)" : "\(whole).\(fraction < 10 ? "0" : "")\(fraction)"
        return (negative ? "-" : "") + body
    }

    /// Text for an amount field: 1_234_50 → "1234.50", whole dollars without decimals.
    public static func text(cents: Cents) -> String {
        cents.rawValue % 100 == 0 ? "\(cents.rawValue / 100)" : MoneyMath.toDecimalString(cents)
    }

    /// "5.50%" style display of a rate.
    public static func percent(_ bps: BasisPoints, digits: Int = 2) -> String { MoneyMath.formatRate(bps, digits: digits) }

    /// "Month 14" → "Year 2, month 2"; used for payoff timelines.
    public static func duration(months: Int) -> String {
        if months <= 0 { return "Now" }
        let years = months / 12
        let rest = months % 12
        switch (years, rest) {
        case (0, _): return "\(rest) month\(rest == 1 ? "" : "s")"
        case (_, 0): return "\(years) year\(years == 1 ? "" : "s")"
        default: return "\(years) year\(years == 1 ? "" : "s"), \(rest) month\(rest == 1 ? "" : "s")"
        }
    }
}

/// The Financial Tools section: every calculator, what it answers and the lesson topics it supports.
public enum ToolCatalog {
    public struct Tool: Hashable, Sendable, Identifiable {
        public var id: String
        public var title: String
        public var summary: String
        public var symbol: String
        /// True when the result depends on an assumed return, inflation or growth rate.
        public var projects: Bool
    }

    public static let all: [Tool] = [
        Tool(id: "compound", title: "Compound interest", summary: "How a balance grows with regular contributions.", symbol: "chart.line.uptrend.xyaxis", projects: true),
        Tool(id: "retirement", title: "Retirement", summary: "Contributions, an employer match and growth until you retire.", symbol: "figure.walk", projects: true),
        Tool(id: "mortgage", title: "Mortgage", summary: "Monthly payment, PMI, cash to close and the amortization schedule.", symbol: "house", projects: false),
        Tool(id: "loan", title: "Loan", summary: "Payments, total interest and the effect of extra payments.", symbol: "doc.text", projects: false),
        Tool(id: "debtPayoff", title: "Debt payoff", summary: "Minimums, snowball and avalanche side by side.", symbol: "creditcard.and.123", projects: false),
        Tool(id: "budget", title: "Budget", summary: "Your monthly plan against the 50/30/20 guideline.", symbol: "list.bullet.rectangle", projects: false),
        Tool(id: "savingsGoal", title: "Savings goal", summary: "The monthly amount that reaches a target by a date.", symbol: "target", projects: true),
        Tool(id: "investmentReturn", title: "Investment return", summary: "Gain, simple return, CAGR and a money-weighted estimate.", symbol: "percent", projects: false),
        Tool(id: "dividend", title: "Dividends", summary: "Dividend income, growth and reinvestment.", symbol: "dollarsign.arrow.circlepath", projects: true),
        Tool(id: "paycheck", title: "Paycheck and taxes", summary: "Gross to take-home with a stated tax year.", symbol: "banknote", projects: false),
        Tool(id: "netWorth", title: "Net worth", summary: "Add up what you own and owe.", symbol: "scalemass", projects: false),
        Tool(id: "inflation", title: "Inflation", summary: "What prices and purchasing power do over time.", symbol: "cart", projects: true),
        Tool(id: "cd", title: "Certificate of deposit", summary: "What a CD pays at maturity, against savings, and the cost of leaving early.", symbol: "lock.square", projects: false),
        Tool(id: "history", title: "Market history", summary: "Replay real S&P 500 history from any year since 1872, and every period like it.", symbol: "clock.arrow.circlepath", projects: false),
    ]

    public static func tool(_ id: String) -> Tool? { all.first { $0.id == id } }
}
