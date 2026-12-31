import SwiftUI
import FinanceDomain
import FinancePersistence
import FinancePresentation

/// Financial Tools: every calculator, plus what-if models. Each tool calls one FinanceDomain service;
/// none does its own maths.
struct ToolsView: View {
    @Environment(AppModel.self) private var model

    var body: some View {
        List {
            Section {
                NavigationLink { WhatIfListView() } label: {
                    ToolRow(title: "What-if models", summary: "Compare possible futures side by side without changing your simulation.", symbol: "square.split.2x1", used: !model.planning.whatIfModels.isEmpty)
                }
                .accessibilityIdentifier("tools.whatIf")
            }
            Section("Calculators") {
                ForEach(ToolCatalog.all) { tool in
                    NavigationLink { ToolDestination(toolId: tool.id) } label: {
                        ToolRow(title: tool.title, summary: tool.summary, symbol: tool.symbol, used: model.planning.toolsUsed[tool.id] != nil)
                    }
                    .accessibilityIdentifier("tools.\(tool.id)")
                }
            }
            Section {
                Text("Calculations use the same engine as the rest of the app. Projections depend on the assumptions you enter and are shown as projections, never as guarantees.")
                    .font(AppFont.caption).foregroundStyle(Palette.textSecondary)
            }
        }
        .themedList()
        .navigationTitle("Financial Tools")
    }
}

struct ToolRow: View {
    let title: String
    let summary: String
    let symbol: String
    var used = false

    var body: some View {
        HStack(spacing: Spacing.m) {
            IconBadge(symbol: symbol)
            VStack(alignment: .leading, spacing: Spacing.xxs) {
                Text(title).font(AppFont.headline)
                Text(summary).font(AppFont.caption).foregroundStyle(Palette.textSecondary)
            }
            if used {
                Spacer(minLength: Spacing.s)
                Image(systemName: "checkmark.circle").foregroundStyle(Palette.textSecondary).accessibilityLabel("Used")
            }
        }
        .padding(.vertical, Spacing.xxs)
        .accessibilityElement(children: .combine)
    }
}

/// Routes a tool id to its screen.
struct ToolDestination: View {
    let toolId: String

    var body: some View {
        switch toolId {
        case "compound": CompoundInterestTool()
        case "retirement": RetirementTool()
        case "mortgage": MortgageTool()
        case "loan": LoanTool()
        case "debtPayoff": DebtPayoffTool()
        case "budget": BudgetTool()
        case "savingsGoal": SavingsGoalTool()
        case "investmentReturn": InvestmentReturnTool()
        case "dividend": DividendTool()
        case "paycheck": PaycheckTool()
        case "netWorth": NetWorthTool()
        case "inflation": InflationTool()
        case "cd": CDTool()
        case "history": MarketHistoryTool()
        default: ContentUnavailableView("Tool not found", systemImage: "questionmark.circle")
        }
    }
}

/// Records the first successful calculation after the learner edits an input (not on merely opening).
private struct RecordsToolUse: ViewModifier {
    @Environment(AppModel.self) private var model
    let toolId: String
    let inputs: [String]
    let valid: Bool

    func body(content: Content) -> some View {
        content.onChange(of: inputs) { if valid { model.recordToolUse(toolId) } }
    }
}

extension View {
    func recordsToolUse(_ toolId: String, inputs: [String], valid: Bool) -> some View {
        modifier(RecordsToolUse(toolId: toolId, inputs: inputs, valid: valid))
    }
}

/// The results part of a tool's form: the figures, or the reason they can't be calculated.
struct ToolResults<Value, Content: View>: View {
    let result: DomainResult<Value>?
    @ViewBuilder let content: (Value) -> Content

    var body: some View {
        switch result {
        case nil:
            Section("Results") { Text("Fill in every field to see results.").foregroundStyle(Palette.textSecondary) }
        case .failure(let error)?:
            Section("Results") { PlanningErrorView(error: error) }
        case .success(let value)?:
            content(value)
        }
    }
}

private func frequencyPicker(_ title: String, selection: Binding<Frequency>, options: [Frequency]) -> some View {
    Picker(title, selection: selection) {
        ForEach(options, id: \.self) { Text($0.label).tag($0) }
    }
}

// MARK: - Compound interest

struct CompoundInterestTool: View {
    @State private var initial = "1000"
    @State private var contribution = "200"
    @State private var contributionFrequency = Frequency.monthly
    @State private var rate = "6"
    @State private var years = "20"
    @State private var compounding = Frequency.monthly
    @State private var timing = Growth.Timing.end

    private var result: DomainResult<Growth.CompoundResult>? {
        guard let i = PlanningInput.cents(initial), let c = PlanningInput.cents(contribution), let r = PlanningInput.bps(rate),
              let y = PlanningInput.integer(years, in: 1...100) else { return nil }
        return Growth.compound(.init(initial: i, contribution: c, contributionFrequency: contributionFrequency, annualRateBps: r, years: y, compounding: compounding, timing: timing))
    }

    var body: some View {
        Form {
            Section("Inputs") {
                AmountField(label: "Starting amount", text: $initial)
                AmountField(label: "Contribution", text: $contribution)
                frequencyPicker("Contribution frequency", selection: $contributionFrequency, options: [.weekly, .biweekly, .monthly, .quarterly, .annually])
                RateField(label: "Yearly return or interest", text: $rate, hint: "An assumption. Savings accounts pay a stated rate; investments vary.")
                WholeNumberField(label: "Years", text: $years, range: 1...100)
                frequencyPicker("Compounding", selection: $compounding, options: [.daily, .monthly, .quarterly, .annually])
                Picker("Contributions arrive", selection: $timing) {
                    Text("End of each period").tag(Growth.Timing.end)
                    Text("Start of each period").tag(Growth.Timing.beginning)
                }
            }
            ToolResults(result: result) { r in
                Section("Results") {
                    ResultRow(label: "Ending balance", amount: r.endingBalance)
                    ResultRow(label: "Total contributed", amount: r.totalContributions, detail: "Starting amount plus every contribution")
                    ResultRow(label: "Growth", amount: r.totalGrowth, style: .signed)
                }
                Section("Year by year") {
                    YearChart(points: r.rows.flatMap { [YearPoint(year: $0.year, amount: $0.balance, series: "Balance"), YearPoint(year: $0.year, amount: $0.contributed, series: "Contributed")] },
                              title: "Balance and contributions by year")
                    YearTable(rows: r.rows.map { ($0.year, [("Balance", $0.balance), ("Growth", $0.growth)]) })
                }
                Section {
                    AssumptionsNotice(kind: .projection, lines: ["\(rate)% a year, compounded \(compounding.label.lowercased()), every year the same. Balances are rounded to the cent each period."])
                    ExplainerDisclosure(title: "What is compound interest?", text: "Interest earned is added to the balance, so next period you earn interest on the interest too. The longer money stays invested, the more of the ending balance comes from growth rather than contributions.")
                }
            }
        }
        .navigationTitle("Compound interest")
        .recordsToolUse("compound", inputs: [initial, contribution, rate, years, contributionFrequency.rawValue, compounding.rawValue, timing.rawValue], valid: result?.successValue != nil)
    }
}

