import SwiftUI
import FinanceDomain
import FinancePersistence
import FinancePresentation

/// Personal finance in one place: net worth and what makes it up, every account, this month's
/// budget, savings goals and cash flow. The full Accounts and Budget screens are one tap away.
struct MoneyView: View {
    @Environment(AppModel.self) private var model
    @State private var newTransaction: TransactionFormView.Kind?
    @State private var showingClock = false
    @State private var editingGoal: GoalEditorView.Mode?

    var body: some View {
        let snapshot = model.snapshot
        let history = model.cashFlowHistory
        let thisMonth = history.last
        CardPage {
            VStack(alignment: .leading, spacing: Spacing.xs) {
                HStack {
                    Text("Net worth").font(AppFont.label).foregroundStyle(Palette.textSecondary)
                    SimulatedTag()
                }
                MoneyText(amount: snapshot.netWorth, font: AppFont.hero)
                Text("What you own minus what you owe, as of \(model.today.formatted())").font(AppFont.caption).foregroundStyle(Palette.textSecondary)
            }
            MetricGrid {
                MetricTile(label: "Checking") { MoneyText(amount: snapshot.checking) }
                MetricTile(label: "Savings") { MoneyText(amount: snapshot.savings) }
                MetricTile(label: "Investments", detail: "Synthetic prices") { MoneyText(amount: snapshot.investments) }
                MetricTile(label: "Owed", detail: "Cards and loans") { MoneyText(amount: snapshot.liabilities, style: .owed) }
                if let thisMonth {
                    MetricTile(label: "Income, \(thisMonth.month.formatted(.short))") { MoneyText(amount: thisMonth.income) }
                    MetricTile(label: "Spending, \(thisMonth.month.formatted(.short))") { MoneyText(amount: thisMonth.spending) }
                }
            }
            HStack(spacing: Spacing.s) {
                Button("Record") { newTransaction = .purchase }.buttonStyle(PrimaryButtonStyle())
                Button("Transfer") { newTransaction = .transfer }.buttonStyle(SecondaryButtonStyle())
                Button { showingClock = true } label: { Image(systemName: "calendar.badge.clock") }
                    .buttonStyle(SecondaryButtonStyle(fullWidth: false))
                    .accessibilityLabel("Move the clock")
            }
            NavigationLink { AnalyticsView() } label: {
                Label("Spending and income by period", systemImage: "chart.pie")
                    .frame(maxWidth: .infinity, alignment: .leading)
            }
            .buttonStyle(SecondaryButtonStyle())
            .accessibilityIdentifier("money.analytics")
            FinancialCard {
                HStack {
                    Text("Accounts").font(AppFont.sectionTitle).accessibilityAddTraits(.isHeader)
                    Spacer()
                    NavigationLink { AccountsView() } label: { Label("All accounts", systemImage: "chevron.right").labelStyle(TrailingIconLabelStyle()) }
                        .font(AppFont.label)
                }
                ForEach(Array(snapshot.accounts.enumerated()), id: \.element.id) { index, view in
                    NavigationLink { AccountDetailView(accountId: view.account.id) } label: {
                        HStack(spacing: Spacing.m) {
                            IconBadge(symbol: view.account.kind.symbol)
                            VStack(alignment: .leading, spacing: Spacing.xxs) {
                                Text(view.account.name).font(AppFont.body).foregroundStyle(Palette.textPrimary)
                                Text([view.account.institution, view.account.mask.map { "•• \($0)" }].compactMap { $0 }.joined(separator: " "))
                                    .font(AppFont.caption).foregroundStyle(Palette.textSecondary)
                            }
                            Spacer()
                            MoneyText(amount: view.totalValue, style: view.account.accountClass == .liability ? .owed : .plain, font: AppFont.smallNumber)
                        }
                        .padding(.vertical, Spacing.xxs)
                        .contentShape(Rectangle())
                        .accessibilityElement(children: .combine)
                    }
                    .buttonStyle(.plain)
                    .accessibilityIdentifier("account.\(view.account.id)")
                    if index < snapshot.accounts.count - 1 { Divider().overlay(Palette.separator) }
                }
            }
            if let budget = model.budgetView {
                NavigationLink { BudgetView() } label: { BudgetProgressCard(budget: budget) }
                    .buttonStyle(.plain)
                    .accessibilityIdentifier("money.budget")
                BudgetGroupsCard(budget: budget)
            }
            if let job = model.employment {
                NavigationLink { EmploymentView() } label: {
                    FinancialCard(title: "Paycheck") {
                        HStack {
                            VStack(alignment: .leading, spacing: Spacing.xxs) {
                                Text(job.employer).font(AppFont.body)
                                Text("\(job.schedule?.label ?? "Every \(job.everyDays) days") · next payday \(job.nextPayday.formatted())")
                                    .font(AppFont.caption).foregroundStyle(Palette.textSecondary)
                            }
                            Spacer()
                            MoneyText(amount: job.takeHomePerPaycheck)
                            Image(systemName: "chevron.right").font(.footnote).foregroundStyle(Palette.textSecondary).accessibilityHidden(true)
                        }
                        .accessibilityElement(children: .combine)
                    }
                }
                .buttonStyle(.plain)
                .accessibilityHint("See and change your job and pay")
                .accessibilityIdentifier("money.paycheck")
            }
            FinancialCard(title: "Savings goals") {
                if model.goals.isEmpty { Text(ContentStandards.Empty.goals).font(AppFont.detail).foregroundStyle(Palette.textSecondary) }
                ForEach(model.goals, id: \.goal.id) { progress in
                    Button { editingGoal = .edit(progress.goal) } label: {
                        GoalProgressRow(progress: progress, accountName: model.ledger.accounts[progress.goal.accountId]?.name,
                                        sharedWith: model.goals.filter { $0.goal.accountId == progress.goal.accountId }.count - 1)
                    }
                    .buttonStyle(.plain)
                    .accessibilityHint("Edit this goal")
                    .accessibilityIdentifier("goal.\(progress.goal.id)")
                }
                if model.goals.count < AppDocument.maxGoals {
                    Button { editingGoal = .new } label: { Label("Add a goal", systemImage: "plus.circle") }
                        .accessibilityIdentifier("goal.add")
                }
            }
            FinancialCard(title: "Cash flow", subtitle: "Income and spending by month, simulated") {
                CashFlowChart(history: history).frame(height: Layout.compactChartHeight)
            }
            FinancialCard(title: "Recent activity") {
                if model.recent.isEmpty { Text(ContentStandards.Empty.activity).font(AppFont.detail).foregroundStyle(Palette.textSecondary) }
                ForEach(model.recent) { transaction in
                    NavigationLink { TransactionDetailView(transaction: transaction) } label: { TransactionRow(transaction: transaction) }
                        .buttonStyle(.plain)
                }
            }
        }
        .navigationTitle("Money")
        .toolbar {
            ToolbarItem(placement: .primaryAction) {
                Button { newTransaction = .purchase } label: { Label("New transaction", systemImage: "plus") }
            }
        }
        .sheet(item: $newTransaction) { kind in TransactionFormView(kind: kind) }
        .sheet(isPresented: $showingClock) { ClockSheet() }
        .sheet(item: $editingGoal) { mode in GoalEditorView(mode: mode) }
    }
}

