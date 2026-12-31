import SwiftUI
import FinanceDomain
import FinancePersistence
import FinancePresentation

/// Saved what-if models: create from defaults or from the sandbox, edit, duplicate, delete, compare.
/// Models are projections on their own numbers; nothing here changes the simulation.
struct WhatIfListView: View {
    @Environment(AppModel.self) private var model
    @State private var editing: EditorRequest?
    @State private var selected: Set<String> = []
    @State private var error: DomainError?

    struct EditorRequest: Identifiable {
        let id = UUID()
        let model: WhatIf.Model?
        let assumptions: WhatIf.Assumptions
        let name: String
    }

    var body: some View {
        let models = model.planning.whatIfModels
        List {
            Section {
                Text("Try different salaries, savings rates, debts and returns and compare where they lead. Your simulation is never changed.")
                    .font(AppFont.caption).foregroundStyle(Palette.textSecondary)
                Button { editing = EditorRequest(model: nil, assumptions: model.sandboxAssumptions, name: "From my simulation") } label: {
                    Label("New model from my simulation", systemImage: "square.and.arrow.down")
                }
                .accessibilityIdentifier("whatIf.newFromSandbox")
                Button { editing = EditorRequest(model: nil, assumptions: WhatIf.Assumptions(), name: "Example plan") } label: {
                    Label("New model from an example", systemImage: "plus")
                }
            }
            if let error { Section { PlanningErrorView(error: error) } }
            if models.isEmpty {
                Section {
                    EmptyStateView(symbol: "square.split.2x1", title: "No models yet", message: "Create a model, then a second one with one change, and compare them.")
                }
            } else {
                Section {
                    ForEach(models) { item in
                        HStack {
                            Button {
                                if selected.contains(item.id) { selected.remove(item.id) } else if selected.count < 4 { selected.insert(item.id) }
                            } label: {
                                Image(systemName: selected.contains(item.id) ? "checkmark.circle.fill" : "circle")
                                    .foregroundStyle(selected.contains(item.id) ? Palette.accent : Palette.textSecondary)
                                    .frame(minWidth: Layout.minTouch, minHeight: Layout.minTouch)
                            }
                            .buttonStyle(.plain)
                            .accessibilityLabel(selected.contains(item.id) ? "Remove \(item.name) from comparison" : "Add \(item.name) to comparison")
                            NavigationLink { WhatIfDetailView(modelId: item.id) } label: {
                                VStack(alignment: .leading, spacing: Spacing.xxs) {
                                    Text(item.name).font(AppFont.headline)
                                    Text("\(item.assumptions.years) years · return \(PlanningInput.percent(item.assumptions.investmentReturnBps, digits: 1))")
                                        .font(AppFont.caption).foregroundStyle(Palette.textSecondary)
                                }
                            }
                        }
                        .swipeActions {
                            Button("Delete", role: .destructive) { error = model.deleteWhatIfModel(item.id).failureValue; selected.remove(item.id) }
                            Button("Duplicate") { error = model.duplicateWhatIfModel(item.id).failureValue }
                        }
                        .contextMenu {
                            Button("Duplicate", systemImage: "plus.square.on.square") { error = model.duplicateWhatIfModel(item.id).failureValue }
                            Button("Delete", systemImage: "trash", role: .destructive) { error = model.deleteWhatIfModel(item.id).failureValue; selected.remove(item.id) }
                        }
                    }
                } header: {
                    Text("Saved models")
                } footer: {
                    Text("Select two to four models to compare.")
                }
                if selected.count >= 2 {
                    Section {
                        NavigationLink { WhatIfCompareView(modelIds: models.map(\.id).filter { selected.contains($0) }) } label: {
                            Label("Compare \(selected.count) models", systemImage: "chart.xyaxis.line")
                        }
                        .accessibilityIdentifier("whatIf.compare")
                    }
                }
            }
        }
        .themedList()
        .navigationTitle("What-if models")
        .sheet(item: $editing) { request in
            WhatIfEditorView(modelId: request.model?.id, initialName: request.name, initial: request.assumptions)
        }
    }
}