/// A compact year table for a disclosure group.
struct YearTable: View {
    struct Entry: Hashable { let name: String; let amount: Cents }
    struct Row: Identifiable, Hashable { let year: Int; let entries: [Entry]; var id: Int { year } }
    let items: [Row]
    var label = "Year"
    @State private var expanded = false

    init(rows: [(Int, [(String, Cents)])], label: String = "Year") {
        items = rows.map { Row(year: $0.0, entries: $0.1.map { Entry(name: $0.0, amount: $0.1) }) }
        self.label = label
    }

    var body: some View {
        DisclosureGroup("Show every \(label.lowercased())", isExpanded: $expanded) {
            ForEach(items) { row in
                VStack(alignment: .leading, spacing: Spacing.xxs) {
                    Text("\(label) \(row.year)").font(AppFont.label)
                    ForEach(row.entries, id: \.name) { entry in
                        LabeledContent(entry.name) { MoneyText(amount: entry.amount, font: AppFont.smallNumber, sensitive: false) }
                            .font(AppFont.detail)
                    }
                }
                .accessibilityElement(children: .combine)
            }
        }
    }
}

// MARK: - Retirement

struct RetirementTool: View {
    @State private var age = "30"
    @State private var retireAt = "65"
    @State private var balance = "15000"
    @State private var salary = "65000"
    @State private var raise = "3"
    @State private var contribution = "8"
    @State private var matchRate = "50"
    @State private var matchCap = "6"
    @State private var returns = "6"
    @State private var inflation = "2.5"
    @State private var withdrawal = "4"

    private var result: DomainResult<Retirement.Result>? {
        guard let a = PlanningInput.integer(age, in: 14...100), let r = PlanningInput.integer(retireAt, in: 15...100),
              let b = PlanningInput.cents(balance), let s = PlanningInput.cents(salary), let g = PlanningInput.bps(raise),
              let c = PlanningInput.bps(contribution), let mr = PlanningInput.bps(matchRate), let mc = PlanningInput.bps(matchCap),
              let ret = PlanningInput.bps(returns), let inf = PlanningInput.bps(inflation), let w = PlanningInput.bps(withdrawal) else { return nil }
        return Retirement.project(.init(currentAge: a, retirementAge: r, currentBalance: b, annualSalary: s, salaryGrowthBps: g, contributionBps: c,
                                        matchRateBps: mr, matchCapBps: mc, annualReturnBps: ret, inflationBps: inf, withdrawalRateBps: w))
    }

    var body: some View {
        Form {
            Section("You") {
                WholeNumberField(label: "Current age", text: $age, range: 14...100)
                WholeNumberField(label: "Retirement age", text: $retireAt, range: 15...100)
                AmountField(label: "Saved for retirement now", text: $balance)
                AmountField(label: "Salary", text: $salary)
                RateField(label: "Yearly raise", text: $raise)
            }
            Section("Contributions") {
                RateField(label: "You contribute", text: $contribution, hint: "Share of salary")
                RateField(label: "Employer matches", text: $matchRate, hint: "50 means 50 cents per dollar you contribute")
                RateField(label: "Match applies up to", text: $matchCap, hint: "Share of salary the match covers")
            }
            Section("Assumptions") {
                RateField(label: "Yearly return", text: $returns)
                RateField(label: "Inflation", text: $inflation)
                RateField(label: "First-year withdrawal", text: $withdrawal, hint: "4% is a common rule of thumb, not a promise")
            }
            ToolResults(result: result) { r in
                Section("At retirement, in \(r.years) years") {
                    ResultRow(label: "Projected balance", amount: r.projectedBalance)
                    ResultRow(label: "In today’s dollars", amount: r.balanceInTodaysDollars, detail: "Adjusted for \(inflation)% inflation")
                    ResultRow(label: "You contribute", amount: r.employeeContributions)
                    ResultRow(label: "Employer adds", amount: r.employerContributions)
                    ResultRow(label: "Growth", amount: r.growth, style: .signed)
                    ResultRow(label: "First-year income", amount: r.firstYearIncome, detail: "\(MoneyFormat.string(r.firstYearIncomeInTodaysDollars, wholeDollars: true)) in today’s dollars")
                }
                Section("Different returns") {
                    ForEach(r.cases, id: \.label) { c in
                        ResultRow(label: "\(c.label.rawValue.capitalized), \(PlanningInput.percent(c.annualReturnBps, digits: 1)) a year", amount: c.balance,
                                  detail: "\(MoneyFormat.string(c.balanceInTodaysDollars, wholeDollars: true)) in today’s dollars")
                    }
                }
                Section("Year by year") {
                    YearChart(points: r.rows.flatMap { [YearPoint(year: $0.age, amount: $0.balance, series: "Balance"), YearPoint(year: $0.age, amount: $0.balanceInTodaysDollars, series: "In today’s dollars")] },
                              title: "Retirement balance by age", xLabel: "Age")
                }
                Section {
                    AssumptionsNotice(kind: .projection, lines: ["\(returns)% a year before retirement, \(inflation)% inflation, salary rising \(raise)% a year. Contributions arrive monthly. Taxes on withdrawals and contribution limits are not modelled."])
                    ExplainerDisclosure(title: "Why the match matters", text: "An employer match is money added only when you contribute. Contributing at least enough to get the full match is like an instant return on those dollars.")
                }
            }
        }
        .navigationTitle("Retirement")
        .recordsToolUse("retirement", inputs: [age, retireAt, balance, salary, raise, contribution, matchRate, matchCap, returns, inflation, withdrawal], valid: result?.successValue != nil)
    }
}

