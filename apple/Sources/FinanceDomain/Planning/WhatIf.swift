import Foundation

/// What-if models: a set of assumptions projected month by month into the future, compared side by
/// side. A model never reads or writes the ledger after it is created; starting values copied from the
/// sandbox are a snapshot, so experimenting can't change the learner's simulation.
///
/// Each month, in order:
/// 1. Income: take-home pay (from `Payroll` when the model uses gross salary, recomputed yearly with
///    salary growth), plus retirement contributions and the employer match into the retirement balance.
/// 2. Spending: living costs and housing, rising with inflation once a year.
/// 3. Debts: `DebtPayoff.step` with the minimums plus the extra payment, highest rate first (avalanche).
/// 4. Investing: the monthly investment moves from cash to investments.
/// 5. Growth: cash earns the cash yield; investments and retirement earn the assumed return (`Growth.monthStep`).
/// 6. After the retirement age, pay and contributions stop and spending is drawn from cash, then
///    investments, then retirement (taxes on withdrawals are not modelled).
/// A month where nothing is left to pay spending counts as a shortfall; cash may go negative to show it.
/// Life events (`LifeEvents`) adjust pay at the start of their year and add costs, stop pay or add
/// cash in the months they cover; one-time amounts count in that year's spending.
public enum WhatIf {
    public enum IncomeMode: String, Codable, Sendable, Hashable {
        /// Gross salary through `Payroll` (taxes, 401(k), match).
        case grossSalary = "gross_salary"
        /// A take-home amount per month, for example copied from the sandbox's paycheck.
        case takeHome = "take_home"
    }

    public struct Assumptions: Codable, Hashable, Sendable {
        public var currentAge: Int
        public var retirementAge: Int
        public var years: Int
        public var incomeMode: IncomeMode
        public var annualSalary: Cents
        public var monthlyTakeHome: Cents
        public var salaryGrowthBps: BasisPoints
        public var filingStatus: TaxRules.FilingStatus
        public var stateRateBps: BasisPoints
        public var rulesetId: String
        public var retirementContributionBps: BasisPoints
        public var matchRateBps: BasisPoints
        public var matchCapBps: BasisPoints
        public var monthlyLivingExpenses: Cents
        /// Rent or other housing costs that aren't a loan payment (a mortgage goes in `debts`).
        public var monthlyHousing: Cents
        public var debts: [DebtPayoff.Debt]
        public var extraDebtPayment: Cents
        public var monthlyInvesting: Cents
        public var startingCash: Cents
        public var startingInvestments: Cents
        public var startingRetirement: Cents
        public var cashYieldBps: BasisPoints
        public var investmentReturnBps: BasisPoints
        public var inflationBps: BasisPoints
        /// Optimistic and pessimistic cases use the return ± this spread.
        public var spreadBps: BasisPoints
        /// Life events on the timeline (job loss, raise, new costs, windfalls). Missing in older saves = none.
        @DefaultEmpty public var events: [LifeEvent]