/// One model's projection, with edit, duplicate and delete.
struct WhatIfDetailView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    let modelId: String
    @State private var editing = false
    @State private var confirmingDelete = false

    var body: some View {
        if let item = model.planning.whatIfModels.first(where: { $0.id == modelId }) {
            CardPage {
                switch WhatIf.project(item.assumptions) {
                case .failure(let error):
                    FinancialCard { PlanningErrorView(error: error) }
                case .success(let result):
                    WhatIfSummaryCard(result: result, assumptions: item.assumptions)
                    FinancialCard(title: "Net worth over time", subtitle: FigureKind.projection.label) {
                        YearChart(points: result.rows.flatMap { [YearPoint(year: $0.age, amount: $0.netWorth, series: "Net worth"), YearPoint(year: $0.age, amount: $0.debt, series: "Debt")] },
                                  title: "Projected net worth and debt by age", xLabel: "Age")
                    }
                    FinancialCard(title: "Assumptions") {
                        AssumptionsNotice(kind: .projection, lines: WhatIfText.assumptions(item.assumptions))
                    }
                }
            }
            .navigationTitle(item.name)
            .toolbar {
                ToolbarItem(placement: .primaryAction) { Button("Edit") { editing = true } }
                ToolbarItem {
                    Menu {
                        Button("Duplicate", systemImage: "plus.square.on.square") { _ = model.duplicateWhatIfModel(item.id) }
                        Button("Delete", systemImage: "trash", role: .destructive) { confirmingDelete = true }
                    } label: { Label("More", systemImage: "ellipsis.circle") }
                }
            }
            .sheet(isPresented: $editing) { WhatIfEditorView(modelId: item.id, initialName: item.name, initial: item.assumptions) }
            .confirmationDialog("Delete “\(item.name)”?", isPresented: $confirmingDelete, titleVisibility: .visible) {
                Button("Delete model", role: .destructive) { if case .success = model.deleteWhatIfModel(item.id) { dismiss() } }
            } message: {
                Text("Only this model is deleted. Your simulation isn’t affected.")
            }
        } else {
            ContentUnavailableView("Model deleted", systemImage: "trash")
        }
    }
}

struct WhatIfSummaryCard: View {
    let result: WhatIf.Result
    let assumptions: WhatIf.Assumptions

    var body: some View {
        FinancialCard(title: "After \(assumptions.years) years", subtitle: "At age \(assumptions.currentAge + assumptions.years)") {
            MetricGrid {
                MetricTile(label: "Net worth", detail: "\(MoneyFormat.string(result.finalNetWorthInTodaysDollars, wholeDollars: true)) in today’s dollars") {
                    MoneyText(amount: result.finalNetWorth, sensitive: false)
                }
                MetricTile(label: "Retirement balance", detail: assumptions.retirementAge <= assumptions.currentAge + assumptions.years ? "At age \(assumptions.retirementAge)" : "At the end") {
                    MoneyText(amount: result.retirementBalance, sensitive: false)
                }
                MetricTile(label: "Debt-free", detail: "Interest paid \(MoneyFormat.string(result.totalInterest, wholeDollars: true))") {
                    Text(result.debtFreeMonth.map { $0 == 0 ? "No debt" : "In \(PlanningInput.duration(months: $0))" } ?? "Not within \(assumptions.years) years")
                }
                MetricTile(label: "Monthly cash flow, year 1", detail: result.shortfallMonths > 0 ? "\(result.shortfallMonths) months fell short" : "Contributed \(MoneyFormat.string(result.totalContributions, wholeDollars: true)) in total") {
                    MoneyText(amount: result.firstYearMonthlyCashFlow, style: .signed, sensitive: false)
                }
            }
            if let low = result.cases[.pessimistic], let high = result.cases[.optimistic] {
                Text("With returns \(PlanningInput.percent(assumptions.spreadBps, digits: 0)) lower or higher: \(MoneyFormat.string(low, wholeDollars: true)) to \(MoneyFormat.string(high, wholeDollars: true)).")
                    .font(AppFont.caption).foregroundStyle(Palette.textSecondary)
            }
        }
    }
}

