import Foundation
import Testing
@testable import FinanceDomain

/// The planning services: each figure checked against a hand calculation or an independent reference
/// (Python `decimal` with the same half-even rounding per period), plus edge cases and invariants.
@Suite("Planning: growth, goals, inflation, returns, dividends")
struct GrowthTests {
    @Test func compoundMatchesReferenceRounding() throws {
        let annual = try Growth.compound(.init(initial: 10_000_00, contribution: .zero, annualRateBps: 500, years: 10, compounding: .annually)).get()
        #expect(annual.endingBalance == 16_288_94)   // 10,000 × 1.05^10 = 16,288.946…, rounded each year
        let monthly = try Growth.compound(.init(initial: 10_000_00, contribution: .zero, annualRateBps: 500, years: 10, compounding: .monthly)).get()
        #expect(monthly.endingBalance == 16_470_09)
        #expect(monthly.rows.count == 10 && monthly.rows.last!.balance == monthly.endingBalance)
    }

    @Test func zeroRateIsJustTheContributions() throws {
        let result = try Growth.compound(.init(initial: 500_00, contribution: 100_00, contributionFrequency: .monthly, annualRateBps: 0, years: 2)).get()
        #expect(result.endingBalance == 2_900_00)
        #expect(result.totalContributions == 2_900_00 && result.totalGrowth == .zero)
    }

    @Test func contributionCountsAreExactForEveryFrequencyPair() throws {
        for c in Frequency.allCases {
            for m in Frequency.allCases {
                let result = try Growth.compound(.init(initial: .zero, contribution: 1_00, contributionFrequency: c, annualRateBps: 0, years: 3, compounding: m)).get()
                #expect(result.totalContributions == Cents(300 * c.perYear), "\(c) contributions with \(m) compounding")
            }
        }
    }

    @Test func beginningTimingEarnsMoreAndNegativeRatesNeverGoBelowZero() throws {
        let end = try Growth.compound(.init(initial: .zero, contribution: 100_00, annualRateBps: 600, years: 5, timing: .end)).get()
        let begin = try Growth.compound(.init(initial: .zero, contribution: 100_00, annualRateBps: 600, years: 5, timing: .beginning)).get()
        #expect(begin.endingBalance > end.endingBalance)
        let crash = try Growth.compound(.init(initial: 1_000_00, contribution: .zero, annualRateBps: -10_000, years: 3, compounding: .annually)).get()
        #expect(crash.endingBalance == .zero)
    }

    @Test func invalidInputsAreRefusedWithAField() {
        #expect(Growth.compound(.init(initial: -1, contribution: .zero, annualRateBps: 500, years: 1)).failureValue?.field == "initial")
        #expect(Growth.compound(.init(initial: .zero, contribution: .zero, annualRateBps: 20_000, years: 1)).failureValue?.field == "annualRateBps")
        #expect(Growth.compound(.init(initial: .zero, contribution: .zero, annualRateBps: 500, years: 0)).failureValue?.field == "years")
        #expect(Growth.compound(.init(initial: Cents(PlanningMath.maxAmount.rawValue + 1), contribution: .zero, annualRateBps: 500, years: 1)).failureValue != nil)
    }

    @Test func largestInputsStayInsideTheSafeRange() throws {
        let huge = Growth.compound(.init(initial: PlanningMath.maxAmount, contribution: PlanningMath.maxAmount, annualRateBps: 10_000, years: 100, compounding: .daily))
        #expect(huge.failureValue?.code == .validation, "too large to show is refused, never clamped or overflowed")
        let big = try Growth.compound(.init(initial: 1_000_000_000_00, contribution: 1_000_000_00, annualRateBps: 800, years: 30)).get()
        #expect(big.endingBalance.isSafe && big.endingBalance <= PlanningMath.maxResult)
        #expect(Dividends.project(.init(shareUnits: 1_000_000_000_000, sharePrice: PlanningMath.maxAmount, annualDividendPerShare: 1_00, reinvest: true, years: 100)).failureValue != nil)
        #expect(Retirement.project(.init(currentAge: 14, retirementAge: 100, currentBalance: PlanningMath.maxAmount, annualSalary: PlanningMath.maxAmount, contributionBps: 10_000, annualReturnBps: 10_000)).failureValue != nil)
    }