        public init(currentAge: Int = 25, retirementAge: Int = 65, years: Int = 30, incomeMode: IncomeMode = .grossSalary,
                    annualSalary: Cents = 6_000_000, monthlyTakeHome: Cents = .zero, salaryGrowthBps: BasisPoints = 300,
                    filingStatus: TaxRules.FilingStatus = .single, stateRateBps: BasisPoints = 400, rulesetId: String = TaxRules.current.id,
                    retirementContributionBps: BasisPoints = 600, matchRateBps: BasisPoints = 5_000, matchCapBps: BasisPoints = 600,
                    monthlyLivingExpenses: Cents = 180_000, monthlyHousing: Cents = 140_000, debts: [DebtPayoff.Debt] = [],
                    extraDebtPayment: Cents = .zero, monthlyInvesting: Cents = 20_000, startingCash: Cents = 300_000,
                    startingInvestments: Cents = .zero, startingRetirement: Cents = .zero, cashYieldBps: BasisPoints = 300,
                    investmentReturnBps: BasisPoints = 600, inflationBps: BasisPoints = 250, spreadBps: BasisPoints = 200,
                    events: [LifeEvent] = []) {
            self.currentAge = currentAge
            self.retirementAge = retirementAge
            self.years = years
            self.incomeMode = incomeMode
            self.annualSalary = annualSalary
            self.monthlyTakeHome = monthlyTakeHome
            self.salaryGrowthBps = salaryGrowthBps
            self.filingStatus = filingStatus
            self.stateRateBps = stateRateBps
            self.rulesetId = rulesetId
            self.retirementContributionBps = retirementContributionBps
            self.matchRateBps = matchRateBps
            self.matchCapBps = matchCapBps
            self.monthlyLivingExpenses = monthlyLivingExpenses
            self.monthlyHousing = monthlyHousing
            self.debts = debts
            self.extraDebtPayment = extraDebtPayment
            self.monthlyInvesting = monthlyInvesting
            self.startingCash = startingCash
            self.startingInvestments = startingInvestments
            self.startingRetirement = startingRetirement
            self.cashYieldBps = cashYieldBps
            self.investmentReturnBps = investmentReturnBps
            self.inflationBps = inflationBps
            self.spreadBps = spreadBps
            self.events = events
        }
    }

    /// A saved, named model.
    public struct Model: Codable, Hashable, Sendable, Identifiable {
        public var id: String
        public var name: String
        public var assumptions: Assumptions
        public var createdOn: SimDate
        public init(id: String, name: String, assumptions: Assumptions, createdOn: SimDate) {
            self.id = id
            self.name = name
            self.assumptions = assumptions
            self.createdOn = createdOn
        }
    }

    public struct YearRow: Hashable, Sendable {
        public var year: Int
        public var age: Int
        public var cash: Cents
        public var investments: Cents
        public var retirement: Cents
        public var debt: Cents
        public var netWorth: Cents
        public var takeHome: Cents
        public var spending: Cents
        public var debtPaid: Cents
        public var interestToDate: Cents
        public var contributionsToDate: Cents
        public var netWorthInTodaysDollars: Cents
    }

    public struct Result: Hashable, Sendable {
        public var rows: [YearRow]
        public var finalNetWorth: Cents
        public var finalNetWorthInTodaysDollars: Cents
        /// Month (1-based) all debts reach zero; nil if never within the horizon, 0 with no debt.
        public var debtFreeMonth: Int?
        public var totalInterest: Cents
        /// Investing plus retirement contributions (yours and the employer's).
        public var totalContributions: Cents
        /// Retirement balance in the year the retirement age is reached (or at the horizon).
        public var retirementBalance: Cents
        public var shortfallMonths: Int
        /// Average monthly cash flow in the first year (take-home − spending − debt payments − investing).
        public var firstYearMonthlyCashFlow: Cents
        public var cases: [Retirement.Case.Label: Cents]
        public var kind: FigureKind { .projection }
    }

