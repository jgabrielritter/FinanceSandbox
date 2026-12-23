import Foundation

/// Simplified take-home pay estimator (`src/domain/paycheck/takeHome.ts`).
/// An educational approximation, not tax advice; every assumption is shown to the learner.
public enum TakeHome {
    public struct Bracket: Hashable, Sendable {
        /// Upper bound of taxable income in this bracket; nil for the top bracket.
        public var upTo: Cents?
        public var rateBps: BasisPoints
    }

    public struct Assumptions: Hashable, Sendable {
        public var id: String
        public var label: String
        public var provenance: String
        public var standardDeduction: Cents
        public var federalBrackets: [Bracket]
        public var socialSecurityRateBps: BasisPoints
        public var socialSecurityWageBase: Cents
        public var medicareRateBps: BasisPoints
        public var stateRateBps: BasisPoints
        public var payPeriodsPerYear: Int
    }

    /// Modelled on 2025 U.S. federal brackets for a single filer; the 4% state rate is hypothetical.
    public static let scenarioAssumptions = Assumptions(
        id: "scenario-single-2025-v1",
        label: "Simplified single-filer estimate",
        provenance: "Modelled on 2025 U.S. federal income-tax brackets for a single filer using the standard deduction, plus Social Security and Medicare payroll taxes. The 4% state tax is a hypothetical flat rate for this scenario. Real paychecks will differ.",
        standardDeduction: 1_575_000,
        federalBrackets: [
            Bracket(upTo: 1_192_500, rateBps: 1000),
            Bracket(upTo: 4_847_500, rateBps: 1200),
            Bracket(upTo: 10_335_000, rateBps: 2200),
            Bracket(upTo: 19_730_000, rateBps: 2400),
            Bracket(upTo: 25_052_500, rateBps: 3200),
            Bracket(upTo: 62_635_000, rateBps: 3500),
            Bracket(upTo: nil, rateBps: 3700),
        ],
        socialSecurityRateBps: 620,
        socialSecurityWageBase: 17_610_000,
        medicareRateBps: 145,
        stateRateBps: 400,
        payPeriodsPerYear: 26
    )

    public struct Line: Hashable, Sendable {
        public enum Kind: String, Sendable { case federal, socialSecurity = "social_security", medicare, state }
        public var id: Kind
        public var label: String
        public var annual: Cents
        public var explanation: String
    }

    public struct Estimate: Hashable, Sendable {
        public var grossAnnual: Cents
        public var taxableIncome: Cents
        public var deductions: [Line]
        public var totalDeductions: Cents
        public var netAnnual: Cents
        public var netMonthly: Cents
        public var netPerPaycheck: Cents
        public var grossMonthly: Cents
        public var effectiveRateBps: BasisPoints
        public var assumptions: Assumptions
    }

    public static func progressiveTax(_ taxable: Cents, brackets: [Bracket]) -> Cents {
        var remaining = max(.zero, taxable)
        var lower = Cents.zero
        var tax = Cents.zero
        for bracket in brackets {
            if remaining <= .zero { break }
            let width = bracket.upTo.map { min(remaining, $0 - lower) } ?? remaining
            tax += MoneyMath.applyRatio(width, bracket.rateBps, 10_000)
            remaining -= width
            if let upTo = bracket.upTo { lower = upTo }
        }
        return tax
    }

    /// JavaScript's `String(n / 100)` for the small rates shown in explanations (6.2, 1.45, 4).
    static func percentText(_ bps: BasisPoints) -> String {
        bps % 100 == 0 ? String(bps / 100) : String(Double(bps) / 100)
    }

    public static func estimate(grossAnnual: Cents, assumptions a: Assumptions = scenarioAssumptions) -> Estimate {
        let taxable = max(.zero, grossAnnual - a.standardDeduction)
        let federal = progressiveTax(taxable, brackets: a.federalBrackets)
        let socialSecurity = MoneyMath.applyRatio(min(grossAnnual, a.socialSecurityWageBase), a.socialSecurityRateBps, 10_000)
        let medicare = MoneyMath.applyRatio(grossAnnual, a.medicareRateBps, 10_000)
        let state = MoneyMath.applyRatio(taxable, a.stateRateBps, 10_000)
        let lines = [
            Line(id: .federal, label: "Federal income tax", annual: federal, explanation: "Progressive: each bracket rate applies only to income within that bracket, after the standard deduction."),
            Line(id: .socialSecurity, label: "Social Security", annual: socialSecurity, explanation: "\(percentText(a.socialSecurityRateBps))% of wages up to the annual wage base."),
            Line(id: .medicare, label: "Medicare", annual: medicare, explanation: "\(percentText(a.medicareRateBps))% of all wages."),
            Line(id: .state, label: "State income tax (hypothetical)", annual: state, explanation: "A flat \(percentText(a.stateRateBps))% used for this scenario; real state taxes vary widely and some states have none."),
        ]
        let total = lines.reduce(Cents.zero) { $0 + $1.annual }
        let net = grossAnnual - total
        let effective = grossAnnual == .zero ? 0 : Int((Double(total.rawValue) * 10_000 / Double(grossAnnual.rawValue) + 0.5).rounded(.down))
        return Estimate(
            grossAnnual: grossAnnual, taxableIncome: taxable, deductions: lines, totalDeductions: total, netAnnual: net,
            netMonthly: MoneyMath.applyRatio(net, 1, 12), netPerPaycheck: MoneyMath.applyRatio(net, 1, a.payPeriodsPerYear),
            grossMonthly: MoneyMath.applyRatio(grossAnnual, 1, 12), effectiveRateBps: effective, assumptions: a
        )
    }
}
