import Foundation

/// Loan and mortgage planning on top of `Amortization`, the engine's existing installment-loan maths.
///
/// A monthly loan with no extra payments returns exactly `Amortization.schedule`, so the calculator,
/// the scenarios and the ledger's loan accounts agree to the cent. Extra payments and other payment
/// frequencies extend it with the same rules: interest each period is balance × APR ÷ periods a year,
/// rounded half to even; the level payment is rounded to the cent; the final payment absorbs rounding.
public enum LoanPlanner {
    public struct Input: Hashable, Sendable, Codable {
        public var principal: Cents
        public var aprBps: BasisPoints
        public var termMonths: Int
        public var frequency: Frequency
        /// Added to every scheduled payment and applied to principal.
        public var extraPayment: Cents
        /// One-time fees paid at the start (origination, closing). Counted in the total cost, not financed.
        public var upfrontFees: Cents

        public init(principal: Cents, aprBps: BasisPoints, termMonths: Int, frequency: Frequency = .monthly, extraPayment: Cents = .zero, upfrontFees: Cents = .zero) {
            self.principal = principal
            self.aprBps = aprBps
            self.termMonths = termMonths
            self.frequency = frequency
            self.extraPayment = extraPayment
            self.upfrontFees = upfrontFees
        }
    }

    public struct Result: Hashable, Sendable {
        /// The scheduled level payment, before any extra.
        public var scheduledPayment: Cents
        public var schedule: [Amortization.Row]
        public var payments: Int
        public var totalInterest: Cents
        /// Principal + interest + fees.
        public var totalCost: Cents
        /// Interest saved by the extra payment compared with the same loan without it.
        public var interestSaved: Cents
        /// Payments saved by the extra payment.
        public var paymentsSaved: Int
        public var periodsPerYear: Int
    }

    public static let allowedFrequencies: [Frequency] = [.monthly, .semimonthly, .biweekly, .weekly]

    static func validate(_ input: Input) -> DomainError? {
        if let error = PlanningMath.first(
            PlanningMath.checkAmount(input.principal, "principal", "The loan amount"),
            PlanningMath.checkAmount(input.extraPayment, "extraPayment", "The extra payment"),
            PlanningMath.checkAmount(input.upfrontFees, "upfrontFees", "Fees"),
            PlanningMath.checkRate(input.aprBps, "aprBps", "The APR")
        ) { return error }
        if input.principal <= .zero { return DomainError(.invalidAmount, "Enter a loan amount above $0", field: "principal") }
        if input.termMonths < 1 || input.termMonths > 600 { return DomainError(.validation, "Choose a term between 1 and 600 months", field: "termMonths") }
        if !allowedFrequencies.contains(input.frequency) { return DomainError(.validation, "Choose monthly, twice-monthly, every-two-weeks or weekly payments", field: "frequency") }
        return nil
    }

    /// Number of payments for the term at a frequency (a 30-year loan paid every two weeks has 780).
    public static func paymentCount(termMonths: Int, frequency: Frequency) -> Int {
        max(1, Int(MoneyMath.divideRoundHalfEven(Int128(termMonths) * Int128(frequency.perYear), 12)))
    }

    /// Level payment for any frequency. Monthly uses `Amortization.levelPayment` unchanged.
    public static func levelPayment(principal: Cents, aprBps: BasisPoints, termMonths: Int, frequency: Frequency) -> Cents {
        if frequency == .monthly { return Amortization.levelPayment(principal: principal, aprBps: aprBps, termMonths: termMonths) }
        let n = paymentCount(termMonths: termMonths, frequency: frequency)
        if aprBps == 0 {
            let (q, r) = principal.rawValue.quotientAndRemainder(dividingBy: n)
            return Cents(r > 0 ? q + 1 : q)
        }
        let i = PlanningMath.periodicRate(aprBps, periodsPerYear: frequency.perYear)
        let growth = PlanningMath.power(1 + i, n)
        return PlanningMath.cents(PlanningMath.decimal(principal) * i * growth / (growth - 1))
    }

