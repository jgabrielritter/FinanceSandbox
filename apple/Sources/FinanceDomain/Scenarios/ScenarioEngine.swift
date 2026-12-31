import Foundation

/// Guided life scenarios: a starting financial situation, a few decisions, consequences calculated by
/// the shared planning services, and an evaluation against stated criteria.
///
/// Isolation: a scenario runs on its own `ScenarioState`, a value copied from the scenario's
/// definition. It never reads or writes the learner's ledger, so starting, leaving, restarting or
/// deleting a scenario can't change the sandbox. Determinism: every effect is plain arithmetic on the
/// state (loans through `Amortization`, debts through `DebtPayoff.step`, growth through `Growth`,
/// pay through `Payroll`), so the same choices always give the same result. Market moves inside a
/// scenario are illustrative assumptions written into the scenario, never historical data.
public enum ScenarioEngine {
    public static let engineVersion = 1

    // MARK: - State

    public struct Expense: Codable, Hashable, Sendable, Identifiable {
        public var id: String
        public var name: String
        public var monthly: Cents
        public init(id: String, name: String, monthly: Cents) {
            self.id = id
            self.name = name
            self.monthly = monthly
        }
    }

    public struct Asset: Codable, Hashable, Sendable, Identifiable {
        public var id: String
        public var name: String
        public var value: Cents
        /// Yearly change in value (negative for a car that depreciates).
        public var annualChangeBps: BasisPoints
        public init(id: String, name: String, value: Cents, annualChangeBps: BasisPoints) {
            self.id = id
            self.name = name
            self.value = value
            self.annualChangeBps = annualChangeBps
        }
    }

    public struct ScenarioState: Codable, Hashable, Sendable {
        public var month: Int
        public var cash: Cents
        public var savings: Cents
        public var investments: Cents
        public var retirement: Cents
        public var monthlyTakeHome: Cents
        /// Monthly retirement contributions (yours plus any match), taken before take-home.
        public var monthlyRetirementContribution: Cents
        public var monthlyInvesting: Cents
        public var monthlySavingsTransfer: Cents
        public var expenses: [Expense]
        public var debts: [DebtPayoff.Debt]
        public var extraDebtPayment: Cents
        public var debtStrategy: DebtStrategy
        public var assets: [Asset]
        public var interestPaid: Cents
        /// Months in which spending couldn't be covered from cash or savings.
        public var shortfallMonths: Int
        public var businessRevenue: Cents
        public var businessCosts: Cents

        public init(month: Int = 0, cash: Cents, savings: Cents = .zero, investments: Cents = .zero, retirement: Cents = .zero,
                    monthlyTakeHome: Cents = .zero, monthlyRetirementContribution: Cents = .zero, monthlyInvesting: Cents = .zero,
                    monthlySavingsTransfer: Cents = .zero, expenses: [Expense] = [], debts: [DebtPayoff.Debt] = [], extraDebtPayment: Cents = .zero,
                    debtStrategy: DebtStrategy = .avalanche, assets: [Asset] = [], interestPaid: Cents = .zero, shortfallMonths: Int = 0,
                    businessRevenue: Cents = .zero, businessCosts: Cents = .zero) {
            self.month = month
            self.cash = cash
            self.savings = savings
            self.investments = investments
            self.retirement = retirement
            self.monthlyTakeHome = monthlyTakeHome
            self.monthlyRetirementContribution = monthlyRetirementContribution
            self.monthlyInvesting = monthlyInvesting
            self.monthlySavingsTransfer = monthlySavingsTransfer
            self.expenses = expenses
            self.debts = debts
            self.extraDebtPayment = extraDebtPayment
            self.debtStrategy = debtStrategy
            self.assets = assets
            self.interestPaid = interestPaid
            self.shortfallMonths = shortfallMonths
            self.businessRevenue = businessRevenue
            self.businessCosts = businessCosts
        }

