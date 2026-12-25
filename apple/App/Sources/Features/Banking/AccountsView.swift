import SwiftUI
import FinanceDomain
import FinancePersistence

struct AccountsView: View {
    @Environment(AppModel.self) private var model
    @State private var showingNewTransaction = false

    var body: some View {
        List { Group {
            ForEach(model.snapshot.accounts) { view in
                NavigationLink { AccountDetailView(accountId: view.account.id) } label: {
                    HStack {
                        Label {
                            VStack(alignment: .leading) {
                                Text(view.account.name)
                                Text([view.account.institution, view.account.mask.map { "•• \($0)" }].compactMap { $0 }.joined(separator: " "))
                                    .font(.footnote).foregroundStyle(Palette.textSecondary)
                            }
                        } icon: { Image(systemName: view.account.kind.symbol) }
                        Spacer()
                        MoneyText(amount: view.totalValue, style: view.account.accountClass == .liability ? .owed : .plain)
                    }
                    .accessibilityElement(children: .combine)
                }
            }
        }.listRowBackground(Palette.surface) }
        .themedList()
        .navigationTitle("Accounts")
        .toolbar {
            Button { showingNewTransaction = true } label: { Label("New transaction", systemImage: "plus") }
        }
        .sheet(isPresented: $showingNewTransaction) { TransactionFormView() }
    }
}

struct AccountDetailView: View {
    @Environment(AppModel.self) private var model
    let accountId: AccountId

    var body: some View {
        let account = model.ledger.accounts[accountId]
        let balance = Ledger.balance(model.ledger, accountId)
        let rows = Ledger.runningBalances(model.ledger, accountId).reversed()
        let scheduled = model.ledger.transactions.filter { $0.status == .pending && $0.entries.contains { $0.accountId == accountId } }
        List { Group {
            if let account, let balance {
                Section {
                    LabeledContent("Balance") { MoneyText(amount: balance.posted, style: account.accountClass == .liability ? .owed : .plain) }
                    if balance.available != balance.posted {
                        LabeledContent("Available") { MoneyText(amount: balance.available) }
                    }
                    if case .deposit(let t)? = account.terms { LabeledContent("Interest", value: "\(MoneyMath.formatRate(t.apyBps)) APY") }
                    if case .creditCard(let t)? = account.terms {
                        LabeledContent("APR", value: MoneyMath.formatRate(t.aprBps))
                        LabeledContent("Credit limit") { MoneyText(amount: t.creditLimit) }
                        LabeledContent("Utilization", value: "\(CardStatements.utilizationBps(balance: balance.posted, limit: t.creditLimit) / 100)%")
                    }
                    if case .loan(let t)? = account.terms {
                        LabeledContent("APR", value: MoneyMath.formatRate(t.aprBps))
                        LabeledContent("Interest owed today") { MoneyText(amount: TransactionProcessor.accruedLoanInterest(model.ledger, loanAccountId: accountId, asOf: model.today)) }
                    }
                }
                if model.settings.mode == .guided {
                    if account.accountClass != .liability { ExplainSection(conceptId: "posted-vs-available") }
                    if account.kind == .loan { ExplainSection(conceptId: "principal-vs-interest") }
                }
                if account.kind == .creditCard {
                    Section("Statements") {
                        ForEach(CardStatements.statements(model.ledger, accountId, today: model.today).reversed(), id: \.close) { s in
                            VStack(alignment: .leading, spacing: 2) {
                                Text(s.carriedIn ? "Opening balance" : s.month.formatted())
                                Text("Closing \(MoneyFormat.string(s.closingBalance)) · minimum \(MoneyFormat.string(s.minimumDue)) due \(s.due.formatted(.short))")
                                    .font(.footnote).foregroundStyle(Palette.textSecondary)
                                Text(statusText(s.status)).font(.footnote)
                            }
                            .accessibilityElement(children: .combine)
                        }
                    }
                    if model.settings.mode == .guided && account.scope != .challenge {
                        ForEach(["statement-balance", "grace-period", "minimum-payment", "credit-utilization"], id: \.self) { ExplainSection(conceptId: $0) }
                    }
                }
                if !scheduled.isEmpty {
                    Section("Scheduled") {
                        ForEach(scheduled) { t in
                            NavigationLink { TransactionDetailView(transaction: t) } label: { TransactionRow(transaction: t) }
                        }
                    }
                }
                Section("History") {
                    ForEach(Array(rows), id: \.transaction.id) { row in
                        NavigationLink { TransactionDetailView(transaction: row.transaction) } label: {
                            HStack {
                                VStack(alignment: .leading) {
                                    Text(row.transaction.description)
                                    Text(row.transaction.effectiveDate.formatted(.short)).font(.footnote).foregroundStyle(Palette.textSecondary)
                                }
                                Spacer()
                                VStack(alignment: .trailing) {
                                    MoneyText(amount: row.change, style: .signed)
                                    MoneyText(amount: row.balance, font: .footnote)
                                }
                            }
                            .accessibilityElement(children: .combine)
                        }
                    }
                }
            }
        }.listRowBackground(Palette.surface) }
        .themedList()
        .navigationTitle(account?.name ?? "Account")
    }

