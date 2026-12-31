import Foundation

/// Retirement projection: monthly contributions and an employer match, growing at an assumed return
/// until retirement, then a first-year withdrawal at an assumed withdrawal rate. Shown in future
/// (nominal) dollars and in today's dollars (deflated by the inflation assumption).
///
/// Every result carries optimistic, baseline and pessimistic cases (return ± `spreadBps`), because a
/// single assumed return is not a forecast.
public enum Retirement {
    public struct Input: Hashable, Sendable, Codable {
        public var currentAge: Int
        public var retirementAge: Int
        public var currentBalance: Cents
        public var annualSalary: Cents
        public var salaryGrowthBps: BasisPoints
        /// Employee contribution as a share of salary.
        public var contributionBps: BasisPoints
        /// Employer match: `matchRateBps` of contributions, on contributions up to `matchCapBps` of salary.
        public var matchRateBps: BasisPoints
        public var matchCapBps: BasisPoints
        public var annualReturnBps: BasisPoints
        public var inflationBps: BasisPoints
        /// Share of the balance withdrawn in the first year of retirement (400 = the "4% rule" of thumb).
        public var withdrawalRateBps: BasisPoints
        /// Spread for the optimistic and pessimistic cases.
        public var spreadBps: BasisPoints

        public init(currentAge: Int, retirementAge: Int, currentBalance: Cents, annualSalary: Cents, salaryGrowthBps: BasisPoints = 300,
                    contributionBps: BasisPoints, matchRateBps: BasisPoints = 0, matchCapBps: BasisPoints = 0, annualReturnBps: BasisPoints = 600,
                    inflationBps: BasisPoints = 250, withdrawalRateBps: BasisPoints = 400, spreadBps: BasisPoints = 200) {
            self.currentAge = currentAge
            self.retirementAge = retirementAge
            self.currentBalance = currentBalance
            self.annualSalary = annualSalary
            self.salaryGrowthBps = salaryGrowthBps
            self.contributionBps = contributionBps
            self.matchRateBps = matchRateBps
            self.matchCapBps = matchCapBps
            self.annualReturnBps = annualReturnBps
            self.inflationBps = inflationBps
            self.withdrawalRateBps = withdrawalRateBps
            self.spreadBps = spreadBps
        }
    }

    public struct YearRow: Hashable, Sendable {
        public var age: Int
        public var salary: Cents
        public var employeeContributions: Cents
        public var employerContributions: Cents
        public var balance: Cents
        public var balanceInTodaysDollars: Cents
    }

    public struct Case: Hashable, Sendable {
        public enum Label: String, Sendable, Hashable { case pessimistic, baseline, optimistic }
        public var label: Label
        public var annualReturnBps: BasisPoints
        public var balance: Cents
        public var balanceInTodaysDollars: Cents
        public var firstYearIncome: Cents
        public var firstYearIncomeInTodaysDollars: Cents
    }

    public struct Result: Hashable, Sendable {
        public var years: Int
        public var projectedBalance: Cents
        public var balanceInTodaysDollars: Cents
        public var employeeContributions: Cents
        public var employerContributions: Cents
        public var growth: Cents
        public var firstYearIncome: Cents
        public var firstYearIncomeInTodaysDollars: Cents
        public var rows: [YearRow]
        public var cases: [Case]
        public var kind: FigureKind { .projection }
    }

    public static func validate(_ input: Input) -> DomainError? {
        if input.currentAge < 14 || input.currentAge > 100 { return DomainError(.validation, "Enter an age between 14 and 100", field: "currentAge") }
        if input.retirementAge <= input.currentAge || input.retirementAge > 100 { return DomainError(.validation, "Choose a retirement age after your current age and no later than 100", field: "retirementAge") }
        return PlanningMath.first(
            PlanningMath.checkAmount(input.currentBalance, "currentBalance", "The current balance"),
            PlanningMath.checkAmount(input.annualSalary, "annualSalary", "Salary"),
            PlanningMath.checkRate(input.salaryGrowthBps, "salaryGrowthBps", "Salary growth", allowNegative: true),
            PlanningMath.checkRate(input.contributionBps, "contributionBps", "The contribution"),
            PlanningMath.checkRate(input.matchRateBps, "matchRateBps", "The match rate"),
            PlanningMath.checkRate(input.matchCapBps, "matchCapBps", "The match limit"),
            PlanningMath.checkRate(input.annualReturnBps, "annualReturnBps", "The return", allowNegative: true),
            PlanningMath.checkRate(input.inflationBps, "inflationBps", "Inflation", allowNegative: true),
            PlanningMath.checkRate(input.withdrawalRateBps, "withdrawalRateBps", "The withdrawal rate"),
            PlanningMath.checkRate(input.spreadBps, "spreadBps", "The spread")
        )
    }