    public static func validate(_ a: Assumptions) -> DomainError? {
        if a.currentAge < 14 || a.currentAge > 100 { return DomainError(.validation, "Enter an age between 14 and 100", field: "currentAge") }
        if a.retirementAge < a.currentAge || a.retirementAge > 100 { return DomainError(.validation, "Choose a retirement age between your age and 100", field: "retirementAge") }
        if let error = PlanningMath.checkYears(a.years, "years") { return error }
        if a.debts.count > 20 { return DomainError(.validation, "Use up to 20 debts", field: "debts") }
        if TaxRules.ruleset(id: a.rulesetId) == nil { return DomainError(.notFound, "That tax year isn’t available", field: "rulesetId") }
        for (value, field) in [(a.annualSalary, "annualSalary"), (a.monthlyTakeHome, "monthlyTakeHome"), (a.monthlyLivingExpenses, "monthlyLivingExpenses"),
                               (a.monthlyHousing, "monthlyHousing"), (a.extraDebtPayment, "extraDebtPayment"), (a.monthlyInvesting, "monthlyInvesting"),
                               (a.startingCash, "startingCash"), (a.startingInvestments, "startingInvestments"), (a.startingRetirement, "startingRetirement")] {
            if let error = PlanningMath.checkAmount(value, field, "This amount", allowNegative: field == "startingCash") { return error }
        }
        for (value, field, negative) in [(a.salaryGrowthBps, "salaryGrowthBps", true), (a.stateRateBps, "stateRateBps", false),
                                         (a.retirementContributionBps, "retirementContributionBps", false), (a.matchRateBps, "matchRateBps", false),
                                         (a.matchCapBps, "matchCapBps", false), (a.cashYieldBps, "cashYieldBps", true),
                                         (a.investmentReturnBps, "investmentReturnBps", true), (a.inflationBps, "inflationBps", true), (a.spreadBps, "spreadBps", false)] {
            if let error = PlanningMath.checkRate(value, field, "This rate", allowNegative: negative) { return error }
        }
        for debt in a.debts {
            if let error = PlanningMath.first(PlanningMath.checkAmount(debt.balance, "debts", "A debt balance"),
                                              PlanningMath.checkAmount(debt.minimumPayment, "debts", "A minimum payment"),
                                              PlanningMath.checkRate(debt.aprBps, "debts", "A debt’s APR")) { return error }
        }
        if let error = LifeEvents.validate(a.events, years: a.years) { return error }
        return nil
    }

    struct Pay { var takeHomeMonthly: [Cents]; var retirementMonthly: [Cents] }

    static func pay(_ a: Assumptions, salary: Cents) -> Pay {
        switch a.incomeMode {
        case .takeHome:
            let yearly = Cents(a.monthlyTakeHome.rawValue * 12)
            let retire = PlanningMath.percent(salary, a.retirementContributionBps)
            let match = PlanningMath.percent(PlanningMath.percent(salary, min(a.retirementContributionBps, a.matchCapBps)), a.matchRateBps)
            return Pay(takeHomeMonthly: try! MoneyMath.allocate(yearly, weights: Array(repeating: 1, count: 12)),
                       retirementMonthly: try! MoneyMath.allocate(retire + match, weights: Array(repeating: 1, count: 12)))
        case .grossSalary:
            let input = Payroll.Input(grossAnnual: salary, payFrequency: .monthly, filingStatus: a.filingStatus, rulesetId: a.rulesetId,
                                      pretaxRetirementBps: a.retirementContributionBps, matchRateBps: a.matchRateBps, matchCapBps: a.matchCapBps,
                                      stateRateBps: a.stateRateBps)
            let estimate = try! Payroll.estimate(input).get()
            return Pay(takeHomeMonthly: try! MoneyMath.allocate(estimate.netAnnual, weights: Array(repeating: 1, count: 12)),
                       retirementMonthly: try! MoneyMath.allocate(estimate.employeeRetirement + estimate.employerMatch, weights: Array(repeating: 1, count: 12)))
        }
    }