enum WhatIfText {
    static func assumptions(_ a: WhatIf.Assumptions) -> [String] {
        var lines = [
            "Investments and retirement grow \(PlanningInput.percent(a.investmentReturnBps, digits: 1)) a year; cash earns \(PlanningInput.percent(a.cashYieldBps, digits: 1)); prices rise \(PlanningInput.percent(a.inflationBps, digits: 1)) a year.",
        ]
        switch a.incomeMode {
        case .grossSalary:
            lines.append("Salary \(MoneyFormat.string(a.annualSalary, wholeDollars: true)) rising \(PlanningInput.percent(a.salaryGrowthBps, digits: 1)) a year, taxed with the \(TaxRules.ruleset(id: a.rulesetId).map { String($0.taxYear) } ?? "") federal ruleset and a \(PlanningInput.percent(a.stateRateBps, digits: 1)) state rate.")
        case .takeHome:
            lines.append("Take-home pay \(MoneyFormat.string(a.monthlyTakeHome)) a month.")
        }
        lines.append("Pay stops at age \(a.retirementAge); spending then comes from cash, investments and retirement savings. Taxes on withdrawals aren’t modelled.")
        return lines
    }
}

/// Edits a model's assumptions. Saving stores the model; it never changes the simulation.
struct WhatIfEditorView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    let modelId: String?
    let initialName: String
    let initial: WhatIf.Assumptions

    @State private var name = ""
    @State private var a = WhatIf.Assumptions()
    @State private var text: [String: String] = [:]
    @State private var error: DomainError?
    @State private var loaded = false

    private func amount(_ key: String, _ path: WritableKeyPath<WhatIf.Assumptions, Cents>, _ label: String) -> some View {
        AmountField(label: label, text: Binding(get: { text[key] ?? PlanningInput.text(cents: a[keyPath: path]) },
                                               set: { text[key] = $0; if let v = PlanningInput.cents($0) { a[keyPath: path] = v } }))
    }

    private func rate(_ key: String, _ path: WritableKeyPath<WhatIf.Assumptions, BasisPoints>, _ label: String, hint: String? = nil) -> some View {
        RateField(label: label, text: Binding(get: { text[key] ?? PlanningInput.text(bps: a[keyPath: path]) },
                                             set: { text[key] = $0; if let v = PlanningInput.bps($0) { a[keyPath: path] = v } }), hint: hint)
    }

    private func whole(_ key: String, _ path: WritableKeyPath<WhatIf.Assumptions, Int>, _ label: String, _ range: ClosedRange<Int>) -> some View {
        WholeNumberField(label: label, text: Binding(get: { text[key] ?? String(a[keyPath: path]) },
                                                    set: { text[key] = $0; if let v = PlanningInput.integer($0, in: range) { a[keyPath: path] = v } }), range: range)
    }

    var body: some View {
        NavigationStack {
            Form {
                Section("Name") {
                    TextField("Name", text: $name).accessibilityIdentifier("whatIf.name")
                    FieldError(error: error?.field == "name" ? error : nil, field: "name")
                }
                Section("You") {
                    whole("age", \.currentAge, "Current age", 14...100)
                    whole("retire", \.retirementAge, "Retirement age", 14...100)
                    whole("years", \.years, "Years to project", 1...100)
                }
                Section("Income") {
                    Picker("Income", selection: $a.incomeMode) {
                        Text("Gross salary").tag(WhatIf.IncomeMode.grossSalary)
                        Text("Take-home per month").tag(WhatIf.IncomeMode.takeHome)
                    }
                    if a.incomeMode == .grossSalary {
                        amount("salary", \.annualSalary, "Salary per year")
                        rate("state", \.stateRateBps, "State tax (flat, illustrative)")
                        Picker("Tax year", selection: $a.rulesetId) { ForEach(TaxRules.all) { Text(String($0.taxYear)).tag($0.id) } }
                    } else {
                        amount("takeHome", \.monthlyTakeHome, "Take-home per month")
                    }
                    rate("raise", \.salaryGrowthBps, "Yearly raise")
                    rate("contribution", \.retirementContributionBps, "Retirement contribution", hint: "Share of salary")
                    rate("matchRate", \.matchRateBps, "Employer matches")
                    rate("matchCap", \.matchCapBps, "Match applies up to")
                }
                Section("Spending and saving, per month") {
                    amount("living", \.monthlyLivingExpenses, "Living costs")
                    amount("housing", \.monthlyHousing, "Rent or housing")
                    amount("investing", \.monthlyInvesting, "Investing")
                    amount("extraDebt", \.extraDebtPayment, "Extra toward debt")
                }
                Section("Starting from") {
                    amount("cash", \.startingCash, "Cash")
                    amount("investments", \.startingInvestments, "Investments")
                    amount("retirementStart", \.startingRetirement, "Retirement savings")
                    if a.debts.isEmpty {
                        Text("No debts").foregroundStyle(Palette.textSecondary)
                    } else {
                        ForEach(a.debts) { debt in
                            LabeledContent(debt.name) {
                                Text("\(MoneyFormat.string(debt.balance)) at \(PlanningInput.percent(debt.aprBps, digits: 1)), \(MoneyFormat.string(debt.minimumPayment))/mo")
                                    .font(AppFont.caption).multilineTextAlignment(.trailing)
                            }
                        }
                        .onDelete { a.debts.remove(atOffsets: $0) }
                    }
                }
                Section("Assumptions") {
                    rate("return", \.investmentReturnBps, "Investment return per year")
                    rate("cashYield", \.cashYieldBps, "Cash interest per year")
                    rate("inflation", \.inflationBps, "Inflation per year")
                    rate("spread", \.spreadBps, "Range for optimistic and pessimistic cases")
                    Button("Restore example assumptions") { a = WhatIf.Assumptions(); text = [:] }
                }
                if let error, error.field != "name" { Section { PlanningErrorView(error: error) } }
            }
            .navigationTitle(modelId == nil ? "New model" : "Edit model")
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Save") {
                        switch model.saveWhatIfModel(id: modelId, name: name, assumptions: a) {
                        case .success: dismiss()
                        case .failure(let e): error = e
                        }
                    }
                    .accessibilityIdentifier("whatIf.save")
                }
            }
            .onAppear {
                guard !loaded else { return }
                loaded = true
                name = initialName
                a = initial
            }
        }
    }
}