    /// Runs one return assumption. Salary changes once a year; contributions arrive at each month's end.
    static func run(_ input: Input, returnBps: BasisPoints) -> (rows: [YearRow], employee: Cents, employer: Cents) {
        var balance = input.currentBalance
        var salary = input.annualSalary
        var employee = Cents.zero
        var employer = Cents.zero
        var rows: [YearRow] = []
        let years = input.retirementAge - input.currentAge
        for year in 1...years {
            let yearly = PlanningMath.percent(salary, input.contributionBps)
            let matched = PlanningMath.percent(PlanningMath.percent(salary, min(input.contributionBps, input.matchCapBps)), input.matchRateBps)
            let monthlyEmployee = try! MoneyMath.allocate(yearly, weights: Array(repeating: 1, count: 12))
            let monthlyEmployer = try! MoneyMath.allocate(matched, weights: Array(repeating: 1, count: 12))
            for month in 0..<12 {
                balance = Growth.monthStep(balance, annualRateBps: returnBps, contribution: monthlyEmployee[month] + monthlyEmployer[month])
            }
            employee += yearly
            employer += matched
            rows.append(YearRow(age: input.currentAge + year, salary: salary, employeeContributions: employee, employerContributions: employer,
                                balance: balance, balanceInTodaysDollars: Growth.realValue(balance, annualInflationBps: input.inflationBps, years: year)))
            salary = PlanningMath.grow(salary, rate: PlanningMath.periodicRate(input.salaryGrowthBps, periodsPerYear: 1))
        }
        return (rows, employee, employer)
    }

    public static func project(_ input: Input) -> DomainResult<Result> {
        if let error = validate(input) { return .failure(error) }
        let years = input.retirementAge - input.currentAge
        func makeCase(_ label: Case.Label, _ bps: BasisPoints) -> Case {
            let balance = run(input, returnBps: bps).rows.last!.balance
            let real = Growth.realValue(balance, annualInflationBps: input.inflationBps, years: years)
            return Case(label: label, annualReturnBps: bps, balance: balance, balanceInTodaysDollars: real,
                        firstYearIncome: PlanningMath.percent(balance, input.withdrawalRateBps),
                        firstYearIncomeInTodaysDollars: PlanningMath.percent(real, input.withdrawalRateBps))
        }
        let base = run(input, returnBps: input.annualReturnBps)
        let high = min(PlanningMath.rateRange.upperBound, input.annualReturnBps + input.spreadBps)
        if let error = PlanningMath.checkResult(run(input, returnBps: high).rows.last!.balance) { return .failure(error) }
        let balance = base.rows.last!.balance
        let real = base.rows.last!.balanceInTodaysDollars
        let low = max(PlanningMath.rateRange.lowerBound, input.annualReturnBps - input.spreadBps)
        return .success(Result(
            years: years, projectedBalance: balance, balanceInTodaysDollars: real,
            employeeContributions: base.employee, employerContributions: base.employer,
            growth: balance - input.currentBalance - base.employee - base.employer,
            firstYearIncome: PlanningMath.percent(balance, input.withdrawalRateBps),
            firstYearIncomeInTodaysDollars: PlanningMath.percent(real, input.withdrawalRateBps),
            rows: base.rows,
            cases: [makeCase(.pessimistic, low), makeCase(.baseline, input.annualReturnBps), makeCase(.optimistic, high)]))
    }
}