// MARK: - Mortgage

struct MortgageTool: View {
    @State private var price = "350000"
    @State private var down = "35000"
    @State private var rate = "6.5"
    @State private var years = "30"
    @State private var tax = "1.1"
    @State private var insurance = "1500"
    @State private var pmi = "0.5"
    @State private var closing = "10500"
    @State private var hoa = "0"
    @State private var extra = "0"

    private var result: DomainResult<Mortgage.Result>? {
        guard let p = PlanningInput.cents(price), let d = PlanningInput.cents(down), let r = PlanningInput.bps(rate),
              let y = PlanningInput.integer(years, in: 1...50), let t = PlanningInput.bps(tax), let i = PlanningInput.cents(insurance),
              let m = PlanningInput.bps(pmi), let c = PlanningInput.cents(closing), let h = PlanningInput.cents(hoa), let e = PlanningInput.cents(extra) else { return nil }
        return Mortgage.calculate(.init(price: p, downPayment: d, aprBps: r, termYears: y, propertyTaxRateBps: t, annualInsurance: i, pmiRateBps: m,
                                        closingCosts: c, monthlyHOA: h, extraMonthlyPrincipal: e))
    }

    var body: some View {
        Form {
            Section("Home and loan") {
                AmountField(label: "Price", text: $price)
                AmountField(label: "Down payment", text: $down)
                RateField(label: "Interest rate", text: $rate, hint: "Enter a rate you choose; this isn’t a market quote")
                WholeNumberField(label: "Term", text: $years, range: 1...50, unit: "years")
                AmountField(label: "Extra principal each month", text: $extra)
            }
            Section("Costs of owning") {
                RateField(label: "Property tax per year", text: $tax, hint: "Share of the price")
                AmountField(label: "Insurance per year", text: $insurance)
                RateField(label: "PMI per year", text: $pmi, hint: "Share of the loan; only with under 20% down")
                AmountField(label: "Closing costs", text: $closing)
                AmountField(label: "HOA dues per month", text: $hoa)
            }
            ToolResults(result: result) { r in
                Section("Monthly payment") {
                    ResultRow(label: "Principal and interest", amount: r.principalAndInterest)
                    ResultRow(label: "Property tax", amount: r.monthlyPropertyTax)
                    ResultRow(label: "Insurance", amount: r.monthlyInsurance)
                    if r.monthlyPMI > .zero { ResultRow(label: "PMI", amount: r.monthlyPMI, detail: "For about \(PlanningInput.duration(months: r.pmiMonths))") }
                    if r.monthlyHOA > .zero { ResultRow(label: "HOA", amount: r.monthlyHOA) }
                    ResultRow(label: "Total each month", amount: r.totalMonthlyPayment)
                }
                Section("Totals") {
                    ResultRow(label: "Loan amount", amount: r.loanAmount, detail: "\(PlanningInput.percent(r.downPaymentBps, digits: 1)) down")
                    ResultRow(label: "Cash to close", amount: r.cashToClose, detail: "Down payment plus closing costs")
                    ResultRow(label: "Total interest", amount: r.totalInterest)
                    if r.totalPMI > .zero { ResultRow(label: "Total PMI", amount: r.totalPMI) }
                    ResultRow(label: "Everything over the loan", amount: r.lifetimeCost, detail: "Cash to close, payments, PMI, tax, insurance and HOA")
                }
                AmortizationSection(rows: r.schedule)
                Section {
                    AssumptionsNotice(kind: .deterministic, lines: ["Fixed rate for the whole term. Taxes, insurance and HOA stay at today’s amounts. PMI ends when the balance reaches 78% of the price."])
                    ExplainerDisclosure(title: "What is amortization?", text: "Each payment covers that month’s interest first; the rest pays down principal. Early payments are mostly interest, later ones mostly principal. Extra principal payments shorten the loan and cut total interest.")
                }
            }
        }
        .navigationTitle("Mortgage")
        .recordsToolUse("mortgage", inputs: [price, down, rate, years, tax, insurance, pmi, closing, hoa, extra], valid: result?.successValue != nil)
    }
}

/// A yearly summary of an amortization schedule, with a chart of the remaining balance.
struct AmortizationSection: View {
    let rows: [Amortization.Row]
    var periodsPerYear = 12

    var body: some View {
        let years = stride(from: 0, to: rows.count, by: periodsPerYear).map { start -> (year: Int, interest: Cents, principal: Cents, balance: Cents) in
            let slice = rows[start..<min(rows.count, start + periodsPerYear)]
            return (start / periodsPerYear + 1, slice.reduce(Cents.zero) { $0 + $1.interest }, slice.reduce(Cents.zero) { $0 + $1.principal }, slice.last!.balance)
        }
        Section("Schedule") {
            YearChart(points: years.map { YearPoint(year: $0.year, amount: $0.balance, series: "Balance owed") }, title: "Loan balance by year")
            YearTable(rows: years.map { ($0.year, [("Interest paid", $0.interest), ("Principal paid", $0.principal), ("Balance", $0.balance)]) })
        }
    }
}

// MARK: - Loan

struct LoanTool: View {
    @State private var principal = "20000"
    @State private var rate = "7"
    @State private var months = "60"
    @State private var frequency = Frequency.monthly
    @State private var extra = "0"
    @State private var fees = "0"

    private var result: DomainResult<LoanPlanner.Result>? {
        guard let p = PlanningInput.cents(principal), let r = PlanningInput.bps(rate), let m = PlanningInput.integer(months, in: 1...600),
              let e = PlanningInput.cents(extra), let f = PlanningInput.cents(fees) else { return nil }
        return LoanPlanner.plan(.init(principal: p, aprBps: r, termMonths: m, frequency: frequency, extraPayment: e, upfrontFees: f))
    }