        public var monthlySpending: Cents { expenses.reduce(Cents.zero) { $0 + $1.monthly } }
        public var totalDebt: Cents { debts.reduce(Cents.zero) { $0 + $1.balance } }
        public var assetValue: Cents { assets.reduce(Cents.zero) { $0 + $1.value } }
        public var totalAssets: Cents { cash + savings + investments + retirement + assetValue }
        public var netWorth: Cents { totalAssets - totalDebt }
        public var monthlyDebtMinimums: Cents { debts.filter { $0.balance > .zero }.reduce(Cents.zero) { $0 + $1.minimumPayment } }
        /// Take-home + business profit − spending − debt minimums − investing − savings transfers.
        public var monthlyCashFlow: Cents {
            monthlyTakeHome + businessRevenue - businessCosts - monthlySpending - monthlyDebtMinimums - extraDebtPayment - monthlyInvesting - monthlySavingsTransfer
        }
        /// Months of spending covered by cash and savings.
        public var emergencyMonths: Double {
            monthlySpending > .zero ? Double((cash + savings).rawValue) / Double(monthlySpending.rawValue) : 0
        }
    }

    public enum DebtStrategy: String, Codable, Sendable, Hashable { case avalanche, snowball }

    /// The market and interest assumptions a scenario states up front.
    public struct Assumptions: Codable, Hashable, Sendable {
        public var investmentReturnBps: BasisPoints
        public var savingsApyBps: BasisPoints
        public init(investmentReturnBps: BasisPoints = 600, savingsApyBps: BasisPoints = 300) {
            self.investmentReturnBps = investmentReturnBps
            self.savingsApyBps = savingsApyBps
        }
    }

    // MARK: - Effects

    public enum Effect: Codable, Hashable, Sendable {
        /// One-time change to cash (negative for a cost).
        case cash(Cents)
        /// Moves money from cash to savings (negative moves it back).
        case toSavings(Cents)
        /// Sets take-home pay and retirement contributions from a gross salary through `Payroll`.
        case salary(gross: Cents, pretaxRetirementBps: BasisPoints, matchRateBps: BasisPoints, matchCapBps: BasisPoints)
        case takeHome(Cents)
        case setExpense(Expense)
        case removeExpense(String)
        /// A new installment loan; its minimum is the `Amortization` level payment.
        case loan(id: String, name: String, principal: Cents, aprBps: BasisPoints, termMonths: Int)
        /// A new revolving balance (a credit card).
        case cardBalance(id: String, name: String, balance: Cents, aprBps: BasisPoints, minimum: Cents)
        case asset(Asset)
        case removeAsset(String)
        /// Moves cash into investments.
        case invest(Cents)
        /// Sells a share of investments into cash (10,000 = all).
        case sellInvestments(bps: BasisPoints)
        /// Investments and retirement change by this much at once (an illustrative market move).
        case marketMove(bps: BasisPoints)
        case monthlyInvesting(Cents)
        case monthlySavingsTransfer(Cents)
        case extraDebtPayment(Cents)
        case debtStrategy(DebtStrategy)
        case business(revenue: Cents, costs: Cents)
        /// Pays down a debt from cash, never below zero.
        case payDebt(id: String, amount: Cents)
        /// A loss paid in full, or only the deductible when the state has the named insurance expense.
        case insuredLoss(insuranceExpenseId: String, loss: Cents, deductible: Cents)
        /// Lets time pass month by month.
        case advance(months: Int)
    }

    // MARK: - Definitions

    public struct Option: Codable, Hashable, Sendable, Identifiable {
        public var id: String
        public var label: String
        public var detail: String
        public var effects: [Effect]
        /// The educational explanation shown after choosing.
        public var explanation: String
        public init(id: String, label: String, detail: String, effects: [Effect], explanation: String) {
            self.id = id
            self.label = label
            self.detail = detail
            self.effects = effects
            self.explanation = explanation
        }
    }

    public struct Step: Codable, Hashable, Sendable, Identifiable {
        public var id: String
        public var title: String
        /// What happens before the decision (applied when the step is reached).
        public var event: String?
        public var eventEffects: [Effect]
        public var prompt: String
        public var options: [Option]
        public init(id: String, title: String, event: String? = nil, eventEffects: [Effect] = [], prompt: String, options: [Option]) {
            self.id = id
            self.title = title
            self.event = event
            self.eventEffects = eventEffects
            self.prompt = prompt
            self.options = options
        }
    }