    public static func schedule(principal: Cents, aprBps: BasisPoints, termMonths: Int, frequency: Frequency, extra: Cents) -> [Amortization.Row] {
        if frequency == .monthly && extra == .zero { return Amortization.schedule(principal: principal, aprBps: aprBps, termMonths: termMonths) }
        let n = paymentCount(termMonths: termMonths, frequency: frequency)
        let payment = levelPayment(principal: principal, aprBps: aprBps, termMonths: termMonths, frequency: frequency)
        let denominator = 10_000 * frequency.perYear
        var rows: [Amortization.Row] = []
        var balance = principal
        var period = 1
        while period <= n && balance > .zero {
            let interest = MoneyMath.applyRatio(balance, aprBps, denominator)
            let due = period == n ? balance + interest : min(payment + extra, balance + interest)
            let principalPart = due - interest
            balance -= principalPart
            rows.append(Amortization.Row(period: period, payment: due, interest: interest, principal: principalPart, balance: balance))
            period += 1
        }
        return rows
    }

    public static func plan(_ input: Input) -> DomainResult<Result> {
        if let error = validate(input) { return .failure(error) }
        let payment = levelPayment(principal: input.principal, aprBps: input.aprBps, termMonths: input.termMonths, frequency: input.frequency)
        let rows = schedule(principal: input.principal, aprBps: input.aprBps, termMonths: input.termMonths, frequency: input.frequency, extra: input.extraPayment)
        let interest = Amortization.totalInterest(rows)
        var saved = Cents.zero
        var paymentsSaved = 0
        if input.extraPayment > .zero {
            let base = schedule(principal: input.principal, aprBps: input.aprBps, termMonths: input.termMonths, frequency: input.frequency, extra: .zero)
            saved = Amortization.totalInterest(base) - interest
            paymentsSaved = base.count - rows.count
        }
        return .success(Result(scheduledPayment: payment, schedule: rows, payments: rows.count, totalInterest: interest,
                               totalCost: input.principal + interest + input.upfrontFees, interestSaved: saved,
                               paymentsSaved: paymentsSaved, periodsPerYear: input.frequency.perYear))
    }
}

/// A home purchase: loan, the monthly payment breakdown (principal and interest, property tax,
/// insurance, PMI, HOA) and the cash needed at closing. Every figure follows the user's inputs; none
/// are market rates.
public enum Mortgage {
    public struct Input: Hashable, Sendable, Codable {
        public var price: Cents
        public var downPayment: Cents
        public var aprBps: BasisPoints
        public var termYears: Int
        /// Yearly property tax as a share of the purchase price.
        public var propertyTaxRateBps: BasisPoints
        public var annualInsurance: Cents
        /// Yearly PMI as a share of the original loan. Charged only with under 20% down, until the balance reaches 78% of the price.
        public var pmiRateBps: BasisPoints
        public var closingCosts: Cents
        public var monthlyHOA: Cents
        public var extraMonthlyPrincipal: Cents

        public init(price: Cents, downPayment: Cents, aprBps: BasisPoints, termYears: Int = 30, propertyTaxRateBps: BasisPoints = 110,
                    annualInsurance: Cents = .zero, pmiRateBps: BasisPoints = 50, closingCosts: Cents = .zero, monthlyHOA: Cents = .zero,
                    extraMonthlyPrincipal: Cents = .zero) {
            self.price = price
            self.downPayment = downPayment
            self.aprBps = aprBps
            self.termYears = termYears
            self.propertyTaxRateBps = propertyTaxRateBps
            self.annualInsurance = annualInsurance
            self.pmiRateBps = pmiRateBps
            self.closingCosts = closingCosts
            self.monthlyHOA = monthlyHOA
            self.extraMonthlyPrincipal = extraMonthlyPrincipal
        }
    }

