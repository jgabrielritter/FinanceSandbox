import SwiftUI
import FinanceDomain
import FinancePersistence
import FinancePresentation

/// Create or edit a savings goal: a name, one of the learner's cash accounts and a target.
/// Progress is never entered here; it is the account's posted balance in the ledger.
struct GoalEditorView: View {
    enum Mode: Identifiable, Hashable {
        case new
        case edit(SavingsGoal)
        var id: String {
            switch self {
            case .new: return "new"
            case .edit(let goal): return goal.id
            }
        }
    }

    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    let mode: Mode
    @State private var name = ""
    @State private var accountId: AccountId = ""
    @State private var target = ""
    @State private var error: DomainError?
    @State private var confirmingDelete = false
    @State private var loaded = false

    private var existing: SavingsGoal? { if case .edit(let goal) = mode { return goal }; return nil }

    var body: some View {
        NavigationStack {
            Form { Group {
                Section {
                    TextField("Name", text: $name, prompt: Text("Emergency fund, new laptop…"))
                        .accessibilityIdentifier("goal.name")
                    FieldError(error: error?.field == "name" ? error : nil, field: "name")
                    Picker("Account", selection: $accountId) {
                        ForEach(model.goalAccounts) { account in Text(account.name).tag(account.id) }
                    }
                    FieldError(error: error?.field == "accountId" ? error : nil, field: "accountId")
                    CentsTextField(label: "Target", text: $target)
                        .accessibilityIdentifier("goal.target")
                    FieldError(error: error?.field == "target" ? error : nil, field: "target")
                } footer: {
                    Text("Progress is the account’s balance in the simulation. Goals that use the same account share its balance.")
                }
                if let existing, existing.id != AppDocument.emergencyGoalId {
                    Section {
                        Button("Delete goal", role: .destructive) { confirmingDelete = true }
                            .accessibilityIdentifier("goal.delete")
                    }
                }
                if let error, error.field == nil { Section { FieldError(error: error, field: "general") } }
            }.listRowBackground(Palette.surface) }.themedList()
            .navigationTitle(existing == nil ? "New goal" : "Edit goal")
            .keyboardDoneButton()
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Save") { save() }.accessibilityIdentifier("goal.save")
                }
            }
            .confirmationDialog("Delete “\(existing?.name ?? "")”?", isPresented: $confirmingDelete, titleVisibility: .visible) {
                Button("Delete goal", role: .destructive) {
                    guard let existing else { return }
                    if case .failure(let e) = model.deleteGoal(existing) { error = e } else { dismiss() }
                }
                .accessibilityIdentifier("goal.delete.confirm")
                Button("Keep goal", role: .cancel) {}
            } message: {
                Text("The goal is removed. The account and its money are not affected.")
            }
            .onAppear(perform: load)
        }
    }

    private func load() {
        guard !loaded else { return }
        loaded = true
        if let existing {
            name = existing.name
            accountId = existing.accountId
            target = MoneyMath.toDecimalString(existing.target)
        } else {
            accountId = model.goalAccounts.first { $0.kind == .savings }?.id ?? model.goalAccounts.first?.id ?? ""
        }
    }

    private func save() {
        guard let amount = MoneyMath.parse(target) else {
            error = DomainError(.invalidAmount, "Enter a target such as 1500 or 1500.00", field: "target")
            return
        }
        let result: DomainResult<SavingsGoal>
        if let existing {
            result = model.updateGoal(existing, name: name, accountId: accountId, target: amount)
        } else {
            result = model.createGoal(name: name, accountId: accountId, target: amount)
        }
        switch result {
        case .failure(let e): error = e
        case .success: dismiss()
        }
    }
}