/// Two to four models side by side over the same years.
struct WhatIfCompareView: View {
    @Environment(AppModel.self) private var model
    let modelIds: [String]

    var body: some View {
        let models = modelIds.compactMap { id in model.planning.whatIfModels.first { $0.id == id } }
        CardPage {
            switch WhatIf.compare(models) {
            case .failure(let error):
                FinancialCard { PlanningErrorView(error: error) }
            case .success(let pairs):
                FinancialCard(title: "Net worth over time", subtitle: FigureKind.projection.label) {
                    YearChart(points: pairs.flatMap { pair in pair.result.rows.map { YearPoint(year: $0.year, amount: $0.netWorth, series: pair.model.name) } },
                              title: "Projected net worth by year for each model")
                }
                FinancialCard(title: "Retirement balance over time") {
                    YearChart(points: pairs.flatMap { pair in pair.result.rows.map { YearPoint(year: $0.year, amount: $0.retirement, series: pair.model.name) } },
                              title: "Projected retirement balance by year for each model")
                }
                ForEach(pairs) { pair in
                    FinancialCard(title: pair.model.name) {
                        ValueRow(label: "Net worth after \(pair.model.assumptions.years) years") { MoneyText(amount: pair.result.finalNetWorth, sensitive: false) }
                        ValueRow(label: "Retirement balance") { MoneyText(amount: pair.result.retirementBalance, sensitive: false) }
                        ValueRow(label: "Debt-free") { Text(pair.result.debtFreeMonth.map { $0 == 0 ? "No debt" : PlanningInput.duration(months: $0) } ?? "Not within the horizon") }
                        ValueRow(label: "Total interest") { MoneyText(amount: pair.result.totalInterest, sensitive: false) }
                        ValueRow(label: "Total contributions") { MoneyText(amount: pair.result.totalContributions, sensitive: false) }
                        ValueRow(label: "Monthly cash flow, year 1") { MoneyText(amount: pair.result.firstYearMonthlyCashFlow, style: .signed, sensitive: false) }
                    }
                }
                FinancialCard {
                    AssumptionsNotice(kind: .projection, lines: ["Each model uses its own assumptions. Differences come only from what you changed between them."])
                }
            }
        }
        .navigationTitle("Compare")
    }
}