    var body: some View {
        Form {
            Section("Loan") {
                AmountField(label: "Amount borrowed", text: $principal)
                RateField(label: "APR", text: $rate)
                WholeNumberField(label: "Term", text: $months, range: 1...600, unit: "months")
                frequencyPicker("Payments", selection: $frequency, options: LoanPlanner.allowedFrequencies)
                AmountField(label: "Extra each payment", text: $extra)
                AmountField(label: "Upfront fees", text: $fees)
            }
            ToolResults(result: result) { r in
                Section("Results") {
                    ResultRow(label: "Scheduled payment", amount: r.scheduledPayment, detail: frequency.label)
                    TextResultRow(label: "Number of payments", value: "\(r.payments)")
                    ResultRow(label: "Total interest", amount: r.totalInterest)
                    ResultRow(label: "Total cost", amount: r.totalCost, detail: "Principal, interest and fees")
                    if r.interestSaved > .zero {
                        ResultRow(label: "Interest saved by paying extra", amount: r.interestSaved, detail: "\(r.paymentsSaved) fewer payments")
                    }
                }
                AmortizationSection(rows: r.schedule, periodsPerYear: r.periodsPerYear)
                Section {
                    AssumptionsNotice(kind: .deterministic, lines: ["Fixed APR; interest each period is the balance × APR ÷ \(r.periodsPerYear), rounded to the cent. The last payment absorbs rounding."])
                    ExplainerDisclosure(title: "How the term changes the cost", text: "A longer term lowers each payment but you pay interest for longer, so the total cost rises. A shorter term or extra payments do the opposite.")
                }
            }
        }
        .navigationTitle("Loan")
        .recordsToolUse("loan", inputs: [principal, rate, months, frequency.rawValue, extra, fees], valid: result?.successValue != nil)
    }
}

// MARK: - Debt payoff

struct DebtPayoffTool: View {
    struct Row: Identifiable, Hashable {
        let id: String
        var name: String
        var balance: String
        var rate: String
        var minimum: String
    }

    @State private var rows: [Row] = [
        Row(id: "d1", name: "Store card", balance: "900", rate: "26.99", minimum: "35"),
        Row(id: "d2", name: "Visa", balance: "5200", rate: "21.99", minimum: "130"),
        Row(id: "d3", name: "Personal loan", balance: "9000", rate: "11", minimum: "295"),
    ]
    @State private var budget = "800"
    @State private var nextId = 4

    private var debts: [DebtPayoff.Debt]? {
        var out: [DebtPayoff.Debt] = []
        for row in rows {
            guard let b = PlanningInput.cents(row.balance), let r = PlanningInput.bps(row.rate), let m = PlanningInput.cents(row.minimum) else { return nil }
            out.append(.init(id: row.id, name: row.name.isEmpty ? "Debt" : row.name, balance: b, aprBps: r, minimumPayment: m))
        }
        return out
    }

    private var result: DomainResult<[DebtPayoff.Result]>? {
        guard let debts, let b = PlanningInput.cents(budget) else { return nil }
        return DebtPayoff.compare(debts, monthlyBudget: b)
    }

    var body: some View {
        Form {
            ForEach($rows) { $row in
                Section {
                    TextField("Name", text: $row.name).accessibilityLabel("Debt name")
                    AmountField(label: "Balance", text: $row.balance)
                    RateField(label: "APR", text: $row.rate)
                    AmountField(label: "Minimum payment", text: $row.minimum)
                    if rows.count > 1 {
                        Button("Remove \(row.name.isEmpty ? "this debt" : row.name)", role: .destructive) { rows.removeAll { $0.id == row.id } }
                    }
                }
            }
            Section {
                if rows.count < 10 {
                    Button { rows.append(Row(id: "d\(nextId)", name: "", balance: "", rate: "", minimum: "")); nextId += 1 } label: { Label("Add a debt", systemImage: "plus") }
                }
                AmountField(label: "Total you can pay each month", text: $budget, hint: "Snowball and avalanche put everything above the minimums toward one debt at a time")
            }
            ToolResults(result: result) { results in
                Section("Compared") {
                    ForEach(results, id: \.strategy.label) { r in
                        VStack(alignment: .leading, spacing: Spacing.xs) {
                            Text(r.strategy.label).font(AppFont.headline)
                            if let months = r.months {
                                LabeledContent("Debt-free in") { Text(PlanningInput.duration(months: months)).monospacedDigit() }
                                LabeledContent("Interest paid") { MoneyText(amount: r.totalInterest, sensitive: false) }
                                LabeledContent("Order paid off") { Text(r.payoffOrder.compactMap { id in rows.first { $0.id == id }?.name }.joined(separator: ", ")).multilineTextAlignment(.trailing) }
                            } else {
                                Label("Never paid off: payments don’t cover the interest", systemImage: "exclamationmark.triangle.fill").foregroundStyle(Palette.warning)
                            }
                        }
                        .font(AppFont.detail)
                        .accessibilityElement(children: .combine)
                    }
                }
                Section {
                    YearChart(points: results.flatMap { r in r.timeline.filter { $0.month % 12 == 0 || $0.month == r.timeline.count }.map { YearPoint(year: $0.month, amount: $0.totalBalance, series: r.strategy.label) } },
                              title: "Total debt by month for each strategy", xLabel: "Month")
                    AssumptionsNotice(kind: .deterministic, lines: ["Rates stay the same and no new charges are added. Interest is balance × APR ÷ 12 each month. A paid-off debt’s minimum rolls to the next one."])
                    ExplainerDisclosure(title: "Snowball or avalanche?", text: "Avalanche (highest rate first) always costs the least interest. Snowball (smallest balance first) gives quicker wins, which helps some people stick with the plan. Either beats paying only the minimums.")
                }
            }
        }
        .navigationTitle("Debt payoff")
        .recordsToolUse("debtPayoff", inputs: rows.flatMap { [$0.balance, $0.rate, $0.minimum] } + [budget], valid: result?.successValue != nil)
    }
}

// MARK: - Budget

struct BudgetTool: View {
    @State private var income = "3800"
    @State private var fixed = "1700"
    @State private var variable = "900"
    @State private var savings = "400"
    @State private var debt = "250"
    @State private var investing = "200"

    private var result: DomainResult<BudgetPlanner.Result>? {
        guard let i = PlanningInput.cents(income), let f = PlanningInput.cents(fixed), let v = PlanningInput.cents(variable),
              let s = PlanningInput.cents(savings), let d = PlanningInput.cents(debt), let n = PlanningInput.cents(investing) else { return nil }
        return BudgetPlanner.evaluate(.init(netIncome: i, fixedExpenses: f, variableExpenses: v, savings: s, debtPayments: d, investments: n))
    }

