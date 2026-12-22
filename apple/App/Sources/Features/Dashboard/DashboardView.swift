import SwiftUI
import Charts
import FinanceDomain

/// Net worth, cash, cash flow, budget, goals and recent activity: every figure from the ledger.
struct DashboardView: View {
    @Environment(AppModel.self) private var model
    @State private var showingClock = false
    @State private var showingNewTransaction = false

    var body: some View {
        let snapshot = model.snapshot
        List {
            if let notice = model.notice {
                Section {
                    Label(notice, systemImage: "info.circle")
                    Button("Dismiss") { model.notice = nil }
                }
            }
            Section {
                VStack(alignment: .leading, spacing: 6) {
                    HStack {
                        Text("Net worth").font(.headline)
                        Spacer()
                        SimulatedTag()
                    }
                    MoneyText(amount: snapshot.netWorth, font: .system(.largeTitle, design: .serif))
                    Text("As of \(model.today.formatted())").font(.footnote).foregroundStyle(.secondary)
                }
                .accessibilityElement(children: .combine)
                LabeledContent("Cash") { MoneyText(amount: snapshot.cash) }
                LabeledContent("Checking") { MoneyText(amount: snapshot.checking) }
                LabeledContent("Savings") { MoneyText(amount: snapshot.savings) }
                LabeledContent("Investments (at cost until prices are migrated)") { MoneyText(amount: snapshot.investments) }
                LabeledContent("Owed") { MoneyText(amount: snapshot.liabilities, style: .owed) }
                if snapshot.pendingOutflows > .zero {
                    LabeledContent("Scheduled to leave") { MoneyText(amount: snapshot.pendingOutflows) }
                }
            }

            Section("Cash flow (simulated)") {
                CashFlowChart(history: model.cashFlowHistory)
                    .frame(minHeight: 180)
            }

            if let budget = model.budgetView {
                Section("Budget, \(budget.month.formatted())") {
                    LabeledContent("Planned") { MoneyText(amount: budget.totalPlanned) }
                    LabeledContent("Spent and moved") { MoneyText(amount: budget.totalActual) }
                    LabeledContent("Income so far") { MoneyText(amount: budget.actualIncome) }
                }
            }

            if !model.goals.isEmpty {
                Section("Savings goals") {
                    ForEach(model.goals, id: \.goal.id) { progress in
                        VStack(alignment: .leading) {
                            Text(progress.goal.name)
                            ProgressView(value: Double(progress.progressBps), total: 10_000)
                            Text("\(MoneyFormat.string(progress.saved)) of \(MoneyFormat.string(progress.goal.target))").font(.footnote).foregroundStyle(.secondary)
                        }
                        .accessibilityElement(children: .combine)
                    }
                }
            }

            Section("Recent activity") {
                if model.recent.isEmpty {
                    Text("No transactions yet.").foregroundStyle(.secondary)
                }
                ForEach(model.recent) { transaction in
                    NavigationLink { TransactionDetailView(transaction: transaction) } label: { TransactionRow(transaction: transaction) }
                }
            }
        }
        .navigationTitle("Overview")
        .toolbar {
            ToolbarItem(placement: .primaryAction) {
                Button { showingNewTransaction = true } label: { Label("New transaction", systemImage: "plus") }
            }
            ToolbarItem {
                Button { showingClock = true } label: { Label("Move the clock", systemImage: "calendar.badge.clock") }
            }
        }
        .sheet(isPresented: $showingNewTransaction) { TransactionFormView() }
        .sheet(isPresented: $showingClock) { ClockSheet() }
        .onReceive(NotificationCenter.default.publisher(for: .newTransaction)) { _ in showingNewTransaction = true }
    }
}

/// Income and spending by month, with a spoken summary and an audio graph for VoiceOver.
struct CashFlowChart: View {
    let history: [MonthlyCashFlow]

    var body: some View {
        Chart {
            ForEach(history, id: \.month) { month in
                BarMark(x: .value("Month", month.month.formatted(.short)), y: .value("Dollars", Double(month.income.rawValue) / 100))
                    .foregroundStyle(by: .value("Series", "Income"))
                    .position(by: .value("Series", "Income"))
                BarMark(x: .value("Month", month.month.formatted(.short)), y: .value("Dollars", Double(month.spending.rawValue) / 100))
                    .foregroundStyle(by: .value("Series", "Spending"))
                    .position(by: .value("Series", "Spending"))
            }
        }
        .chartForegroundStyleScale(["Income": Palette.series[0], "Spending": Palette.series[1]])
        .accessibilityLabel("Income and spending by month, simulated")
        .accessibilityValue(summary)
    }

    private var summary: String {
        history.map { "\($0.month.formatted()): income \(MoneyFormat.string($0.income)), spending \(MoneyFormat.string($0.spending))" }.joined(separator: "; ")
    }
}

struct TransactionRow: View {
    @Environment(AppModel.self) private var model
    let transaction: LedgerTransaction

    var body: some View {
        let flow = FinancialSummary.displayFlow(model.ledger, transaction)
        HStack {
            VStack(alignment: .leading) {
                Text(transaction.description)
                HStack(spacing: 4) {
                    Text(transaction.effectiveDate.formatted(.short))
                    if transaction.status != .posted { Text("· \(transaction.status == .pending ? "Scheduled" : "Cancelled")") }
                }
                .font(.footnote)
                .foregroundStyle(.secondary)
            }
            Spacer()
            MoneyText(amount: flow.amount, style: flow.direction == .internalMove ? .plain : .signed)
        }
        .accessibilityElement(children: .combine)
    }
}