    static func run(_ a: Assumptions, returnBps: BasisPoints) -> Result {
        var cash = a.startingCash
        var investments = a.startingInvestments
        var retirement = a.startingRetirement
        var balances = Dictionary(uniqueKeysWithValues: a.debts.map { ($0.id, $0.balance) })
        let order = DebtPayoff.order(a.debts, .avalanche)
        var salary = a.annualSalary
        var living = a.monthlyLivingExpenses
        var housing = a.monthlyHousing
        var interestToDate = Cents.zero
        var contributions = Cents.zero
        var debtFree: Int? = balances.values.contains { $0 > .zero } ? nil : 0
        var shortfalls = 0
        var rows: [YearRow] = []
        var retirementBalance: Cents?
        var firstYearFlow = Cents.zero
        let cashRate = PlanningMath.periodicRate(a.cashYieldBps, periodsPerYear: 12)
        var takeHomeOverride = a
        for year in 1...a.years {
            for change in LifeEvents.payChanges(a.events, year: year) {
                let factor = PlanningMath.periodicRate(change, periodsPerYear: 1)
                salary = PlanningMath.grow(salary, rate: factor)
                takeHomeOverride.monthlyTakeHome = PlanningMath.grow(takeHomeOverride.monthlyTakeHome, rate: factor)
            }
            let age = a.currentAge + year - 1
            let working = age < a.retirementAge
            let pay = working ? pay(takeHomeOverride, salary: salary) : Pay(takeHomeMonthly: Array(repeating: .zero, count: 12), retirementMonthly: Array(repeating: .zero, count: 12))
            var yearTakeHome = Cents.zero, yearSpending = Cents.zero, yearDebt = Cents.zero
            for month in 0..<12 {
                let monthIndex = (year - 1) * 12 + month + 1
                let event = LifeEvents.effect(a.events, monthIndex: monthIndex)
                let income = event.noPay ? .zero : pay.takeHomeMonthly[month]
                let retirementIn = event.noPay ? .zero : pay.retirementMonthly[month]
                let spending = living + housing + event.extraSpending + event.cashOut
                let open = a.debts.filter { (balances[$0.id] ?? .zero) > .zero }
                var debtPaid = Cents.zero
                if !open.isEmpty {
                    // Minimums of paid-off debts roll over to the rest (as in the snowball and avalanche plans).
                    let budget = a.debts.reduce(Cents.zero) { $0 + $1.minimumPayment } + a.extraDebtPayment
                    let step = DebtPayoff.step(&balances, debts: a.debts, order: order, budget: budget, rollover: true)
                    interestToDate += step.interest
                    debtPaid = step.paid
                    if debtFree == nil && !balances.values.contains(where: { $0 > .zero }) { debtFree = monthIndex }
                }
                let investing = working ? a.monthlyInvesting : .zero
                cash = PlanningMath.grow(cash, rate: cashRate) + income + event.cashIn - spending - debtPaid - investing
                investments = Growth.monthStep(investments, annualRateBps: returnBps, contribution: investing)
                retirement = Growth.monthStep(retirement, annualRateBps: returnBps, contribution: retirementIn)
                contributions += investing + retirementIn
                if cash < .zero {
                    // Draw down: investments first, then retirement.
                    let fromInvestments = min(investments, -cash)
                    investments -= fromInvestments
                    cash += fromInvestments
                    if !working && cash < .zero {
                        let fromRetirement = min(retirement, -cash)
                        retirement -= fromRetirement
                        cash += fromRetirement
                    }
                    if cash < .zero { shortfalls += 1 }
                }
                yearTakeHome += income
                yearSpending += spending
                yearDebt += debtPaid
                if year == 1 { firstYearFlow += income - spending - debtPaid - investing }
            }
            let debt = balances.values.reduce(Cents.zero, +)
            let netWorth = cash + investments + retirement - debt
            rows.append(YearRow(year: year, age: age + 1, cash: cash, investments: investments, retirement: retirement, debt: debt, netWorth: netWorth,
                                takeHome: yearTakeHome, spending: yearSpending, debtPaid: yearDebt, interestToDate: interestToDate,
                                contributionsToDate: contributions,
                                netWorthInTodaysDollars: Growth.realValue(netWorth, annualInflationBps: a.inflationBps, years: year)))
            if retirementBalance == nil && age + 1 >= a.retirementAge { retirementBalance = retirement }
            let raise = PlanningMath.periodicRate(a.salaryGrowthBps, periodsPerYear: 1)
            let inflation = PlanningMath.periodicRate(a.inflationBps, periodsPerYear: 1)
            salary = PlanningMath.grow(salary, rate: raise)
            living = PlanningMath.grow(living, rate: inflation)
            housing = PlanningMath.grow(housing, rate: inflation)
        }
        let last = rows.last!
        return Result(rows: rows, finalNetWorth: last.netWorth, finalNetWorthInTodaysDollars: last.netWorthInTodaysDollars, debtFreeMonth: debtFree,
                      totalInterest: interestToDate, totalContributions: contributions, retirementBalance: retirementBalance ?? last.retirement,
                      shortfallMonths: shortfalls, firstYearMonthlyCashFlow: MoneyMath.applyRatio(firstYearFlow, 1, 12), cases: [:])
    }