    private func statusText(_ status: CardStatements.Status) -> String {
        switch status {
        case .noBalance: return "Nothing owed"
        case .open: return "Payment not due yet"
        case .paidInFull: return "Paid in full"
        case .minimumMet: return "Minimum paid; interest applies"
        case .missed: return "Minimum missed; late fee charged"
        }
    }
}

/// Every posting of a transaction, so the double entry is visible.
struct TransactionDetailView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    let transaction: LedgerTransaction
    @State private var confirmReverse = false
    @State private var error: DomainError?
    @State private var reversalKey = UUID().uuidString.lowercased()

    var body: some View {
        List { Group {
            Section {
                LabeledContent("Date", value: transaction.effectiveDate.formatted())
                LabeledContent("Status", value: transaction.status.rawValue.capitalized)
                if let payee = transaction.details?.payee { LabeledContent("Payee", value: payee) }
                if let reason = transaction.voidedReason { LabeledContent("Reason", value: reason) }
            }
            Section("Ledger entries") {
                ForEach(Array(transaction.entries.enumerated()), id: \.offset) { _, entry in
                    HStack {
                        Text(model.ledger.accounts[entry.accountId]?.name ?? entry.accountId)
                        Spacer()
                        Text(entry.direction == .debit ? "Debit" : "Credit").foregroundStyle(Palette.textSecondary)
                        MoneyText(amount: entry.amount)
                    }
                    .accessibilityElement(children: .combine)
                }
            }
            if let error { Section { FieldError(error: error, field: "") } }
            if transaction.status == .pending {
                Button("Cancel scheduled payment", role: .destructive) {
                    if case .failure(let e) = model.cancelScheduled(transaction) { error = e } else { dismiss() }
                }
            } else if case .success = Ledger.canReverse(model.ledger, transaction) {
                Button("Reverse transaction", role: .destructive) { confirmReverse = true }
            }
        }.listRowBackground(Palette.surface) }
        .themedList()
        .navigationTitle(transaction.description)
        // Seeing the balanced debit and credit entries earns "Ledger explorer", as in the web app.
        .onAppear { model.recordMilestone(AppDocument.Milestone.viewedLedgerEntries) }
        .confirmationDialog("Reverse this transaction?", isPresented: $confirmReverse, titleVisibility: .visible) {
            Button("Reverse \(MoneyFormat.string(transaction.entries.filter { $0.direction == .debit }.reduce(.zero) { $0 + $1.amount }))", role: .destructive) {
                if case .failure(let e) = model.reverse(transaction, reason: "Reversed by learner", idempotencyKey: reversalKey) { error = e } else { dismiss() }
            }
        } message: {
            Text("A new, opposite transaction is added. The original stays in the history.")
        }
    }
}