    @Test func savingsGoalAtZeroAndPositiveRates() throws {
        let flat = try Growth.savingsGoal(.init(target: 10_000_00, currentSavings: .zero, months: 24, annualRateBps: 0)).get()
        #expect(flat.monthlyContribution == 416_67)   // 10,000 ÷ 24 = 416.666…, rounded up
        #expect(flat.projectedBalance >= 10_000_00)

        let input = Growth.GoalInput(target: 25_000_00, currentSavings: 2_000_00, months: 60, annualRateBps: 400)
        let goal = try Growth.savingsGoal(input).get()
        #expect(goal.projectedBalance >= input.target)
        // One cent less a month falls short: the answer is the smallest deposit that works.
        var balance = input.currentSavings
        for _ in 0..<input.months { balance = Growth.monthStep(balance, annualRateBps: input.annualRateBps, contribution: goal.monthlyContribution - Cents(1)) }
        #expect(balance < input.target)
        #expect(goal.totalContributions + goal.interestEarned + input.currentSavings == goal.projectedBalance)
    }

    @Test func savingsGoalAlreadyReached() throws {
        let goal = try Growth.savingsGoal(.init(target: 1_000_00, currentSavings: 1_000_00, months: 12, annualRateBps: 0)).get()
        #expect(goal.alreadyOnTrack && goal.monthlyContribution == .zero)
    }

    @Test func inflation() throws {
        let result = try Growth.inflation(amount: 100_00, annualInflationBps: 300, years: 10).get()
        #expect(result.futureCost == 134_39 && result.purchasingPower == 74_41)
        #expect(result.cumulativeInflationBps == 3_439)
        #expect(Growth.realValue(134_39, annualInflationBps: 300, years: 10) == 100_00)
        #expect(Growth.realValue(100_00, annualInflationBps: 300, years: 0) == 100_00)
    }

    @Test func returnsNameEachMetricHonestly() throws {
        let plain = try Returns.calculate(.init(beginningValue: 10_000_00, endingValue: 12_100_00, years: 2)).get()
        #expect(plain.gain == 2_100_00 && plain.simpleReturnBps == 2_100)
        #expect(plain.cagrBps == 1_000)   // 1.21^(1/2) − 1 = 10%
        #expect(plain.modifiedDietzBps == 2_100)

        let withFlows = try Returns.calculate(.init(beginningValue: 10_000_00, endingValue: 13_000_00,
                                                    flows: [.init(at: 0.5, amount: 2_000_00)], years: 1)).get()
        #expect(withFlows.gain == 1_000_00)
        #expect(withFlows.cagrBps == nil, "CAGR is not shown when money moved in or out")
        #expect(withFlows.modifiedDietzBps == 909)   // 1,000 ÷ (10,000 + 2,000 × 0.5)
        #expect(Returns.calculate(.init(beginningValue: 1, endingValue: 1, years: 0)).failureValue != nil)
    }

    @Test func dividendsWithAndWithoutReinvestment() throws {
        let cash = try Dividends.project(.init(shareUnits: 100 * Holdings.shareScale, sharePrice: 50_00, annualDividendPerShare: 2_00, reinvest: false, years: 1)).get()
        #expect(cash.totalDividends == 200_00 && cash.endingShareUnits == 100 * Holdings.shareScale)
        #expect(cash.yieldBps == 400)
        let drip = try Dividends.project(.init(shareUnits: 100 * Holdings.shareScale, sharePrice: 50_00, annualDividendPerShare: 2_00, reinvest: true, years: 10)).get()
        let noDrip = try Dividends.project(.init(shareUnits: 100 * Holdings.shareScale, sharePrice: 50_00, annualDividendPerShare: 2_00, reinvest: false, years: 10)).get()
        #expect(drip.endingShareUnits > noDrip.endingShareUnits)
        #expect(drip.totalDividends > noDrip.totalDividends)
        #expect(noDrip.totalDividends == 2_000_00)
    }