    public enum Measure: Codable, Hashable, Sendable {
        case netWorthAtLeast(Cents)
        case cashAndSavingsAtLeast(Cents)
        case emergencyMonthsAtLeast(Int)
        case debtAtMost(Cents)
        case interestAtMost(Cents)
        case noShortfalls
        case retirementAtLeast(Cents)
        case monthlyCashFlowAtLeast(Cents)
        case investmentsAtLeast(Cents)
    }

    public struct Criterion: Codable, Hashable, Sendable, Identifiable {
        public var id: String
        public var label: String
        public var measure: Measure
        public var explanation: String
        public init(id: String, label: String, measure: Measure, explanation: String) {
            self.id = id
            self.label = label
            self.measure = measure
            self.explanation = explanation
        }
    }

    public enum Difficulty: String, Codable, Sendable, Hashable, CaseIterable { case beginner, intermediate, advanced }

    public struct Definition: Hashable, Sendable, Identifiable {
        public var id: String
        public var title: String
        public var summary: String
        public var difficulty: Difficulty
        public var teaches: [String]
        public var objectives: [String]
        public var assumptions: Assumptions
        public var start: ScenarioState
        public var steps: [Step]
        public var criteria: [Criterion]
        /// Learning-catalog lesson ids related to the scenario, when any.
        public var relatedLessonIds: [String]
        /// Planning tools that explain the maths behind the scenario.
        public var relatedTools: [String]
        public var symbol: String
    }

    // MARK: - Runs

    public enum Status: String, Codable, Sendable, Hashable { case inProgress = "in_progress", completed }

    public struct Choice: Codable, Hashable, Sendable {
        public var stepId: String
        public var optionId: String
    }

    /// A saved play-through. Rebuilt from the definition and the choices, so it is reproducible.
    public struct Run: Codable, Hashable, Sendable, Identifiable {
        public var id: String
        public var scenarioId: String
        public var engineVersion: Int
        public var choices: [Choice]
        public var status: Status
        public var startedOn: SimDate
        public var completedOn: SimDate?
        /// The state after the choices so far (recomputed on load; kept for quick listing).
        public var state: ScenarioState
        public var stepIndex: Int { choices.count }
    }

    public struct CriterionResult: Hashable, Sendable, Identifiable {
        public var id: String { criterion.id }
        public var criterion: Criterion
        public var met: Bool
        public var actual: String
    }

    public struct Evaluation: Hashable, Sendable {
        public var results: [CriterionResult]
        public var met: Int
        public var total: Int
        public var scorePercent: Int { total == 0 ? 0 : met * 100 / total }
        public var summary: String
    }

    // MARK: - Engine

    public static func start(_ definition: Definition, id: String, today: SimDate) -> Run {
        var state = definition.start
        if let first = definition.steps.first { state = apply(first.eventEffects, to: state, assumptions: definition.assumptions) }
        return Run(id: id, scenarioId: definition.id, engineVersion: engineVersion, choices: [], status: definition.steps.isEmpty ? .completed : .inProgress,
                   startedOn: today, completedOn: nil, state: state)
    }

    /// Applies a choice for the current step, then the next step's event.
    public static func choose(_ run: Run, optionId: String, in definition: Definition, today: SimDate) -> DomainResult<Run> {
        guard run.status == .inProgress, run.stepIndex < definition.steps.count else { return fail(.invalidState, "This scenario is already finished") }
        let step = definition.steps[run.stepIndex]
        guard let option = step.options.first(where: { $0.id == optionId }) else { return fail(.notFound, "That choice isn’t available", field: "option") }
        var next = run
        next.state = apply(option.effects, to: run.state, assumptions: definition.assumptions)
        next.choices.append(Choice(stepId: step.id, optionId: option.id))
        if next.stepIndex < definition.steps.count {
            next.state = apply(definition.steps[next.stepIndex].eventEffects, to: next.state, assumptions: definition.assumptions)
        } else {
            next.status = .completed
            next.completedOn = today
        }
        return .success(next)
    }