    var body: some View {
        Form {
            Section("Each month") {
                AmountField(label: "Take-home income", text: $income)
                AmountField(label: "Fixed expenses", text: $fixed, hint: "Rent, insurance, phone: the same every month")
                AmountField(label: "Variable expenses", text: $variable, hint: "Groceries, eating out, fun: they change")
                AmountField(label: "Savings", text: $savings)
                AmountField(label: "Debt payments", text: $debt)
                AmountField(label: "Investing", text: $investing)
            }
            ToolResults(result: result) { r in
                Section("Your plan") {
                    ResultRow(label: r.isBalanced ? "Left to assign" : "Over your income by", amount: r.isBalanced ? r.unassigned : -r.unassigned)
                    ResultRow(label: "Disposable income", amount: r.disposableIncome, detail: "Income after fixed costs and debt payments")
                    TextResultRow(label: "Savings rate", value: PlanningInput.percent(r.savingsRateBps, digits: 1), detail: "Savings and investing ÷ income")
                }
                Section("Against 50/30/20") {
                    TextResultRow(label: "Needs (fixed)", value: PlanningInput.percent(r.needsBps, digits: 0), detail: "Guideline \(MoneyFormat.string(r.guidelineNeeds, wholeDollars: true)), 50%")
                    TextResultRow(label: "Wants (variable)", value: PlanningInput.percent(r.wantsBps, digits: 0), detail: "Guideline \(MoneyFormat.string(r.guidelineWants, wholeDollars: true)), 30%")
                    TextResultRow(label: "Savings and debt", value: PlanningInput.percent(r.savingsAndDebtBps, digits: 0), detail: "Guideline \(MoneyFormat.string(r.guidelineSavings, wholeDollars: true)), 20%")
                }
                Section {
                    AssumptionsNotice(kind: .deterministic, lines: ["50/30/20 is a rule of thumb, not a requirement. Where you live and what you owe change what’s realistic."])
                    ExplainerDisclosure(title: "Fixed and variable expenses", text: "Fixed expenses are hard to change month to month; variable ones are where most budgets find room. Disposable income is what’s left to decide on after the fixed commitments.")
                }
            }
        }
        .navigationTitle("Budget")
        .recordsToolUse("budget", inputs: [income, fixed, variable, savings, debt, investing], valid: result?.successValue != nil)
    }
}

// MARK: - Savings goal

struct SavingsGoalTool: View {
    @State private var target = "10000"
    @State private var saved = "1000"
    @State private var months = "24"
    @State private var rate = "3.5"

    private var result: DomainResult<Growth.GoalResult>? {
        guard let t = PlanningInput.cents(target), let s = PlanningInput.cents(saved), let m = PlanningInput.integer(months, in: 1...1_200),
              let r = PlanningInput.bps(rate) else { return nil }
        return Growth.savingsGoal(.init(target: t, currentSavings: s, months: m, annualRateBps: r))
    }

    var body: some View {
        Form {
            Section("Goal") {
                AmountField(label: "Target", text: $target)
                AmountField(label: "Already saved", text: $saved)
                WholeNumberField(label: "Months to reach it", text: $months, range: 1...1_200)
                RateField(label: "Interest the savings earn", text: $rate)
            }
            ToolResults(result: result) { r in
                Section("Results") {
                    if r.alreadyOnTrack {
                        Label("You’ll reach it without adding more.", systemImage: "checkmark.circle").foregroundStyle(Palette.positive)
                    }
                    ResultRow(label: "Save each month", amount: r.monthlyContribution)
                    ResultRow(label: "Total you add", amount: r.totalContributions)
                    ResultRow(label: "Interest earned", amount: r.interestEarned)
                    ResultRow(label: "Balance at the end", amount: r.projectedBalance)
                }
                Section {
                    AssumptionsNotice(kind: .projection, lines: ["\(rate)% a year, compounded monthly, deposits at the end of each month. The monthly amount is rounded up so it reaches the target."])
                }
            }
        }
        .navigationTitle("Savings goal")
        .recordsToolUse("savingsGoal", inputs: [target, saved, months, rate], valid: result?.successValue != nil)
    }
}

// MARK: - Investment return

struct InvestmentReturnTool: View {
    @State private var begin = "10000"
    @State private var end = "13500"
    @State private var added = "1000"
    @State private var withdrawn = "0"
    @State private var years = "3"

    private var result: DomainResult<Returns.Result>? {
        guard let b = PlanningInput.cents(begin), let e = PlanningInput.cents(end), let a = PlanningInput.cents(added),
              let w = PlanningInput.cents(withdrawn), let y = PlanningInput.integer(years, in: 1...100) else { return nil }
        var flows: [Returns.CashFlow] = []
        if a > .zero { flows.append(.init(at: 0.5, amount: a)) }
        if w > .zero { flows.append(.init(at: 0.5, amount: -w)) }
        return Returns.calculate(.init(beginningValue: b, endingValue: e, flows: flows, years: Double(y)))
    }

    var body: some View {
        Form {
            Section("Investment") {
                AmountField(label: "Value at the start", text: $begin)
                AmountField(label: "Value at the end", text: $end)
                AmountField(label: "Added along the way", text: $added, hint: "Counted as arriving halfway through")
                AmountField(label: "Withdrawn along the way", text: $withdrawn)
                WholeNumberField(label: "Years", text: $years, range: 1...100)
            }
            ToolResults(result: result) { r in
                Section("Results") {
                    ResultRow(label: "Gain or loss", amount: r.gain, detail: "End − start − added + withdrawn", style: .signed)
                    if let simple = r.simpleReturnBps { TextResultRow(label: "Simple return", value: PlanningInput.percent(simple, digits: 1), detail: "Gain ÷ (start + added), whole period") }
                    if let cagr = r.cagrBps {
                        TextResultRow(label: "CAGR", value: PlanningInput.percent(cagr, digits: 2), detail: "Constant yearly rate from start to end")
                    } else {
                        TextResultRow(label: "CAGR", value: "Not shown", detail: "Only meaningful when no money was added or withdrawn")
                    }
                    if let dietz = r.modifiedDietzBps {
                        TextResultRow(label: "Money-weighted (Modified Dietz)", value: PlanningInput.percent(dietz, digits: 1),
                                      detail: r.annualizedModifiedDietzBps.map { "About \(PlanningInput.percent($0, digits: 1)) a year. An estimate that accounts for when money moved; not a time-weighted return." } ?? "An estimate that accounts for when money moved")
                    }
                }
                Section {
                    AssumptionsNotice(kind: .deterministic, lines: ["Each measure answers a different question, so they rarely match. Time-weighted return needs values on each flow date and isn’t calculated here."])
                }
            }
        }
        .navigationTitle("Investment return")
        .recordsToolUse("investmentReturn", inputs: [begin, end, added, withdrawn, years], valid: result?.successValue != nil)
    }
}

