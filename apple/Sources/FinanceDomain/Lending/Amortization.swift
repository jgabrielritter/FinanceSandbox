import Foundation

/// Fixed-rate installment loan maths (`src/domain/lending/amortization.ts`).
/// The level payment uses floating point once and is rounded to the cent;
/// the schedule is built in integer cents so it always ends at exactly zero.
public enum Amortization {
    public struct Row: Hashable, Sendable {
        public var period: Int
        public var payment: Cents
        public var interest: Cents
        public var principal: Cents
        public var balance: Cents
    }

    public static func levelPayment(principal: Cents, aprBps: BasisPoints, termMonths: Int) -> Cents {
        precondition(termMonths > 0, "Term must be positive")
        if aprBps == 0 {
            // Math.ceil(principal / termMonths) for non-negative principals.
            let (q, r) = principal.rawValue.quotientAndRemainder(dividingBy: termMonths)
            return Cents(r > 0 ? q + 1 : q)
        }
        let r = Double(aprBps) / 10_000 / 12
        let payment = (Double(principal.rawValue) * r) / (1 - pow(1 + r, Double(-termMonths)))
        // JavaScript Math.round: halves round towards +∞.
        return Cents(Int((payment + 0.5).rounded(.down)))
    }

    /// Monthly schedule at APR ÷ 12; the final payment absorbs rounding.
    public static func schedule(principal: Cents, aprBps: BasisPoints, termMonths: Int) -> [Row] {
        let payment = levelPayment(principal: principal, aprBps: aprBps, termMonths: termMonths)
        var rows: [Row] = []
        var balance = principal
        var period = 1
        while period <= termMonths && balance > .zero {
            let interest = MoneyMath.applyRatio(balance, aprBps, 120_000)
            let due = period == termMonths ? balance + interest : min(payment, balance + interest)
            let principalPart = due - interest
            balance -= principalPart
            rows.append(Row(period: period, payment: due, interest: interest, principal: principalPart, balance: balance))
            period += 1
        }
        return rows
    }

    public static func totalInterest(_ rows: [Row]) -> Cents { rows.reduce(.zero) { $0 + $1.interest } }
}