    @Test func budgetAndNetWorthModels() throws {
        let budget = try BudgetPlanner.evaluate(.init(netIncome: 4_000_00, fixedExpenses: 2_000_00, variableExpenses: 1_000_00, savings: 400_00, debtPayments: 300_00, investments: 200_00)).get()
        #expect(budget.unassigned == 100_00 && budget.savingsRateBps == 1_500 && budget.disposableIncome == 1_700_00)
        #expect(budget.guidelineNeeds + budget.guidelineWants + budget.guidelineSavings == 4_000_00)
        let worth = try NetWorthModel.evaluate([.init(id: "a", name: "Bank", category: .cash, amount: 5_000_00),
                                                .init(id: "b", name: "Card", category: .creditCard, amount: 1_000_00)]).get()
        #expect(worth.netWorth == 4_000_00 && worth.debtToAssetBps == 2_000)
    }
}

@Suite("Planning: loans, mortgages and debt payoff")
struct LendingPlanningTests {
    @Test func monthlyLoanWithoutExtrasIsTheEnginesSchedule() throws {
        let plan = try LoanPlanner.plan(.init(principal: 22_000_00, aprBps: 550, termMonths: 120)).get()
        #expect(plan.schedule == Amortization.schedule(principal: 22_000_00, aprBps: 550, termMonths: 120))
        #expect(plan.scheduledPayment == 238_76)   // the conformance vector's payment
        #expect(plan.schedule.last!.balance == .zero)
    }

    @Test func extraPaymentsSaveInterestAndStillEndAtZero() throws {
        let plan = try LoanPlanner.plan(.init(principal: 22_000_00, aprBps: 550, termMonths: 120, extraPayment: 100_00, upfrontFees: 250_00)).get()
        #expect(plan.interestSaved > .zero && plan.paymentsSaved > 0)
        #expect(plan.schedule.last!.balance == .zero)
        #expect(plan.schedule.reduce(Cents.zero) { $0 + $1.principal } == 22_000_00)
        #expect(plan.totalCost == 22_000_00 + plan.totalInterest + 250_00)
    }

    @Test func otherFrequenciesAmortizeExactly() throws {
        for frequency in LoanPlanner.allowedFrequencies {
            let plan = try LoanPlanner.plan(.init(principal: 300_000_00, aprBps: 650, termMonths: 360, frequency: frequency)).get()
            #expect(plan.schedule.reduce(Cents.zero) { $0 + $1.principal } == 300_000_00, "\(frequency)")
            #expect(plan.schedule.last!.balance == .zero)
            #expect(plan.payments == LoanPlanner.paymentCount(termMonths: 360, frequency: frequency))
        }
        let zero = try LoanPlanner.plan(.init(principal: 1_000_00, aprBps: 0, termMonths: 12, frequency: .biweekly)).get()
        #expect(zero.totalInterest == .zero)
        #expect(LoanPlanner.plan(.init(principal: .zero, aprBps: 500, termMonths: 12)).failureValue?.field == "principal")
        #expect(LoanPlanner.plan(.init(principal: 100_00, aprBps: 500, termMonths: 12, frequency: .daily)).failureValue?.field == "frequency")
    }

