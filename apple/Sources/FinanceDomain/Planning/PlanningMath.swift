import Foundation

/// Shared arithmetic for the planning services (calculators, projections, what-if models, scenarios).
///
/// Units and precision, used by every planning service:
/// - Money is `Cents` (integer minor units). Intermediate products use `Decimal` (38 significant
///   digits), never `Double`, and every balance is rounded back to whole cents once per period,
///   half to even (banker's rounding, the same rule as `MoneyMath.applyRatio`).
/// - Rates are integer basis points per year (550 = 5.50%). A periodic rate is annual ÷ periods per
///   year (nominal, not effective), which is how U.S. savings accounts and loans quote APR/APY inputs.
/// - Negative returns are allowed down to −100% a year; a balance never goes below zero from growth.
/// - Fractional powers (CAGR, growth rates) are rates, not money, and use `Double`; they are shown
///   as percentages and never posted to a balance.
public enum PlanningMath {
    /// Largest amount a planning input may hold: $1 trillion. Results stay inside the JS safe range.
    public static let maxAmount = Cents(100_000_000_000_000)
    /// Longest horizon any projection runs.
    public static let maxYears = 100
    /// Rates accepted: −100% to +100% a year.
    public static let rateRange: ClosedRange<BasisPoints> = -10_000...10_000

    public static func decimal(_ amount: Cents) -> Decimal { Decimal(amount.rawValue) }

    /// Rounds a value in cents to whole cents, half to even.
    public static func cents(_ value: Decimal) -> Cents {
        var input = value
        var rounded = Decimal()
        NSDecimalRound(&rounded, &input, 0, .bankers)
        let limit = Decimal(Cents.maxSafe)
        if rounded > limit { return Cents(Cents.maxSafe) }
        if rounded < -limit { return Cents(-Cents.maxSafe) }
        // The decimal text of a whole number parses exactly (NSDecimalNumber.intValue can lose digits).
        return Cents(Int(rounded.description) ?? NSDecimalNumber(decimal: rounded).intValue)
    }

    /// Rounds a value in cents up to whole cents (for "required payment" answers that must reach a target).
    public static func centsRoundingUp(_ value: Decimal) -> Cents {
        var input = value
        var rounded = Decimal()
        NSDecimalRound(&rounded, &input, 0, .up)
        return cents(rounded)
    }

    /// annual basis points ÷ periods per year, as a fraction (550 bps monthly = 0.0045833…).
    public static func periodicRate(_ annualBps: BasisPoints, periodsPerYear: Int) -> Decimal {
        Decimal(annualBps) / Decimal(10_000 * periodsPerYear)
    }

    /// base^n for a whole exponent n ≥ 0, in Decimal (square-and-multiply).
    public static func power(_ base: Decimal, _ exponent: Int) -> Decimal {
        precondition(exponent >= 0, "Exponent must be non-negative")
        var result = Decimal(1)
        var factor = base
        var n = exponent
        while n > 0 {
            if n & 1 == 1 { result *= factor }
            factor *= factor
            n >>= 1
        }
        return result
    }

    /// One period of growth on a balance, rounded to cents. A balance is never pushed below zero by a negative rate.
    public static func grow(_ balance: Cents, rate: Decimal) -> Cents {
        let next = cents(decimal(balance) * (1 + rate))
        if balance >= .zero && next < .zero { return .zero }
        return next
    }

    /// `amount` × bps ÷ 10,000, rounded half to even.
    public static func percent(_ amount: Cents, _ bps: BasisPoints) -> Cents { MoneyMath.applyRatio(amount, bps, 10_000) }

    /// part ÷ whole as basis points (0 when whole is 0).
    public static func bps(_ part: Cents, of whole: Cents) -> BasisPoints { MoneyMath.ratioBps(part, whole) }

    // MARK: - Validation shared by every calculator

    static func checkAmount(_ amount: Cents, _ field: String, _ label: String, allowNegative: Bool = false) -> DomainError? {
        if !allowNegative && amount < .zero { return DomainError(.invalidAmount, "\(label) can’t be negative", field: field) }
        if amount > maxAmount || amount < -maxAmount { return DomainError(.invalidAmount, "\(label) must be under $1 trillion", field: field) }
        return nil
    }

    static func checkRate(_ bps: BasisPoints, _ field: String, _ label: String, allowNegative: Bool = false) -> DomainError? {
        if !rateRange.contains(bps) { return DomainError(.validation, "\(label) must be between −100% and 100%", field: field) }
        if !allowNegative && bps < 0 { return DomainError(.validation, "\(label) can’t be negative", field: field) }
        return nil
    }

    static func checkYears(_ years: Int, _ field: String = "years", minimum: Int = 1) -> DomainError? {
        if years < minimum || years > maxYears { return DomainError(.validation, "Choose between \(minimum) and \(maxYears) years", field: field) }
        return nil
    }

    /// Results above this are refused rather than shown: $10 trillion, far inside the safe range.
    public static let maxResult = Cents(1_000_000_000_000_000)

    static let tooLarge = DomainError(.validation, "This projection grows beyond what the app can show. Try smaller amounts, a lower rate or fewer years.")

    /// nil when every value is within ±`maxResult`.
    static func checkResult(_ values: Cents...) -> DomainError? {
        values.contains { $0 > maxResult || $0 < -maxResult } ? tooLarge : nil
    }

    static func first(_ checks: DomainError?...) -> DomainError? { checks.compactMap { $0 }.first }
}

/// How often something happens in a year.
public enum Frequency: String, Codable, Sendable, CaseIterable, Hashable {
    case annually, semiannually, quarterly, monthly, semimonthly, biweekly, weekly, daily

    public var perYear: Int {
        switch self {
        case .annually: return 1
        case .semiannually: return 2
        case .quarterly: return 4
        case .monthly: return 12
        case .semimonthly: return 24
        case .biweekly: return 26
        case .weekly: return 52
        case .daily: return 365
        }
    }

    public var label: String {
        switch self {
        case .annually: return "Yearly"
        case .semiannually: return "Twice a year"
        case .quarterly: return "Quarterly"
        case .monthly: return "Monthly"
        case .semimonthly: return "Twice a month"
        case .biweekly: return "Every two weeks"
        case .weekly: return "Weekly"
        case .daily: return "Daily"
        }
    }
}

/// What a figure is, so screens never present a projection as a fact.
public enum FigureKind: String, Codable, Sendable, Hashable {
    /// Exact arithmetic on the inputs (a loan schedule, a tax estimate from a stated ruleset).
    case deterministic
    /// Depends on an assumed rate of return, inflation or growth.
    case projection
    /// Read from the learner's saved simulation records.
    case historical
    /// Produced by the simulation's synthetic market.
    case simulated

    public var label: String {
        switch self {
        case .deterministic: return "Calculation"
        case .projection: return "Projection from your assumptions"
        case .historical: return "From your simulation history"
        case .simulated: return "Simulated market outcome"
        }
    }
}
