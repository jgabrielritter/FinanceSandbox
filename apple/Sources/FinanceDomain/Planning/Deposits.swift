import Foundation

/// Certificates of deposit and savings accounts, quoted by APY (the yearly yield including
/// compounding, as US banks are required to show it). Balance after m months is
/// principal × (1 + APY)^(m/12), rounded to the cent once.
///
/// The penalty months are charged even after the balance has earned less than that, as banks do.
///
/// An early withdrawal pays the balance so far minus a penalty of some months of interest,
/// figured on the principal at the CD's yield, which is how most bank CD penalties are stated.
/// The penalty can be larger than the interest earned, so the result can be below the principal.
public enum Deposits {
    public struct CDInput: Hashable, Sendable {
        public var principal: Cents
        public var apyBps: BasisPoints
        public var termMonths: Int
        /// Months of interest charged for withdrawing before maturity.
        public var penaltyMonths: Int
        /// When to compare an early withdrawal, in months; nil for none.
        public var withdrawAfterMonths: Int?
        /// A savings account's APY to compare over the same term.
        public var savingsApyBps: BasisPoints
        public init(principal: Cents, apyBps: BasisPoints, termMonths: Int, penaltyMonths: Int = 3, withdrawAfterMonths: Int? = nil, savingsApyBps: BasisPoints = 0) {
            self.principal = principal
            self.apyBps = apyBps
            self.termMonths = termMonths
            self.penaltyMonths = penaltyMonths
            self.withdrawAfterMonths = withdrawAfterMonths
            self.savingsApyBps = savingsApyBps
        }
    }

    public struct EarlyWithdrawal: Hashable, Sendable {
        public var afterMonths: Int
        public var balance: Cents
        public var penalty: Cents
        public var received: Cents
        /// Received minus the original deposit (negative when the penalty takes principal).
        public var gainOverPrincipal: Cents
    }

    public struct CDResult: Hashable, Sendable {
        public var maturityValue: Cents
        public var interest: Cents
        public var savingsValue: Cents
        public var early: EarlyWithdrawal?
        public var kind: FigureKind { .deterministic }
    }

    /// Balance after `months` at `apyBps`.
    public static func value(_ principal: Cents, apyBps: BasisPoints, months: Int) -> Cents {
        let growth = 1 + PlanningMath.periodicRate(apyBps, periodsPerYear: 1)
        // Whole years stay exact in Decimal; a part year needs a fractional power, taken once in Double
        // (as `Amortization` does for its payment) and rounded to the cent.
        let whole = PlanningMath.power(growth, months / 12)
        let part = months % 12 == 0 ? Decimal(1) : Decimal(pow(NSDecimalNumber(decimal: growth).doubleValue, Double(months % 12) / 12))
        let factor = whole * part
        return PlanningMath.cents(PlanningMath.decimal(principal) * factor)
    }

    public static func cd(_ input: CDInput) -> DomainResult<CDResult> {
        if let error = PlanningMath.first(PlanningMath.checkAmount(input.principal, "principal", "The deposit"),
                                          PlanningMath.checkRate(input.apyBps, "apyBps", "The APY"),
                                          PlanningMath.checkRate(input.savingsApyBps, "savingsApyBps", "The savings APY")) { return .failure(error) }
        if input.termMonths < 1 || input.termMonths > 120 { return .failure(DomainError(.validation, "Choose a term of 1 to 120 months", field: "termMonths")) }
        if input.penaltyMonths < 0 || input.penaltyMonths > 60 { return .failure(DomainError(.validation, "Choose a penalty of 0 to 60 months of interest", field: "penaltyMonths")) }
        if let w = input.withdrawAfterMonths, w < 0 || w >= input.termMonths {
            return .failure(DomainError(.validation, "An early withdrawal has to come before the term ends", field: "withdrawAfterMonths"))
        }
        let maturity = value(input.principal, apyBps: input.apyBps, months: input.termMonths)
        let early = input.withdrawAfterMonths.map { after -> EarlyWithdrawal in
            let balance = value(input.principal, apyBps: input.apyBps, months: after)
            let penalty = value(input.principal, apyBps: input.apyBps, months: input.penaltyMonths) - input.principal
            return EarlyWithdrawal(afterMonths: after, balance: balance, penalty: penalty, received: balance - penalty,
                                   gainOverPrincipal: balance - penalty - input.principal)
        }
        return .success(CDResult(maturityValue: maturity, interest: maturity - input.principal,
                                 savingsValue: value(input.principal, apyBps: input.savingsApyBps, months: input.termMonths), early: early))
    }
}