    @Test func mortgageBreakdownAndPMI() throws {
        let twenty = try Mortgage.calculate(.init(price: 400_000_00, downPayment: 80_000_00, aprBps: 650, propertyTaxRateBps: 120,
                                                  annualInsurance: 1_800_00, closingCosts: 12_000_00)).get()
        #expect(twenty.loanAmount == 320_000_00)
        #expect(twenty.principalAndInterest == Amortization.levelPayment(principal: 320_000_00, aprBps: 650, termMonths: 360))
        #expect(twenty.monthlyPMI == .zero && twenty.pmiMonths == 0)
        #expect(twenty.monthlyPropertyTax == 400_00 && twenty.monthlyInsurance == 150_00)
        #expect(twenty.totalMonthlyPayment == twenty.principalAndInterest + 400_00 + 150_00)
        #expect(twenty.cashToClose == 92_000_00)

        let ten = try Mortgage.calculate(.init(price: 400_000_00, downPayment: 40_000_00, aprBps: 650, pmiRateBps: 60)).get()
        #expect(ten.monthlyPMI == 180_00)   // 0.6% of 360,000 ÷ 12
        #expect(ten.pmiMonths > 0 && ten.pmiMonths < 360)
        // PMI stops once the balance is at or below 78% of the price.
        let threshold = MoneyMath.applyRatio(400_000_00, Mortgage.pmiEndsAtLTVBps, 10_000)
        #expect(ten.schedule[ten.pmiMonths - 1].balance <= threshold)
        #expect(ten.pmiMonths < 2 || ten.schedule[ten.pmiMonths - 2].balance > threshold)
        #expect(Mortgage.calculate(.init(price: 100_00, downPayment: 100_00, aprBps: 500)).failureValue?.field == "downPayment")
    }

    static let debts = [
        DebtPayoff.Debt(id: "store", name: "Store card", balance: 900_00, aprBps: 2_699, minimumPayment: 35_00),
        DebtPayoff.Debt(id: "visa", name: "Visa", balance: 5_200_00, aprBps: 2_199, minimumPayment: 130_00),
        DebtPayoff.Debt(id: "loan", name: "Personal loan", balance: 9_000_00, aprBps: 1_100, minimumPayment: 295_00),
    ]

    @Test func strategiesPayEverythingAndAvalancheCostsLeast() throws {
        let results = try DebtPayoff.compare(Self.debts, monthlyBudget: 810_00).get()
        let byStrategy = Dictionary(uniqueKeysWithValues: results.map { ($0.strategy.label, $0) })
        let avalanche = try #require(byStrategy[DebtPayoff.Strategy.avalanche.label])
        let snowball = try #require(byStrategy[DebtPayoff.Strategy.snowball.label])
        let minimum = try #require(byStrategy[DebtPayoff.Strategy.minimumOnly.label])
        for result in [avalanche, snowball, minimum] where result.paysOff {
            // Every dollar paid is either principal or interest.
            #expect(result.totalPaid == Self.debts.reduce(Cents.zero) { $0 + $1.balance } + result.totalInterest)
        }
        #expect(avalanche.totalInterest <= snowball.totalInterest)
        #expect(avalanche.months! <= minimum.months ?? Int.max)
        #expect(snowball.payoffOrder.first == "store")
        #expect(DebtPayoff.order(Self.debts, .avalanche) == ["store", "visa", "loan"])
    }

    @Test func paymentsBelowInterestNeverPayOff() throws {
        let stuck = [DebtPayoff.Debt(id: "a", name: "Card", balance: 10_000_00, aprBps: 3_000, minimumPayment: 100_00)]
        let result = try DebtPayoff.plan(stuck, monthlyBudget: 100_00, strategy: .avalanche).get()
        #expect(!result.paysOff && result.months == nil)
    }

    @Test func budgetMustCoverMinimumsAndCustomOrderMustBeComplete() {
        #expect(DebtPayoff.plan(Self.debts, monthlyBudget: 100_00, strategy: .snowball).failureValue?.field == "budget")
        #expect(DebtPayoff.plan(Self.debts, monthlyBudget: 900_00, strategy: .custom(["visa"])).failureValue?.field == "order")
        #expect(DebtPayoff.plan([], monthlyBudget: 900_00, strategy: .avalanche).failureValue != nil)
    }
}

