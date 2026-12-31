import Foundation

/// Compound growth: the one engine behind the compound interest, savings goal, retirement,
/// inflation and what-if projections. See `PlanningMath` for units and rounding.
public enum Growth {
    /// When contributions arrive within each compounding period.
    public enum Timing: String, Codable, Sendable, Hashable {
        /// Deposited at the end of the period: they start earning in the next one (an ordinary annuity).
        case end
        /// Deposited at the start of the period: they earn for that period too (an annuity due).
        case beginning
    }

    public struct CompoundInput: Hashable, Sendable, Codable {
        public var initial: Cents
        public var contribution: Cents
        public var contributionFrequency: Frequency
        public var annualRateBps: BasisPoints
        public var years: Int
        public var compounding: Frequency
        public var timing: Timing

        public init(initial: Cents, contribution: Cents, contributionFrequency: Frequency = .monthly, annualRateBps: BasisPoints,
                    years: Int, compounding: Frequency = .monthly, timing: Timing = .end) {
            self.initial = initial
            self.contribution = contribution
            self.contributionFrequency = contributionFrequency
            self.annualRateBps = annualRateBps
            self.years = years
            self.compounding = compounding
            self.timing = timing
        }
    }

    public struct YearRow: Hashable, Sendable {
        public var year: Int
        /// Initial deposit plus every contribution so far.
        public var contributed: Cents
        /// Balance minus contributed: growth so far (negative after losses).
        public var growth: Cents
        public var balance: Cents
    }

    public struct CompoundResult: Hashable, Sendable {
        public var endingBalance: Cents
        public var totalContributions: Cents
        public var totalGrowth: Cents
        public var rows: [YearRow]
        public var kind: FigureKind { .projection }
    }

    /// Year-by-year compound growth with regular contributions.
    ///
    /// Each year has `compounding.perYear` periods. Contributions are counted into the period in which
    /// they fall (`⌊k·f/m⌋ − ⌊(k−1)·f/m⌋` of them in period k of m, for f contributions a year).
    /// With `.end` timing they earn from the next period; with `.beginning` they earn in their own period.
    public static func compound(_ input: CompoundInput) -> DomainResult<CompoundResult> {
        if let error = PlanningMath.first(
            PlanningMath.checkAmount(input.initial, "initial", "The starting amount"),
            PlanningMath.checkAmount(input.contribution, "contribution", "The contribution"),
            PlanningMath.checkRate(input.annualRateBps, "annualRateBps", "The rate", allowNegative: true),
            PlanningMath.checkYears(input.years)
        ) { return .failure(error) }
        let m = input.compounding.perYear
        let f = input.contributionFrequency.perYear
        let rate = PlanningMath.periodicRate(input.annualRateBps, periodsPerYear: m)
        var balance = input.initial
        var contributed = input.initial
        var rows: [YearRow] = []
        for year in 1...input.years {
            for k in 1...m {
                let count = (k * f) / m - ((k - 1) * f) / m
                let deposit = Cents(input.contribution.rawValue * count)
                switch input.timing {
                case .beginning: balance = PlanningMath.grow(balance + deposit, rate: rate)
                case .end: balance = PlanningMath.grow(balance, rate: rate) + deposit
                }
                contributed += deposit
                if let error = PlanningMath.checkResult(balance, contributed) { return .failure(error) }
            }
            rows.append(YearRow(year: year, contributed: contributed, growth: balance - contributed, balance: balance))
        }
        return .success(CompoundResult(endingBalance: balance, totalContributions: contributed, totalGrowth: balance - contributed, rows: rows))
    }

    /// One month of the monthly engine used by projections: grow, then add the month's contribution.
    public static func monthStep(_ balance: Cents, annualRateBps: BasisPoints, contribution: Cents) -> Cents {
        PlanningMath.grow(balance, rate: PlanningMath.periodicRate(annualRateBps, periodsPerYear: 12)) + contribution
    }

    // MARK: - Savings goal

    public struct GoalInput: Hashable, Sendable, Codable {
        public var target: Cents
        public var currentSavings: Cents
        public var months: Int
        public var annualRateBps: BasisPoints
        public init(target: Cents, currentSavings: Cents, months: Int, annualRateBps: BasisPoints) {
            self.target = target
            self.currentSavings = currentSavings
            self.months = months
            self.annualRateBps = annualRateBps
        }
    }

    public struct GoalResult: Hashable, Sendable {
        /// Monthly deposit (end of month) that reaches the target, rounded up to the cent.
        public var monthlyContribution: Cents
        public var totalContributions: Cents
        public var interestEarned: Cents
        /// Balance after the last month when depositing `monthlyContribution` (≥ target).
        public var projectedBalance: Cents
        /// True when current savings already reach the target by the date with no deposits.
        public var alreadyOnTrack: Bool
    }

