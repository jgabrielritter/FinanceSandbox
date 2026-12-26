import SwiftUI
#if canImport(UIKit)
import UIKit
#endif
import FinanceDomain

/// Deposits, transfers, purchases, bills, card and loan payments.
/// The idempotency key is made once per form, so a double tap posts one transaction.
struct TransactionFormView: View {
    enum Kind: String, CaseIterable, Identifiable {
        case purchase = "Purchase", deposit = "Deposit", transfer = "Transfer", bill = "Pay a bill", card = "Pay a card", loan = "Pay a loan"
        var id: String { rawValue }
    }

    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    @State private var kind: Kind = .purchase
    @State private var amountText = ""
    @State private var from: AccountId = ""
    @State private var to: AccountId = ""
    @State private var category: AccountId = SystemAccounts.Spending.groceries
    @State private var payee = ""
    @State private var schedule = false
    /// Days after today in the simulation (bills are scheduled on the simulation calendar, not the real one).
    @State private var scheduleDays = 7
    @State private var error: DomainError?
    @State private var confirming = false
    @State private var idempotencyKey = UUID().uuidString.lowercased()

    init(kind: Kind = .purchase) {
        _kind = State(initialValue: kind)
    }

    var body: some View {
        NavigationStack {
            Form { Group {
                Picker("Type", selection: $kind) { ForEach(Kind.allCases) { Text($0.rawValue).tag($0) } }
                    .accessibilityIdentifier("transaction.kind")
                Section {
                    TextField("Amount", text: $amountText, prompt: Text("0.00"))
                        #if os(iOS)
                        .keyboardType(.decimalPad)
                        #endif
                        .accessibilityLabel("Amount")
                        .accessibilityHint("In dollars, for example 24.99")
                        .accessibilityIdentifier("transaction.amount")
                    FieldError(error: error, field: "amount")
                    accountPicker("From", selection: $from, kinds: fromKinds).accessibilityIdentifier("transaction.from")
                    FieldError(error: error, field: "fromAccountId")
                    if let toKinds { accountPicker(kind == .card ? "Card" : kind == .loan ? "Loan" : "To", selection: $to, kinds: toKinds).accessibilityIdentifier("transaction.to") }
                    if kind == .purchase || kind == .bill {
                        Picker("Category", selection: $category) { ForEach(model.spendingCategories) { Text($0.name).tag($0.id) } }
                        TextField(kind == .bill ? "Payee" : "Paid to", text: $payee)
                        FieldError(error: error, field: "payee")
                    }
                    if kind == .bill {
                        Toggle("Schedule for later", isOn: $schedule)
                        if schedule { Stepper("Pay on \(model.today.adding(days: scheduleDays).formatted())", value: $scheduleDays, in: 1...365) }
                    }
                }
                if let error, error.field == nil { Section { FieldError(error: error, field: "") } }
                Section { Text("All money here is simulated.").font(.footnote).foregroundStyle(Palette.textSecondary) }
            }.listRowBackground(Palette.surface) }.themedList()
            .navigationTitle("New transaction")
            .keyboardDoneButton()
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) { Button("Review") { review() } }
            }
            .onChange(of: kind) { _, _ in from = ""; to = ""; error = nil; idempotencyKey = UUID().uuidString.lowercased() }
            .confirmationDialog("Post this transaction?", isPresented: $confirming, titleVisibility: .visible) {
                Button("Post \(MoneyMath.parse(amountText).map { MoneyFormat.string($0) } ?? "")") { submit() }
            }
        }
    }

    private var fromKinds: Set<AccountKind> {
        switch kind {
        case .purchase: return AccountRules.cashKinds.union([.creditCard])
        case .deposit: return AccountRules.cashKinds
        case .transfer: return AccountRules.transferableKinds
        case .bill, .card, .loan: return [.checking, .savings]
        }
    }

    private var toKinds: Set<AccountKind>? {
        switch kind {
        case .transfer: return AccountRules.transferableKinds.union([.retirementCash])
        case .card: return [.creditCard]
        case .loan: return [.loan]
        default: return nil
        }
    }

    private func accountPicker(_ title: String, selection: Binding<AccountId>, kinds: Set<AccountKind>) -> some View {
        Picker(title, selection: selection) {
            Text("Choose…").tag("")
            ForEach(model.accounts(kinds)) { Text($0.name).tag($0.id) }
        }
    }

    private func review() {
        guard let amount = MoneyMath.parse(amountText), amount > .zero else {
            error = DomainError(.invalidAmount, "Enter an amount greater than $0.00, with at most two decimal places", field: "amount")
            return
        }
        error = nil
        if model.document?.settings.confirmTransactions ?? true { confirming = true } else { submit() }
    }

    private func submit() {
        guard let amount = MoneyMath.parse(amountText) else { return }
        let action: FinancialCommand.Action
        switch kind {
        case .purchase: action = .expense(fromAccountId: from, amount: amount, categoryAccountId: category, payee: payee)
        case .deposit: action = .deposit(accountId: from, amount: amount)
        case .transfer: action = .transfer(fromAccountId: from, toAccountId: to, amount: amount)
        case .bill:
            let date = schedule ? model.today.adding(days: scheduleDays) : nil
            action = .billPayment(fromAccountId: from, amount: amount, categoryAccountId: category, payee: payee, scheduledDate: date)
        case .card: action = .creditCardPayment(fromAccountId: from, cardAccountId: to, amount: amount)
        case .loan: action = .loanPayment(fromAccountId: from, loanAccountId: to, amount: amount)
        }
        switch model.post(action, idempotencyKey: idempotencyKey) {
        case .success:
            #if os(iOS)
            UINotificationFeedbackGenerator().notificationOccurred(.success)
            #endif
            dismiss()
        case .failure(let e):
            error = e
        }
    }
}

/// Moves the simulation forward, posting payroll, scheduled bills, interest and card charges.
struct ClockSheet: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    @State private var days = 7
    @State private var error: DomainError?
    @State private var result: String?

    var body: some View {
        NavigationStack {
            Form { Group {
                Section {
                    LabeledContent("Today in the simulation", value: model.today.formatted())
                    Stepper("Move forward \(days) day\(days == 1 ? "" : "s")", value: $days, in: 1...SimulationClock.maxDaysPerAdvance)
                    LabeledContent("New date", value: model.today.adding(days: days).formatted())
                }
                if let error { Section { FieldError(error: error, field: "") } }
                if let result { Section { Text(result) } }
            }.listRowBackground(Palette.surface) }.themedList()
            .navigationTitle("Move the clock")
            .announce(result)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Done") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Move forward") {
                        switch model.advanceClock(to: model.today.adding(days: days)) {
                        case .success(let s): result = "\(s.posted.count) automatic postings, \(s.settled.count) scheduled payments settled, \(s.returned.count) returned."; error = nil
                        case .failure(let e): error = e
                        }
                    }
                }
            }
        }
    }
}