@Suite("Planning: taxes and retirement")
struct TaxAndRetirementTests {
    @Test func payrollAgreesWithTheExistingTakeHomeEstimate() throws {
        for gross in [Cents(30_000_00), 52_000_00, 85_000_00, 190_000_00] {
            let estimate = try Payroll.estimate(.init(grossAnnual: gross, payFrequency: .biweekly, rulesetId: TaxRules.us2025.id, stateRateBps: 400)).get()
            let legacy = TakeHome.estimate(grossAnnual: gross)
            func line(_ kind: Payroll.Line.Kind) -> Cents { estimate.lines.first { $0.id == kind }?.annual ?? .zero }
            #expect(line(.federal) == legacy.deductions.first { $0.id == .federal }!.annual)
            #expect(line(.socialSecurity) == legacy.deductions.first { $0.id == .socialSecurity }!.annual)
            #expect(line(.medicare) == legacy.deductions.first { $0.id == .medicare }!.annual)
            #expect(line(.state) == legacy.deductions.first { $0.id == .state }!.annual)
            if gross <= 200_000_00 { #expect(estimate.netAnnual == legacy.netAnnual) }
        }
    }

    @Test func tax2026ByHand() throws {
        let e = try Payroll.estimate(.init(grossAnnual: 60_000_00, rulesetId: TaxRules.us2026.id, stateRateBps: 0)).get()
        #expect(e.federalTaxableIncome == 43_900_00)
        #expect(e.lines.first { $0.id == .federal }?.annual == 5_020_00)   // 10% × 12,400 + 12% × 31,500
        #expect(e.lines.first { $0.id == .socialSecurity }?.annual == 3_720_00)
        #expect(e.lines.first { $0.id == .medicare }?.annual == 870_00)
        #expect(e.marginalRateBps == 1_200)
        #expect(e.ruleset.taxYear == 2026)
    }

    @Test func pretaxContributionsLowerIncomeTaxButNotPayrollTax() throws {
        let base = try Payroll.estimate(.init(grossAnnual: 70_000_00, stateRateBps: 500)).get()
        let saving = try Payroll.estimate(.init(grossAnnual: 70_000_00, pretaxRetirementBps: 1_000, matchRateBps: 5_000, matchCapBps: 600, stateRateBps: 500)).get()
        func line(_ e: Payroll.Estimate, _ k: Payroll.Line.Kind) -> Cents { e.lines.first { $0.id == k }?.annual ?? .zero }
        #expect(line(saving, .federal) < line(base, .federal))
        #expect(line(saving, .socialSecurity) == line(base, .socialSecurity))
        #expect(saving.employeeRetirement == 7_000_00)
        #expect(saving.employerMatch == 2_100_00)   // 50% of contributions up to 6% of 70,000
        // Take-home falls by less than the contribution because tax falls too.
        #expect(base.netAnnual - saving.netAnnual < 7_000_00)
        #expect(saving.netAnnual + saving.totalDeductions == saving.grossAnnual)
    }

    @Test func additionalMedicareAndUnknownRuleset() throws {
        let high = try Payroll.estimate(.init(grossAnnual: 300_000_00, stateRateBps: 0)).get()
        #expect(high.lines.first { $0.id == .additionalMedicare }?.annual == 900_00)   // 0.9% of 100,000
        #expect(Payroll.estimate(.init(grossAnnual: 1, rulesetId: "nope")).failureValue?.code == .notFound)
        #expect(Payroll.estimate(.init(grossAnnual: 1, pretaxRetirementBps: 6_000, rothRetirementBps: 6_000)).failureValue != nil)
    }

    @Test func capitalGainsStackOnOrdinaryIncome() throws {
        let gains = try CapitalGains.estimate(ordinaryTaxable: 40_000_00, shortTermGain: .zero, longTermGain: 20_000_00, status: .single, ruleset: TaxRules.us2026).get()
        #expect(gains.longTermAtZero == 9_450_00 && gains.longTermAtFifteen == 10_550_00)
        #expect(gains.longTermTax == 1_582_50)
        let short = try CapitalGains.estimate(ordinaryTaxable: 40_000_00, shortTermGain: 5_000_00, longTermGain: .zero, status: .single, ruleset: TaxRules.us2026).get()
        #expect(short.shortTermTax == 600_00)   // 12% bracket
    }

    @Test func retirementAtZeroReturnIsTheContributions() throws {
        let input = Retirement.Input(currentAge: 30, retirementAge: 40, currentBalance: 10_000_00, annualSalary: 60_000_00, salaryGrowthBps: 0,
                                     contributionBps: 1_000, matchRateBps: 5_000, matchCapBps: 600, annualReturnBps: 0, inflationBps: 0, spreadBps: 0)
        let result = try Retirement.project(input).get()
        #expect(result.employeeContributions == 60_000_00 && result.employerContributions == 18_000_00)
        #expect(result.projectedBalance == 88_000_00 && result.growth == .zero)
        #expect(result.balanceInTodaysDollars == result.projectedBalance)
        #expect(result.firstYearIncome == 3_520_00)
    }

    @Test func retirementCasesAreOrderedAndInflationShrinksValue() throws {
        let result = try Retirement.project(.init(currentAge: 25, retirementAge: 65, currentBalance: .zero, annualSalary: 55_000_00, contributionBps: 800)).get()
        let balances = result.cases.map(\.balance)
        #expect(balances == balances.sorted())
        #expect(result.balanceInTodaysDollars < result.projectedBalance)
        #expect(Retirement.project(.init(currentAge: 40, retirementAge: 40, currentBalance: .zero, annualSalary: 1, contributionBps: 0)).failureValue?.field == "retirementAge")
    }
}

@Suite("Planning: health score and what-if models")
struct HealthAndWhatIfTests {
    @Test func healthScoreFollowsTheDocumentedRules() {
        let inputs = HealthScore.Inputs(cash: 9_000_00, averageMonthlySpending: 3_000_00, averageMonthlyIncome: 4_000_00, averageMonthlyNet: 400_00,
                                        averageMonthlyDebtPayments: 400_00, monthlyNets: [100_00, -50_00, 400_00, 300_00],
                                        holdingValues: [500_00, 500_00, 500_00, 500_00], goalProgressBps: [5_000, 10_000])
        let result = HealthScore.evaluate(inputs)
        func score(_ id: HealthScore.FactorId) -> Int? { result.factors.first { $0.id == id }?.score }
        #expect(score(.emergencySavings) == 50)    // 3 months of 6
        #expect(score(.savingsRate) == 50)         // 10% of 20%
        #expect(score(.debtLoad) == 100)           // 10% of income
        #expect(score(.cashFlowStability) == 75)
        #expect(score(.diversification) == 100)    // largest is 25%
        #expect(score(.goalProgress) == 75)
        #expect(result.score == 71)   // (25×50 + 20×50 + 20×100 + 15×75 + 10×100 + 10×75) ÷ 100 = 71.25
        #expect(result.band == "Steady")
    }