    /// Recomputes a run from its definition and choices (used when loading a save, so stored state can't drift).
    public static func replay(_ run: Run, in definition: Definition) -> DomainResult<Run> {
        var rebuilt = start(definition, id: run.id, today: run.startedOn)
        for choice in run.choices {
            switch choose(rebuilt, optionId: choice.optionId, in: definition, today: run.completedOn ?? run.startedOn) {
            case .failure(let error): return .failure(error)
            case .success(let next): rebuilt = next
            }
        }
        return .success(rebuilt)
    }

    public static func apply(_ effects: [Effect], to state: ScenarioState, assumptions: Assumptions) -> ScenarioState {
        var s = state
        for effect in effects {
            switch effect {
            case .cash(let amount): s.cash += amount
            case .toSavings(let amount): s.cash -= amount; s.savings += amount
            case .salary(let gross, let pretax, let rate, let cap):
                let input = Payroll.Input(grossAnnual: gross, payFrequency: .monthly, pretaxRetirementBps: pretax, matchRateBps: rate, matchCapBps: cap)
                if let estimate = try? Payroll.estimate(input).get() {
                    s.monthlyTakeHome = estimate.netMonthly
                    s.monthlyRetirementContribution = MoneyMath.applyRatio(estimate.employeeRetirement + estimate.employerMatch, 1, 12)
                }
            case .takeHome(let amount): s.monthlyTakeHome = amount
            case .setExpense(let expense):
                if let index = s.expenses.firstIndex(where: { $0.id == expense.id }) { s.expenses[index] = expense } else { s.expenses.append(expense) }
            case .removeExpense(let id): s.expenses.removeAll { $0.id == id }
            case .loan(let id, let name, let principal, let apr, let term):
                s.debts.append(DebtPayoff.Debt(id: id, name: name, balance: principal, aprBps: apr,
                                               minimumPayment: Amortization.levelPayment(principal: principal, aprBps: apr, termMonths: term)))
            case .cardBalance(let id, let name, let balance, let apr, let minimum):
                if let index = s.debts.firstIndex(where: { $0.id == id }) { s.debts[index].balance = max(.zero, s.debts[index].balance + balance) } else {
                    s.debts.append(DebtPayoff.Debt(id: id, name: name, balance: balance, aprBps: apr, minimumPayment: minimum))
                }
            case .asset(let asset):
                if let index = s.assets.firstIndex(where: { $0.id == asset.id }) { s.assets[index] = asset } else { s.assets.append(asset) }
            case .removeAsset(let id): s.assets.removeAll { $0.id == id }
            case .invest(let amount): s.cash -= amount; s.investments += amount
            case .sellInvestments(let bps):
                let sold = PlanningMath.percent(s.investments, min(10_000, max(0, bps)))
                s.investments -= sold
                s.cash += sold
            case .marketMove(let bps):
                let rate = Decimal(bps) / 10_000
                s.investments = PlanningMath.grow(s.investments, rate: rate)
                s.retirement = PlanningMath.grow(s.retirement, rate: rate)
            case .monthlyInvesting(let amount): s.monthlyInvesting = amount
            case .monthlySavingsTransfer(let amount): s.monthlySavingsTransfer = amount
            case .extraDebtPayment(let amount): s.extraDebtPayment = amount
            case .debtStrategy(let strategy): s.debtStrategy = strategy
            case .business(let revenue, let costs): s.businessRevenue = revenue; s.businessCosts = costs
            case .payDebt(let id, let amount):
                if let index = s.debts.firstIndex(where: { $0.id == id }) {
                    let paid = min(max(.zero, amount), s.debts[index].balance)
                    s.debts[index].balance -= paid
                    s.cash -= paid
                }
            case .insuredLoss(let id, let loss, let deductible):
                s.cash -= s.expenses.contains(where: { $0.id == id }) ? min(loss, deductible) : loss
            case .advance(let months): for _ in 0..<max(0, min(months, 600)) { s = advanceMonth(s, assumptions: assumptions) }
            }
        }
        return s
    }