    public struct Result: Hashable, Sendable {
        public var loanAmount: Cents
        public var downPaymentBps: BasisPoints
        public var principalAndInterest: Cents
        public var monthlyPropertyTax: Cents
        public var monthlyInsurance: Cents
        /// PMI in the first month (zero with 20% or more down).
        public var monthlyPMI: Cents
        public var monthlyHOA: Cents
        public var totalMonthlyPayment: Cents
        /// Months PMI is charged before the balance reaches 78% of the price.
        public var pmiMonths: Int
        public var totalPMI: Cents
        public var totalInterest: Cents
        /// Down payment + closing costs.
        public var cashToClose: Cents
        /// Everything paid over the life of the loan: cash to close, principal and interest, PMI, taxes, insurance, HOA.
        public var lifetimeCost: Cents
        public var schedule: [Amortization.Row]
    }

    /// PMI stops automatically at 78% loan-to-value of the original price (the U.S. Homeowners Protection Act rule).
    public static let pmiEndsAtLTVBps = 7_800

    public static func calculate(_ input: Input) -> DomainResult<Result> {
        if let error = PlanningMath.first(
            PlanningMath.checkAmount(input.price, "price", "The price"),
            PlanningMath.checkAmount(input.downPayment, "downPayment", "The down payment"),
            PlanningMath.checkAmount(input.annualInsurance, "annualInsurance", "Insurance"),
            PlanningMath.checkAmount(input.closingCosts, "closingCosts", "Closing costs"),
            PlanningMath.checkAmount(input.monthlyHOA, "monthlyHOA", "HOA dues"),
            PlanningMath.checkRate(input.propertyTaxRateBps, "propertyTaxRateBps", "Property tax"),
            PlanningMath.checkRate(input.pmiRateBps, "pmiRateBps", "PMI")
        ) { return .failure(error) }
        if input.price <= .zero { return fail(.invalidAmount, "Enter a price above $0", field: "price") }
        if input.downPayment >= input.price { return fail(.invalidAmount, "The down payment must be less than the price", field: "downPayment") }
        if input.termYears < 1 || input.termYears > 50 { return fail(.validation, "Choose a term between 1 and 50 years", field: "termYears") }
        let loan = input.price - input.downPayment
        let months = input.termYears * 12
        switch LoanPlanner.plan(.init(principal: loan, aprBps: input.aprBps, termMonths: months, extraPayment: input.extraMonthlyPrincipal)) {
        case .failure(let error): return .failure(error)
        case .success(let plan):
            let tax = MoneyMath.applyRatio(input.price, input.propertyTaxRateBps, 120_000)
            let insurance = MoneyMath.applyRatio(input.annualInsurance, 1, 12)
            let pmiMonthly = MoneyMath.applyRatio(loan, input.pmiRateBps, 120_000)
            let threshold = MoneyMath.applyRatio(input.price, pmiEndsAtLTVBps, 10_000)
            var pmiMonths = 0
            // PMI is required only with less than 20% down (a loan above 80% of the price).
            if loan > MoneyMath.applyRatio(input.price, 8_000, 10_000) {
                // Charged for each month that starts with the balance above the threshold.
                var opening = loan
                for row in plan.schedule {
                    if opening <= threshold { break }
                    pmiMonths += 1
                    opening = row.balance
                }
            }
            let firstPMI = pmiMonths > 0 ? pmiMonthly : .zero
            let totalPMI = Cents(pmiMonthly.rawValue * pmiMonths)
            let n = plan.schedule.count
            let paid = plan.schedule.reduce(Cents.zero) { $0 + $1.payment }
            let carrying = Cents((tax + insurance + input.monthlyHOA).rawValue * n)
            return .success(Result(
                loanAmount: loan, downPaymentBps: PlanningMath.bps(input.downPayment, of: input.price),
                principalAndInterest: plan.scheduledPayment, monthlyPropertyTax: tax, monthlyInsurance: insurance, monthlyPMI: firstPMI,
                monthlyHOA: input.monthlyHOA,
                totalMonthlyPayment: plan.scheduledPayment + input.extraMonthlyPrincipal + tax + insurance + firstPMI + input.monthlyHOA,
                pmiMonths: pmiMonths, totalPMI: totalPMI, totalInterest: plan.totalInterest,
                cashToClose: input.downPayment + input.closingCosts,
                lifetimeCost: input.downPayment + input.closingCosts + paid + totalPMI + carrying,
                schedule: plan.schedule))
        }
    }
}