    @Test func healthScoreLeavesOutWhatItCantMeasure() {
        let empty = HealthScore.evaluate(.init(cash: .zero, averageMonthlySpending: .zero, averageMonthlyIncome: .zero, averageMonthlyNet: .zero,
                                               averageMonthlyDebtPayments: .zero, monthlyNets: [], holdingValues: [], goalProgressBps: []))
        #expect(empty.score == nil && empty.band == "Not enough activity yet")
        #expect(empty.factors.allSatisfy { $0.score == nil })
    }

    @Test func simpleProjectionAddsUp() throws {
        var a = WhatIf.Assumptions(currentAge: 30, retirementAge: 65, years: 2, incomeMode: .takeHome, monthlyTakeHome: 4_000_00, salaryGrowthBps: 0,
                                   retirementContributionBps: 0, matchRateBps: 0, matchCapBps: 0, monthlyLivingExpenses: 2_000_00, monthlyHousing: 1_000_00,
                                   monthlyInvesting: 500_00, startingCash: 1_000_00, cashYieldBps: 0, investmentReturnBps: 0, inflationBps: 0, spreadBps: 0)
        let result = try WhatIf.project(a).get()
        #expect(result.rows.count == 2)
        #expect(result.rows[0].cash == Cents(1_000_00 + 12 * 500_00))
        #expect(result.rows[1].investments == Cents(24 * 500_00))
        #expect(result.finalNetWorth == Cents(1_000_00 + 24 * 1_000_00))
        #expect(result.firstYearMonthlyCashFlow == 500_00 && result.debtFreeMonth == 0 && result.shortfallMonths == 0)

        a.debts = [DebtPayoff.Debt(id: "car", name: "Car", balance: 5_000_00, aprBps: 0, minimumPayment: 250_00)]
        let withDebt = try WhatIf.project(a).get()
        #expect(withDebt.debtFreeMonth == 20)
        #expect(withDebt.rows.last!.debt == .zero)
    }