    public static func project(_ a: Assumptions) -> DomainResult<Result> {
        if let error = validate(a) { return .failure(error) }
        var result = run(a, returnBps: a.investmentReturnBps)
        let low = max(PlanningMath.rateRange.lowerBound, a.investmentReturnBps - a.spreadBps)
        let high = min(PlanningMath.rateRange.upperBound, a.investmentReturnBps + a.spreadBps)
        let optimistic = run(a, returnBps: high)
        let pessimistic = run(a, returnBps: low)
        for r in [result, optimistic, pessimistic] {
            for row in r.rows {
                if let error = PlanningMath.checkResult(row.cash, row.investments, row.retirement, row.netWorth) { return .failure(error) }
            }
        }
        result.cases = [.pessimistic: pessimistic.finalNetWorth, .baseline: result.finalNetWorth, .optimistic: optimistic.finalNetWorth]
        return .success(result)
    }

    /// Projects several models over the same horizon (the longest of them) for a side-by-side view.
    public struct Comparison: Hashable, Sendable, Identifiable {
        public var id: String { model.id }
        public var model: Model
        public var result: Result
    }

    public static func compare(_ models: [Model]) -> DomainResult<[Comparison]> {
        var out: [Comparison] = []
        for model in models {
            switch project(model.assumptions) {
            case .failure(let error): return .failure(DomainError(error.code, "“\(model.name)”: \(error.message)", field: error.field))
            case .success(let result): out.append(Comparison(model: model, result: result))
            }
        }
        return .success(out)
    }

    /// Starting values copied from the sandbox: cash, investments, retirement, debts with their rates and
    /// minimums, recent spending and take-home pay. A snapshot; the model never writes back.
    public static func assumptions(fromLedger ledger: LedgerState, asOf: SimDate, takeHomePerYear: Cents?) -> Assumptions {
        let snapshot = FinancialSummary.snapshot(ledger, .profile, asOf: asOf)
        var a = Assumptions()
        a.startingCash = snapshot.cash
        a.startingInvestments = snapshot.accounts.filter { $0.account.kind == .brokerageCash }.reduce(Cents.zero) { $0 + $1.totalValue }
        a.startingRetirement = snapshot.accounts.filter { $0.account.kind == .retirementCash }.reduce(Cents.zero) { $0 + $1.totalValue }
        a.debts = snapshot.accounts.compactMap { view -> DebtPayoff.Debt? in
            guard view.account.accountClass == .liability, view.balance.posted > .zero else { return nil }
            switch view.account.terms {
            case .creditCard(let t)?:
                let percentMin = t.minimumPaymentBps.map { PlanningMath.percent(view.balance.posted, $0) } ?? .zero
                return DebtPayoff.Debt(id: view.account.id, name: view.account.name, balance: view.balance.posted, aprBps: t.aprBps,
                                       minimumPayment: min(view.balance.posted, max(t.minimumPayment, percentMin)))
            case .loan(let t)?:
                return DebtPayoff.Debt(id: view.account.id, name: view.account.name, balance: view.balance.posted, aprBps: t.aprBps, minimumPayment: t.scheduledPayment)
            default:
                return DebtPayoff.Debt(id: view.account.id, name: view.account.name, balance: view.balance.posted, aprBps: 0, minimumPayment: view.balance.posted)
            }
        }
        let history = FinancialSummary.cashFlowHistory(ledger, .profile, asOf: asOf, months: 3).filter { $0.expenses > .zero }
        if !history.isEmpty {
            let spending = history.reduce(Cents.zero) { $0 + $1.spending }
            a.monthlyLivingExpenses = MoneyMath.applyRatio(spending, 1, history.count)
            a.monthlyHousing = .zero
        }
        if let takeHomePerYear, takeHomePerYear > .zero {
            a.incomeMode = .takeHome
            a.monthlyTakeHome = MoneyMath.applyRatio(takeHomePerYear, 1, 12)
            a.retirementContributionBps = 0
            a.matchRateBps = 0
            a.matchCapBps = 0
        }
        a.monthlyInvesting = .zero
        return a
    }
}