    /// The level monthly deposit that reaches `target` in `months`, at monthly compounding.
    /// PMT = (FV − PV·(1+i)ⁿ) · i ÷ ((1+i)ⁿ − 1), or (FV − PV) ÷ n at 0%; then verified by simulation and
    /// nudged up by whole cents if rounding left it a few cents short.
    public static func savingsGoal(_ input: GoalInput) -> DomainResult<GoalResult> {
        if let error = PlanningMath.first(
            PlanningMath.checkAmount(input.target, "target", "The target"),
            PlanningMath.checkAmount(input.currentSavings, "currentSavings", "Current savings"),
            PlanningMath.checkRate(input.annualRateBps, "annualRateBps", "The rate", allowNegative: true)
        ) { return .failure(error) }
        if input.target <= .zero { return fail(.invalidAmount, "Enter a target above $0", field: "target") }
        if input.months < 1 || input.months > PlanningMath.maxYears * 12 { return fail(.validation, "Choose between 1 and 1,200 months", field: "months") }
        let i = PlanningMath.periodicRate(input.annualRateBps, periodsPerYear: 12)
        func simulate(_ deposit: Cents) -> Cents {
            var balance = input.currentSavings
            for _ in 0..<input.months { balance = monthStep(balance, annualRateBps: input.annualRateBps, contribution: deposit) }
            return balance
        }
        let withoutDeposits = simulate(.zero)
        if withoutDeposits >= input.target {
            return .success(GoalResult(monthlyContribution: .zero, totalContributions: .zero, interestEarned: withoutDeposits - input.currentSavings,
                                       projectedBalance: withoutDeposits, alreadyOnTrack: true))
        }
        let fv = PlanningMath.decimal(input.target)
        let pv = PlanningMath.decimal(input.currentSavings)
        var payment: Cents
        if i == 0 {
            payment = PlanningMath.centsRoundingUp((fv - pv) / Decimal(input.months))
        } else {
            let growth = PlanningMath.power(1 + i, input.months)
            payment = PlanningMath.centsRoundingUp((fv - pv * growth) * i / (growth - 1))
        }
        payment = max(Cents(1), payment)
        var balance = simulate(payment)
        var guardSteps = 0
        while balance < input.target && guardSteps < 1_000 {
            payment += Cents(1)
            balance = simulate(payment)
            guardSteps += 1
        }
        let contributed = Cents(payment.rawValue * input.months)
        return .success(GoalResult(monthlyContribution: payment, totalContributions: contributed,
                                   interestEarned: balance - input.currentSavings - contributed, projectedBalance: balance, alreadyOnTrack: false))
    }

    // MARK: - Inflation

    public struct InflationResult: Hashable, Sendable {
        /// What today's amount will cost after `years` of inflation.
        public var futureCost: Cents
        /// What today's amount will buy in today's dollars after `years`.
        public var purchasingPower: Cents
        public var cumulativeInflationBps: BasisPoints
        public var yearRows: [InflationRow]
    }

    public struct InflationRow: Hashable, Sendable {
        public var year: Int
        public var futureCost: Cents
        public var purchasingPower: Cents
    }

    /// Annual compounding of a constant inflation rate.
    public static func inflation(amount: Cents, annualInflationBps: BasisPoints, years: Int) -> DomainResult<InflationResult> {
        if let error = PlanningMath.first(
            PlanningMath.checkAmount(amount, "amount", "The amount"),
            PlanningMath.checkRate(annualInflationBps, "annualInflationBps", "Inflation", allowNegative: true),
            PlanningMath.checkYears(years)
        ) { return .failure(error) }
        if annualInflationBps <= -10_000 { return fail(.validation, "Inflation must be above −100%", field: "annualInflationBps") }
        let factor = 1 + PlanningMath.periodicRate(annualInflationBps, periodsPerYear: 1)
        var rows: [InflationRow] = []
        let base = PlanningMath.decimal(amount)
        for year in 1...years {
            let growth = PlanningMath.power(factor, year)
            rows.append(InflationRow(year: year, futureCost: PlanningMath.cents(base * growth), purchasingPower: PlanningMath.cents(base / growth)))
        }
        let total = PlanningMath.power(factor, years) - 1
        let cumulative = PlanningMath.cents(total * 10_000).rawValue
        return .success(InflationResult(futureCost: rows.last!.futureCost, purchasingPower: rows.last!.purchasingPower,
                                        cumulativeInflationBps: cumulative, yearRows: rows))
    }

    /// Deflates a future amount to today's dollars (`amount ÷ (1 + inflation)^years`).
    public static func realValue(_ amount: Cents, annualInflationBps: BasisPoints, years: Int) -> Cents {
        guard years > 0 else { return amount }
        let factor = PlanningMath.power(1 + PlanningMath.periodicRate(annualInflationBps, periodsPerYear: 1), years)
        return PlanningMath.cents(PlanningMath.decimal(amount) / factor)
    }
}