    @Test func grossSalaryUsesPayrollAndCasesAreOrdered() throws {
        let result = try WhatIf.project(WhatIf.Assumptions()).get()
        let payroll = try Payroll.estimate(.init(grossAnnual: 60_000_00, payFrequency: .monthly, pretaxRetirementBps: 600, matchRateBps: 5_000, matchCapBps: 600)).get()
        #expect(result.rows[0].takeHome == payroll.netAnnual)
        #expect(result.cases[.pessimistic]! <= result.cases[.baseline]! && result.cases[.baseline]! <= result.cases[.optimistic]!)
    }

    @Test func overspendingShowsShortfalls() throws {
        let a = WhatIf.Assumptions(years: 1, incomeMode: .takeHome, monthlyTakeHome: 1_000_00, monthlyLivingExpenses: 2_000_00, monthlyHousing: .zero,
                                   monthlyInvesting: .zero, startingCash: .zero)
        let result = try WhatIf.project(a).get()
        #expect(result.shortfallMonths == 12 && result.finalNetWorth < .zero)
        #expect(WhatIf.validate(WhatIf.Assumptions(currentAge: 10)) != nil)
    }
}

@Suite("Scenarios")
struct ScenarioTests {
    /// Every path through every scenario, so no choice combination crashes or breaks the books.
    static func paths(_ steps: [ScenarioEngine.Step]) -> [[String]] {
        steps.reduce([[]]) { partial, step in partial.flatMap { prefix in step.options.map { prefix + [$0.id] } } }
    }