    /// One month: pay in, spending and debts out, transfers, then growth. A gap is covered from savings;
    /// what savings can't cover is a shortfall (cash goes negative to show it).
    static func advanceMonth(_ state: ScenarioState, assumptions: Assumptions) -> ScenarioState {
        var s = state
        s.month += 1
        s.cash += s.monthlyTakeHome + s.businessRevenue - s.businessCosts - s.monthlySpending
        if !s.debts.isEmpty {
            var balances = Dictionary(uniqueKeysWithValues: s.debts.map { ($0.id, $0.balance) })
            let order = DebtPayoff.order(s.debts, s.debtStrategy == .avalanche ? .avalanche : .snowball)
            let budget = s.debts.reduce(Cents.zero) { $0 + $1.minimumPayment } + s.extraDebtPayment
            let step = DebtPayoff.step(&balances, debts: s.debts, order: order, budget: budget, rollover: true)
            s.cash -= step.paid
            s.interestPaid += step.interest
            for index in s.debts.indices { s.debts[index].balance = balances[s.debts[index].id] ?? .zero }
        }
        let investing = min(s.monthlyInvesting, max(.zero, s.cash))
        s.cash -= investing
        let transfer = min(s.monthlySavingsTransfer, max(.zero, s.cash))
        s.cash -= transfer
        s.savings = PlanningMath.grow(s.savings, rate: PlanningMath.periodicRate(assumptions.savingsApyBps, periodsPerYear: 12)) + transfer
        s.investments = Growth.monthStep(s.investments, annualRateBps: assumptions.investmentReturnBps, contribution: investing)
        s.retirement = Growth.monthStep(s.retirement, annualRateBps: assumptions.investmentReturnBps, contribution: s.monthlyRetirementContribution)
        for index in s.assets.indices {
            s.assets[index].value = PlanningMath.grow(s.assets[index].value, rate: PlanningMath.periodicRate(s.assets[index].annualChangeBps, periodsPerYear: 12))
        }
        if s.cash < .zero {
            let fromSavings = min(s.savings, -s.cash)
            s.savings -= fromSavings
            s.cash += fromSavings
            if s.cash < .zero { s.shortfallMonths += 1 }
        }
        return s
    }

    public static func evaluate(_ run: Run, in definition: Definition) -> Evaluation {
        let s = run.state
        let results = definition.criteria.map { criterion -> CriterionResult in
            switch criterion.measure {
            case .netWorthAtLeast(let x): return CriterionResult(criterion: criterion, met: s.netWorth >= x, actual: "Net worth \(MoneyFormat.string(s.netWorth))")
            case .cashAndSavingsAtLeast(let x): return CriterionResult(criterion: criterion, met: s.cash + s.savings >= x, actual: "Cash and savings \(MoneyFormat.string(s.cash + s.savings))")
            case .emergencyMonthsAtLeast(let n): return CriterionResult(criterion: criterion, met: s.emergencyMonths >= Double(n), actual: "\(JS.toFixed(s.emergencyMonths, 1)) months of spending saved")
            case .debtAtMost(let x): return CriterionResult(criterion: criterion, met: s.totalDebt <= x, actual: "Debt \(MoneyFormat.string(s.totalDebt))")
            case .interestAtMost(let x): return CriterionResult(criterion: criterion, met: s.interestPaid <= x, actual: "Interest paid \(MoneyFormat.string(s.interestPaid))")
            case .noShortfalls: return CriterionResult(criterion: criterion, met: s.shortfallMonths == 0, actual: s.shortfallMonths == 0 ? "Every bill was covered" : "\(s.shortfallMonths) months fell short")
            case .retirementAtLeast(let x): return CriterionResult(criterion: criterion, met: s.retirement >= x, actual: "Retirement \(MoneyFormat.string(s.retirement))")
            case .monthlyCashFlowAtLeast(let x): return CriterionResult(criterion: criterion, met: s.monthlyCashFlow >= x, actual: "Monthly cash flow \(MoneyFormat.string(s.monthlyCashFlow))")
            case .investmentsAtLeast(let x): return CriterionResult(criterion: criterion, met: s.investments >= x, actual: "Investments \(MoneyFormat.string(s.investments))")
            }
        }
        let met = results.filter(\.met).count
        let summary: String
        switch (met, results.count) {
        case let (m, t) where m == t: summary = "You met every objective."
        case (0, _): summary = "None of the objectives were met this time. Try again and compare."
        default: summary = "You met \(met) of \(results.count) objectives."
        }
        return Evaluation(results: results, met: met, total: results.count, summary: summary)
    }
}