// MARK: - Dividends

struct DividendTool: View {
    @State private var shares = "100"
    @State private var price = "50"
    @State private var dividend = "2"
    @State private var frequency = Frequency.quarterly
    @State private var growth = "4"
    @State private var priceGrowth = "3"
    @State private var reinvest = true
    @State private var years = "15"

    private var result: DomainResult<Dividends.Result>? {
        guard let s = PlanningInput.shareUnits(shares), let p = PlanningInput.cents(price), let d = PlanningInput.cents(dividend),
              let g = PlanningInput.bps(growth), let pg = PlanningInput.bps(priceGrowth), let y = PlanningInput.integer(years, in: 1...100) else { return nil }
        return Dividends.project(.init(shareUnits: s, sharePrice: p, annualDividendPerShare: d, paymentFrequency: frequency, dividendGrowthBps: g,
                                       priceGrowthBps: pg, reinvest: reinvest, years: y))
    }

    var body: some View {
        Form {
            Section("Holding") {
                LabeledContent("Shares") {
                    TextField("Shares", text: $shares).multilineTextAlignment(.trailing).monospacedDigit()
                        #if os(iOS)
                        .keyboardType(.decimalPad)
                        #endif
                }
                AmountField(label: "Price per share", text: $price)
                AmountField(label: "Dividend per share per year", text: $dividend)
                frequencyPicker("Paid", selection: $frequency, options: [.monthly, .quarterly, .semiannually, .annually])
                Toggle("Reinvest dividends", isOn: $reinvest)
            }
            Section("Assumptions") {
                RateField(label: "Dividend growth per year", text: $growth)
                RateField(label: "Price change per year", text: $priceGrowth)
                WholeNumberField(label: "Years", text: $years, range: 1...100)
            }
            ToolResults(result: result) { r in
                Section("Results") {
                    TextResultRow(label: "Yield today", value: PlanningInput.percent(r.yieldBps, digits: 2), detail: "Yearly dividend ÷ price")
                    ResultRow(label: "First-year income", amount: r.firstYearIncome)
                    ResultRow(label: "Total dividends", amount: r.totalDividends)
                    TextResultRow(label: "Shares at the end", value: String(format: "%.4f", Double(r.endingShareUnits) / Double(Holdings.shareScale)))
                    ResultRow(label: "Value at the end", amount: r.endingValue)
                }
                Section("Year by year") {
                    YearChart(points: r.rows.map { YearPoint(year: $0.year, amount: $0.dividends, series: "Dividends that year") }, title: "Dividend income by year")
                }
                Section {
                    AssumptionsNotice(kind: .projection, lines: ["Dividends and price change once a year at the rates you entered. Companies can cut or stop dividends. Taxes are not modelled."])
                }
            }
        }
        .navigationTitle("Dividends")
        .recordsToolUse("dividend", inputs: [shares, price, dividend, frequency.rawValue, growth, priceGrowth, String(reinvest), years], valid: result?.successValue != nil)
    }
}

// MARK: - Paycheck and taxes

struct PaycheckTool: View {
    @State private var gross = "60000"
    @State private var frequency = Frequency.biweekly
    @State private var status = TaxRules.FilingStatus.single
    @State private var rulesetId = TaxRules.current.id
    @State private var pretax = "6"
    @State private var roth = "0"
    @State private var matchRate = "50"
    @State private var matchCap = "6"
    @State private var benefits = "1800"
    @State private var state = "4"

    private var result: DomainResult<Payroll.Estimate>? {
        guard let g = PlanningInput.cents(gross), let p = PlanningInput.bps(pretax), let r = PlanningInput.bps(roth), let mr = PlanningInput.bps(matchRate),
              let mc = PlanningInput.bps(matchCap), let b = PlanningInput.cents(benefits), let s = PlanningInput.bps(state) else { return nil }
        return Payroll.estimate(.init(grossAnnual: g, payFrequency: frequency, filingStatus: status, rulesetId: rulesetId, pretaxRetirementBps: p,
                                      rothRetirementBps: r, matchRateBps: mr, matchCapBps: mc, pretaxBenefitsAnnual: b, stateRateBps: s))
    }

    var body: some View {
        Form {
            Section("Pay") {
                AmountField(label: "Gross salary per year", text: $gross)
                frequencyPicker("Paid", selection: $frequency, options: [.weekly, .biweekly, .semimonthly, .monthly])
                Picker("Filing status", selection: $status) { ForEach(TaxRules.FilingStatus.allCases, id: \.self) { Text($0.label).tag($0) } }
                Picker("Tax year", selection: $rulesetId) { ForEach(TaxRules.all) { Text(String($0.taxYear)).tag($0.id) } }
            }
            Section("Deductions") {
                RateField(label: "Pre-tax 401(k)", text: $pretax)
                RateField(label: "Roth 401(k)", text: $roth)
                RateField(label: "Employer matches", text: $matchRate)
                RateField(label: "Match applies up to", text: $matchCap)
                AmountField(label: "Pre-tax benefits per year", text: $benefits, hint: "Health premiums and similar")
                RateField(label: "State tax (flat, illustrative)", text: $state, hint: "Use 0 for a state without income tax")
            }
            ToolResults(result: result) { e in
                Section("Take-home") {
                    ResultRow(label: "Each paycheck", amount: e.netPerPaycheck, detail: "\(e.paychecksPerYear) paychecks a year")
                    ResultRow(label: "Each month", amount: e.netMonthly)
                    ResultRow(label: "Each year", amount: e.netAnnual)
                }
                Section("Where the rest goes, per year") {
                    ForEach(e.lines) { line in ResultRow(label: line.label, amount: line.annual, detail: line.explanation) }
                    if e.employerMatch > .zero { ResultRow(label: "Employer match (added to your 401(k))", amount: e.employerMatch) }
                }
                Section("Rates") {
                    TextResultRow(label: "Effective tax rate", value: PlanningInput.percent(e.effectiveTaxRateBps, digits: 1), detail: "All taxes ÷ gross pay")
                    TextResultRow(label: "Marginal federal rate", value: PlanningInput.percent(e.marginalRateBps, digits: 0), detail: "The rate on your next dollar of income")
                }
                Section {
                    AssumptionsNotice(kind: .deterministic, lines: ["Tax year \(e.ruleset.taxYear), \(e.ruleset.jurisdiction). Source: \(e.ruleset.source)", "Standard deduction only; no credits, other income or local taxes. State tax is a flat rate you choose."])
                }
            }
        }
        .navigationTitle("Paycheck and taxes")
        .recordsToolUse("paycheck", inputs: [gross, frequency.rawValue, status.rawValue, rulesetId, pretax, roth, matchRate, matchCap, benefits, state], valid: result?.successValue != nil)
    }
}

