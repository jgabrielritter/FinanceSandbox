import SwiftUI
import FinanceDomain
import FinancePersistence

/// Planned versus actual for the current simulation month. Actuals always come from the ledger.
struct BudgetView: View {
    @Environment(AppModel.self) private var model
    @State private var editing: Budgeting.LineView?
    @State private var newName = ""
    @State private var newGroup: BudgetGroup = .wants
    @State private var newError: DomainError?
    @State private var created: String?

    var body: some View {
        List { Group {
            if let view = model.budgetView {
                Section {
                    LabeledContent("Planned income") { MoneyText(amount: view.plannedIncome) }
                    LabeledContent("Income so far") { MoneyText(amount: view.actualIncome) }
                    LabeledContent(view.unallocated >= .zero ? "Not yet planned" : "Over-planned") { MoneyText(amount: view.unallocated >= .zero ? view.unallocated : -view.unallocated) }
                    LabeledContent("Cash flow") { MoneyText(amount: view.actualCashFlow, style: .signed) }
                }
                if model.settings.mode == .guided {
                    ExplainSection(conceptId: "cash-flow")
                    ExplainSection(conceptId: "budget-utilization")
                }
                ForEach(view.groups, id: \.group) { group in
                    if !group.lines.isEmpty {
                        Section(group.group.label) {
                            ForEach(group.lines) { line in
                                Button { editing = line } label: { BudgetLineRow(line: line) }
                                    .buttonStyle(.plain)
                                    .accessibilityHint("Change the planned amount")
                                    .accessibilityIdentifier("budget.\(line.category.id)")
                            }
                        }
                    }
                }
                if !view.unplannedSpending.isEmpty {
                    Section("Not in the plan") {
                        ForEach(view.unplannedSpending, id: \.accountId) { item in
                            LabeledContent(item.name) { MoneyText(amount: item.amount) }
                        }
                    }
                }
                Section {
                    TextField("Category name", text: $newName, prompt: Text("For example: Pet care"))
                        .onChange(of: newName) { _, value in newError = nil; if !value.isEmpty { created = nil } }
                        .onSubmit(addCategory)
                    FieldError(error: newError, field: "name")
                    Picker("Group", selection: $newGroup) {
                        Text("Needs").tag(BudgetGroup.needs)
                        Text("Wants").tag(BudgetGroup.wants)
                    }
                    Button("Add category", systemImage: "plus", action: addCategory)
                    if let created { Text(created).font(.footnote).foregroundStyle(Palette.textSecondary) }
                } header: {
                    Text("Add a spending category")
                } footer: {
                    Text("Custom categories get their own ledger expense account, so their actuals are tracked automatically.")
                }
            }
        }.listRowBackground(Palette.surface) }
        .themedList()
        .navigationTitle("Budget, \(model.today.monthKey.formatted())")
        .sheet(item: $editing) { line in PlanLineEditor(line: line) }
        .announce(created)
    }

    private func addCategory() {
        switch model.createBudgetCategory(name: newName, group: newGroup) {
        case .success(let category):
            newError = nil
            newName = ""
            created = "Category “\(category.name)” created. Record purchases in it from the banking screens, and set a plan for it above."
        case .failure(let e):
            newError = e
        }
    }
}

struct BudgetLineRow: View {
    let line: Budgeting.LineView

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            HStack {
                Text(line.category.name)
                Spacer()
                Text("\(MoneyFormat.string(line.actual)) of \(MoneyFormat.string(line.planned))").monospacedDigit()
            }
            if line.planned > .zero {
                ProgressView(value: Double(min(line.utilizationBps, 10_000)), total: 10_000)
                    .tint(line.status == .over ? Palette.negative : line.status == .nearLimit ? Palette.warning : Palette.primary)
            }
            Text(statusText).font(.footnote).foregroundStyle(Palette.textSecondary)
        }
        // A plain-style button only reacts where something is drawn; without this, tapping the
        // empty middle of the row (between the name and the amounts) did nothing.
        .contentShape(Rectangle())
        .accessibilityElement(children: .combine)
    }

    private var statusText: String {
        switch line.status {
        case .onTrack: return "On track"
        case .nearLimit: return "Close to the plan"
        case .over: return "Over by \(MoneyFormat.string(-line.remaining))"
        case .unplanned: return "Spent without a plan"
        case .notStarted: return line.planned > .zero ? "Nothing spent yet" : "No plan"
        }
    }
}

struct PlanLineEditor: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    let line: Budgeting.LineView
    @State private var text = ""
    @State private var error: DomainError?

    var body: some View {
        NavigationStack {
            Form { Group {
                TextField("Planned amount", text: $text, prompt: Text(MoneyMath.toDecimalString(line.planned)))
                    #if os(iOS)
                    .keyboardType(.decimalPad)
                    #endif
                    .accessibilityIdentifier("budget.planned")
                FieldError(error: error, field: "amount")
            }.listRowBackground(Palette.surface) }.themedList()
            .navigationTitle(line.category.name)
            .keyboardDoneButton()
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Save") {
                        guard let amount = MoneyMath.parse(text.isEmpty ? "0" : text) else {
                            error = DomainError(.invalidAmount, "Enter an amount with at most two decimal places", field: "amount")
                            return
                        }
                        if case .failure(let e) = model.setBudgetLine(categoryId: line.category.id, planned: amount) { error = e } else { dismiss() }
                    }
                }
            }
        }
    }
}