/// Planned versus actual for each budget group (needs, wants, savings, debt), as bars with words.
private struct BudgetGroupsCard: View {
    let budget: Budgeting.View

    var body: some View {
        let groups = budget.groups.filter { $0.planned > .zero || $0.actual > .zero }
        if !groups.isEmpty {
            FinancialCard(title: "By group") {
                ForEach(groups, id: \.group) { group in
                    let ratio = group.planned > .zero ? Double(group.actual.rawValue) / Double(group.planned.rawValue) : 1
                    let over = group.planned > .zero && group.actual > group.planned
                    VStack(alignment: .leading, spacing: Spacing.xs) {
                        HStack {
                            Text(group.group.label).font(AppFont.body)
                            Spacer()
                            Text("\(ThemeManager.shared.hideBalances ? "••••" : MoneyFormat.string(group.actual)) of \(MoneyFormat.string(group.planned))")
                                .font(AppFont.smallNumber).foregroundStyle(over ? Palette.warning : Palette.textSecondary)
                        }
                        ProgressBar(fraction: min(ratio, 1), tint: over ? Palette.warning : Palette.accent)
                        if over { Text("Over plan").font(AppFont.caption).foregroundStyle(Palette.warning) }
                    }
                    .accessibilityElement(children: .combine)
                }
            }
        }
    }
}