// MARK: - Net worth

struct NetWorthTool: View {
    struct Row: Identifiable, Hashable {
        let id: String
        var name: String
        var category: NetWorthModel.Category
        var amount: String
    }

    @Environment(AppModel.self) private var model
    @State private var rows: [Row] = [
        Row(id: "i1", name: "Checking and savings", category: .cash, amount: "6000"),
        Row(id: "i2", name: "Retirement account", category: .retirement, amount: "12000"),
        Row(id: "i3", name: "Car", category: .vehicle, amount: "9000"),
        Row(id: "i4", name: "Student loan", category: .studentLoan, amount: "18000"),
        Row(id: "i5", name: "Credit card", category: .creditCard, amount: "1200"),
    ]
    @State private var nextId = 6

    private var result: DomainResult<NetWorthModel.Result>? {
        var items: [NetWorthModel.Item] = []
        for row in rows {
            guard let amount = PlanningInput.cents(row.amount) else { return nil }
            items.append(.init(id: row.id, name: row.name, category: row.category, amount: amount))
        }
        return NetWorthModel.evaluate(items)
    }

    var body: some View {
        Form {
            Section {
                Text("A model of any situation you want to try. Your simulation’s own net worth is on Home: \(MoneyFormat.string(model.snapshot.netWorth)).")
                    .font(AppFont.caption).foregroundStyle(Palette.textSecondary)
            }
            ForEach($rows) { $row in
                Section {
                    TextField("Name", text: $row.name).accessibilityLabel("Item name")
                    Picker("Type", selection: $row.category) {
                        ForEach(NetWorthModel.Category.allCases, id: \.self) { Text("\($0.label)\($0.isLiability ? " (owed)" : "")").tag($0) }
                    }
                    AmountField(label: row.category.isLiability ? "Amount owed" : "Value", text: $row.amount)
                    Button("Remove", role: .destructive) { rows.removeAll { $0.id == row.id } }
                }
            }
            Section {
                Button { rows.append(Row(id: "i\(nextId)", name: "", category: .otherAsset, amount: "")); nextId += 1 } label: { Label("Add an item", systemImage: "plus") }
            }
            ToolResults(result: result) { r in
                Section("Results") {
                    ResultRow(label: "Assets", amount: r.totalAssets)
                    ResultRow(label: "Liabilities", amount: r.totalLiabilities)
                    ResultRow(label: "Net worth", amount: r.netWorth, style: .signed)
                    if let ratio = r.debtToAssetBps { TextResultRow(label: "Debt to assets", value: PlanningInput.percent(ratio, digits: 0)) }
                }
                Section { AssumptionsNotice(kind: .deterministic, lines: ["Values are what you enter. Net worth is assets minus liabilities."]) }
            }
        }
        .navigationTitle("Net worth")
        .recordsToolUse("netWorth", inputs: rows.map { $0.amount + $0.category.rawValue }, valid: result?.successValue != nil)
    }
}

// MARK: - Inflation

struct InflationTool: View {
    @State private var amount = "100"
    @State private var rate = "3"
    @State private var years = "20"

    private var result: DomainResult<Growth.InflationResult>? {
        guard let a = PlanningInput.cents(amount), let r = PlanningInput.bps(rate), let y = PlanningInput.integer(years, in: 1...100) else { return nil }
        return Growth.inflation(amount: a, annualInflationBps: r, years: y)
    }

    var body: some View {
        Form {
            Section("Inputs") {
                AmountField(label: "Amount today", text: $amount)
                RateField(label: "Inflation per year", text: $rate)
                WholeNumberField(label: "Years", text: $years, range: 1...100)
            }
            ToolResults(result: result) { r in
                Section("Results") {
                    ResultRow(label: "The same things will cost", amount: r.futureCost)
                    ResultRow(label: "Today’s amount will buy", amount: r.purchasingPower, detail: "In today’s dollars")
                    TextResultRow(label: "Prices rise in total", value: PlanningInput.percent(r.cumulativeInflationBps, digits: 1))
                }
                Section("Year by year") {
                    YearChart(points: r.yearRows.flatMap { [YearPoint(year: $0.year, amount: $0.futureCost, series: "Cost"), YearPoint(year: $0.year, amount: $0.purchasingPower, series: "Purchasing power")] },
                              title: "Cost and purchasing power by year")
                }
                Section { AssumptionsNotice(kind: .projection, lines: ["A constant \(rate)% a year. Real inflation changes from year to year and differs by what you buy."]) }
            }
        }
        .navigationTitle("Inflation")
        .recordsToolUse("inflation", inputs: [amount, rate, years], valid: result?.successValue != nil)
    }
}

struct CDTool: View {
    @State private var principal = "10000"
    @State private var apy = "4"
    @State private var term = "12"
    @State private var penalty = "3"
    @State private var savingsApy = "1"
    @State private var compareEarly = false
    @State private var withdrawAfter = "6"

    private var result: DomainResult<Deposits.CDResult>? {
        guard let p = PlanningInput.cents(principal), let a = PlanningInput.bps(apy), let t = PlanningInput.integer(term, in: 1...120),
              let pen = PlanningInput.integer(penalty, in: 0...60), let s = PlanningInput.bps(savingsApy) else { return nil }
        var early: Int?
        if compareEarly {
            guard let w = PlanningInput.integer(withdrawAfter, in: 0...119) else { return nil }
            early = w
        }
        return Deposits.cd(.init(principal: p, apyBps: a, termMonths: t, penaltyMonths: pen, withdrawAfterMonths: early, savingsApyBps: s))
    }