    @Test func libraryHasTheTenScenariosWithUniqueIds() {
        #expect(ScenarioLibrary.all.count == 10)
        #expect(Set(ScenarioLibrary.all.map(\.id)).count == 10)
        for d in ScenarioLibrary.all {
            #expect(!d.steps.isEmpty && !d.criteria.isEmpty && !d.objectives.isEmpty, "\(d.id)")
            for step in d.steps { #expect(Set(step.options.map(\.id)).count == step.options.count, "\(d.id)/\(step.id)") }
        }
    }

    @Test func everyPathCompletesReplaysAndIsDeterministic() throws {
        for d in ScenarioLibrary.all {
            for path in Self.paths(d.steps) {
                var run = ScenarioEngine.start(d, id: "r", today: "2026-12-01")
                for option in path { run = try ScenarioEngine.choose(run, optionId: option, in: d, today: "2026-12-02").get() }
                #expect(run.status == .completed, "\(d.id) \(path)")
                let replayed = try ScenarioEngine.replay(run, in: d).get()
                #expect(replayed.state == run.state, "\(d.id) \(path) replays to the same state")
                let s = run.state
                #expect(s.netWorth == s.cash + s.savings + s.investments + s.retirement + s.assetValue - s.totalDebt)
                #expect(s.debts.allSatisfy { $0.balance >= .zero })
                let evaluation = ScenarioEngine.evaluate(run, in: d)
                #expect(evaluation.total == d.criteria.count)
            }
        }
    }

    @Test func choicesChangeOutcomes() throws {
        let d = try #require(ScenarioLibrary.definition("paying-off-debt"))
        func play(_ path: [String]) throws -> ScenarioEngine.ScenarioState {
            var run = ScenarioEngine.start(d, id: "r", today: "2026-12-01")
            for option in path { run = try ScenarioEngine.choose(run, optionId: option, in: d, today: "2026-12-01").get() }
            return run.state
        }
        let minimum = try play(["minimum", "save"])
        let avalanche = try play(["avalanche", "save"])
        #expect(avalanche.interestPaid < minimum.interestPaid)
        #expect(avalanche.totalDebt < minimum.totalDebt)
    }

    @Test func finishedRunsRefuseMoreChoicesAndUnknownOptionsAreRefused() throws {
        let d = try #require(ScenarioLibrary.definition("unexpected-expense"))
        let run = ScenarioEngine.start(d, id: "r", today: "2026-12-01")
        #expect(ScenarioEngine.choose(run, optionId: "nope", in: d, today: "2026-12-01").failureValue?.code == .notFound)
        var done = run
        for step in d.steps { done = try ScenarioEngine.choose(done, optionId: step.options[0].id, in: d, today: "2026-12-01").get() }
        #expect(ScenarioEngine.choose(done, optionId: d.steps[0].options[0].id, in: d, today: "2026-12-01").failureValue?.code == .invalidState)
    }

    @Test func insuranceChoiceDecidesTheLoss() throws {
        let d = try #require(ScenarioLibrary.definition("first-apartment"))
        func cash(_ insurance: String) throws -> Cents {
            var run = ScenarioEngine.start(d, id: "r", today: "2026-12-01")
            run = try ScenarioEngine.choose(run, optionId: "middle", in: d, today: "2026-12-01").get()
            run = try ScenarioEngine.choose(run, optionId: insurance, in: d, today: "2026-12-01").get()
            let before = run.state.cash
            run = try ScenarioEngine.choose(run, optionId: "claim", in: d, today: "2026-12-01").get()
            return before - run.state.cash
        }
        #expect(try cash("insure") == 120_00)
        #expect(try cash("skip") == 1_200_00)
    }
}

@Suite("Planning: certificates of deposit")
struct DepositTests {
    @Test func wholeYearsAreExactAndPartYearsRoundOnce() throws {
        // $10,000 at 4.00% APY for 24 months: 10,000 × 1.04² = 10,816.00
        let r = try Deposits.cd(.init(principal: 1_000_000, apyBps: 400, termMonths: 24, savingsApyBps: 100)).get()
        #expect(r.maturityValue == Cents(1_081_600) && r.interest == Cents(81_600))
        // 1% savings for two years: 10,000 × 1.01² = 10,201.00
        #expect(r.savingsValue == Cents(1_020_100))
        // Six months at 4% APY: 10,000 × 1.04^0.5 = 10,198.04
        #expect(Deposits.value(1_000_000, apyBps: 400, months: 6) == Cents(1_019_804))
    }

    @Test func anEarlyWithdrawalCanCostPrincipal() throws {
        // Out after 2 months with a 6-month penalty: balance 10,065.58, penalty 198.04.
        let r = try Deposits.cd(.init(principal: 1_000_000, apyBps: 400, termMonths: 12, penaltyMonths: 6, withdrawAfterMonths: 2)).get()
        let early = try #require(r.early)
        #expect(early.balance == Deposits.value(1_000_000, apyBps: 400, months: 2))
        #expect(early.penalty == Cents(19_804))
        #expect(early.received == early.balance - early.penalty)
        #expect(early.gainOverPrincipal < .zero)
    }

    @Test func inputsAreChecked() {
        #expect(Deposits.cd(.init(principal: 100_000, apyBps: 400, termMonths: 0)).failureValue?.field == "termMonths")
        #expect(Deposits.cd(.init(principal: 100_000, apyBps: 400, termMonths: 12, withdrawAfterMonths: 12)).failureValue?.field == "withdrawAfterMonths")
        #expect(Deposits.cd(.init(principal: -1, apyBps: 400, termMonths: 12)).failureValue?.field == "principal")
    }
}