    var body: some View {
        Form {
            Section("Inputs") {
                AmountField(label: "Deposit", text: $principal)
                RateField(label: "CD yield (APY)", text: $apy, hint: "Banks quote CDs by APY, which already includes compounding.")
                WholeNumberField(label: "Term", text: $term, range: 1...120, unit: "months")
                WholeNumberField(label: "Early withdrawal penalty", text: $penalty, range: 0...60, unit: "months of interest")
                RateField(label: "Savings account APY to compare", text: $savingsApy)
                Toggle("Compare taking it out early", isOn: $compareEarly)
                if compareEarly { WholeNumberField(label: "Take it out after", text: $withdrawAfter, range: 0...119, unit: "months") }
            }
            ToolResults(result: result) { r in
                Section("At maturity") {
                    ResultRow(label: "CD value", amount: r.maturityValue)
                    ResultRow(label: "Interest earned", amount: r.interest)
                    ResultRow(label: "Same money in savings", amount: r.savingsValue, detail: "If the savings rate stays the same, which it may not")
                }
                if let early = r.early {
                    Section("Taking it out after \(early.afterMonths) months") {
                        ResultRow(label: "Balance so far", amount: early.balance)
                        ResultRow(label: "Penalty", amount: early.penalty)
                        ResultRow(label: "You receive", amount: early.received)
                        ResultRow(label: "Compared with your deposit", amount: early.gainOverPrincipal, style: .signed,
                                  detail: early.gainOverPrincipal < .zero ? "The penalty is more than the interest earned so far" : nil)
                    }
                }
                Section { AssumptionsNotice(kind: .deterministic, lines: ["The CD’s yield is fixed for the term. Penalties vary by bank; check the account’s terms.", "CDs at FDIC-insured banks are insured up to $250,000 per depositor, per bank, per ownership category."]) }
            }
        }
        .navigationTitle("Certificate of deposit")
        .recordsToolUse("cd", inputs: [principal, apy, term, penalty, savingsApy, String(compareEarly), withdrawAfter], valid: result?.successValue != nil)
    }
}

/// Replays real market history: what money invested in the S&P 500 from a chosen year would have
/// done, and how every holding period of the same length has gone since 1926.
struct MarketHistoryTool: View {
    @State private var startYear = "2000"
    @State private var years = "20"
    @State private var initial = "1000"
    @State private var monthly = "200"

    private var input: MarketHistory.ReplayInput? {
        guard let y = PlanningInput.integer(years, in: 1...100),
              let s = PlanningInput.integer(startYear, in: (MarketHistory.firstMonth.year + 1)...MarketHistory.lastMonth.year),
              let i = PlanningInput.cents(initial), let m = PlanningInput.cents(monthly) else { return nil }
        return MarketHistory.ReplayInput(start: MonthKey(year: s, month: 1), years: y, initial: i, monthly: m)
    }

    private var result: DomainResult<MarketHistory.ReplayResult>? { input.map { MarketHistory.replay($0) } }

    var body: some View {
        Form {
            Section {
                WholeNumberField(label: "Start in January of", text: $startYear, range: (MarketHistory.firstMonth.year + 1)...MarketHistory.lastMonth.year)
                WholeNumberField(label: "Years", text: $years, range: 1...100)
                AmountField(label: "Starting amount", text: $initial)
                AmountField(label: "Added each month", text: $monthly)
            } header: {
                Text("Inputs")
            } footer: {
                Text("History available: \(MarketHistory.firstMonth.year + 1) to \(MarketHistory.lastMonth.formatted(.short)).")
            }
            ToolResults(result: result) { r in
                Section("What it would have become") {
                    ResultRow(label: "Ending balance", amount: r.finalBalance)
                    ResultRow(label: "In starting-year dollars", amount: r.finalRealBalance, detail: "Prices rose \(PlanningInput.percent(r.inflationBps, digits: 0)) over the period")
                    ResultRow(label: "You put in", amount: r.totalContributed)
                    TextResultRow(label: "Market return per year", value: PlanningInput.percent(r.annualizedReturnBps, digits: 1))
                    TextResultRow(label: "Largest fall along the way", value: "−\(PlanningInput.percent(r.worstDrawdownBps, digits: 0))")
                    if let best = r.bestYear, let worst = r.worstYear {
                        TextResultRow(label: "Best and worst year", value: "\(best.calendarYear): \(PlanningInput.percent(best.returnBps, digits: 0)); \(worst.calendarYear): \(PlanningInput.percent(worst.returnBps, digits: 0))")
                    }
                }
                Section("Year by year") {
                    YearChart(points: r.rows.flatMap { [YearPoint(year: $0.calendarYear, amount: $0.balance, series: "Balance"),
                                                        YearPoint(year: $0.calendarYear, amount: $0.realBalance, series: "After inflation"),
                                                        YearPoint(year: $0.calendarYear, amount: $0.contributed, series: "Put in")] },
                              title: "Balance, balance after inflation, and money put in, by year")
                }
                if let y = input?.years, y <= 60, case .success(let b) = MarketHistory.benchmark(years: y) {
                    Section {
                        TextResultRow(label: "Worst, after inflation", value: "\(PlanningInput.percent(b.worstRealBps, digits: 1)) a year (from \(b.worstStart.formatted(.short)))")
                        TextResultRow(label: "Typical (median)", value: "\(PlanningInput.percent(b.medianRealBps, digits: 1)) a year")
                        TextResultRow(label: "Best", value: "\(PlanningInput.percent(b.bestRealBps, digits: 1)) a year (from \(b.bestStart.formatted(.short)))")
                        TextResultRow(label: "Periods that beat inflation", value: PlanningInput.percent(b.positiveRealShareBps, digits: 0))
                    } header: {
                        Text("Every \(y)-year period since 1926")
                    } footer: {
                        Text("\(b.periods) overlapping periods, one starting each month.")
                    }
                }
                Section {
                    AssumptionsNotice(kind: .historical, lines: [
                        "Past returns don’t predict future ones. An index fund also charges a small fee; taxes aren’t included.",
                        "Dividends are reinvested each month. Prices are monthly averages.",
                        MarketHistory.source,
                    ])
                }
            }
        }
        .navigationTitle("Market history")
        .recordsToolUse("history", inputs: [startYear, years, initial, monthly], valid: result?.successValue != nil)
    }
}
