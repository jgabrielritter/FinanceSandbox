import SwiftUI
import Charts
import FinanceDomain
import FinancePersistence
import FinancePresentation

/// Home: the learner's whole simulated financial picture, most important first. Net worth leads;
/// the investments chart, shortcuts, highlights, money, learning and discovery follow. Every figure
/// comes from the ledger and the engine (`AppModel`), never from sample data.
struct DashboardView: View {
    @Environment(AppModel.self) private var model
    @Environment(AppRouter.self) private var router
    @State private var showingClock = false
    @State private var newTransaction: TransactionFormView.Kind?
    @State private var ticket: TicketRequest?
    @State private var transfer: TransferRequest?
    @State private var range: ChartRange?
    @State private var selection: ChartPoint?
    @State private var message: String?
    @State private var customizing = false

    var body: some View {
        let snapshot = model.snapshot
        let investing = model.investingSnapshot
        let overview = investing.overview
        CardPage {
            if let notice = model.notice {
                Banner(kind: .info, message: notice) { model.notice = nil }
            }
            if let message {
                Banner(kind: .success, message: message) { self.message = nil }
            }
            // Cards in the learner's chosen order (Customize Home); net worth always shows.
            ForEach(model.planning.dashboard.visible) { card in
                homeCard(card, snapshot: snapshot, investing: investing, overview: overview)
            }
        }
        .navigationTitle("Home")
        .toolbar {
            ToolbarItem(placement: .primaryAction) {
                Button { newTransaction = .purchase } label: { Label("New transaction", systemImage: "plus") }
            }
            ToolbarItem {
                Button { showingClock = true } label: { Label("Move the clock", systemImage: "calendar.badge.clock") }
            }
            ToolbarItem {
                HideBalancesButton()
            }
            ToolbarItem(placement: .secondaryAction) {
                Button { customizing = true } label: { Label("Customize Home", systemImage: "slider.horizontal.3") }
                    .accessibilityIdentifier("home.customize")
            }
        }
        .sheet(isPresented: $customizing) { CustomizeHomeView() }
        .sheet(item: $newTransaction) { kind in TransactionFormView(kind: kind) }
        .sheet(isPresented: $showingClock) { ClockSheet() }
        .sheet(item: $ticket) { request in OrderTicketView(request: request) { message = $0 } }
        .sheet(item: $transfer) { request in MoneyTransferView(request: request) { message = $0 } }
        .onReceive(NotificationCenter.default.publisher(for: .newTransaction)) { _ in newTransaction = .purchase }
        .motion(Motion.modal, value: message)
        .motion(Motion.modal, value: model.notice)
        .announce(message)
    }

    @ViewBuilder
    private func homeCard(_ card: DashboardLayout.Card, snapshot: FinancialSummary.Snapshot, investing: AppModel.InvestingSnapshot, overview: PortfolioOverview) -> some View {
        switch card {
        case .overview:
            AccountOverview(snapshot: snapshot, overview: overview, today: model.today)
        case .investmentsChart:
            if investing.combinedHistory.count >= 2 {
                investmentsChart(investing.combinedHistory, latest: overview.totalValue)
            }
        case .quickActions:
            QuickActions(overview: overview,
                         buy: { ticket = TicketRequest(account: preferredAccount(overview, selling: false), side: .buy) },
                         sell: { ticket = TicketRequest(account: preferredAccount(overview, selling: true), side: .sell) },
                         transfer: {
                             if overview.accounts.contains(.brokerage) { transfer = TransferRequest(account: .brokerage, direction: .in) } else { newTransaction = .transfer }
                         },
                         record: { newTransaction = .purchase },
                         clock: { showingClock = true },
                         portfolio: { router.section = .investing })
        case .highlights:
            Highlights(overview: overview)
        case .money:
            MoneyCards(snapshot: snapshot)
        case .learning:
            LearningPathCard()
        case .health:
            HealthScoreCard(result: model.healthScore)
        case .plan:
            PlanHubCard()
        case .progress:
            ProgressCard()
        case .discovery:
            DiscoveryFeed(investing: investing)
        }
    }

    private func investmentsChart(_ points: [ChartPoint], latest: Cents) -> some View {
        let available = ChartRange.available(dates: points.map(\.date), today: model.today)
        let preferred = ThemeManager.shared.preferences.defaultChartRange
        let current = range.flatMap { available.contains($0) ? $0 : nil } ?? ChartRange.resolve(preferred, available: available) ?? .all
        let visible = ChartSeries.slice(points, range: current, today: model.today)
        return FinancialCard {
            ChartHeader(title: "Investments", points: visible, selection: selection, range: current, latest: selection == nil ? latest : nil)
            PerformanceChart(points: visible, selection: $selection, accessibilityTitle: "Investments value, \(current.spokenLabel)")
            TimeframePicker(ranges: available, selection: Binding(get: { current }, set: { range = $0; selection = nil }))
            Text("Your brokerage account and retirement plan at each weekday’s synthetic close. \(ChartRange.unavailableExplanation)")
                .font(AppFont.caption).foregroundStyle(Palette.textSecondary)
        }
    }

    private func preferredAccount(_ overview: PortfolioOverview, selling: Bool) -> InvestAccount {
        if selling {
            for account in [InvestAccount.brokerage, .retirement] where model.investingSnapshot.view(account)?.holdings.isEmpty == false { return account }
        }
        return overview.accounts.contains(.brokerage) ? .brokerage : .retirement
    }
}

/// The eye button: masks balances everywhere until it is tapped again.
struct HideBalancesButton: View {
    var body: some View {
        let hidden = ThemeManager.shared.hideBalances
        Button {
            ThemeManager.shared.update { $0.hideBalances.toggle() }
        } label: {
            Label(hidden ? "Show balances" : "Hide balances", systemImage: hidden ? "eye.slash" : "eye")
                .contentTransition(.symbolEffect(.replace))
        }
        .haptic(.selectionChange, trigger: hidden)
    }
}

/// Net worth first and largest, then today's investment move and the figures behind it.
private struct AccountOverview: View {
    let snapshot: FinancialSummary.Snapshot
    let overview: PortfolioOverview
    let today: SimDate

    var body: some View {
        VStack(alignment: .leading, spacing: Spacing.m) {
            VStack(alignment: .leading, spacing: Spacing.xs) {
                HStack(spacing: Spacing.s) {
                    Text("Net worth").font(AppFont.label).foregroundStyle(Palette.textSecondary)
                    SimulatedTag()
                    Spacer()
                    SimulatedMarketPill(today: today)
                }
                MoneyText(amount: snapshot.netWorth, font: AppFont.hero)
                    .valueChangeHighlight(snapshot.netWorth.rawValue)
                    .accessibilityIdentifier("home.netWorth")
                if let change = overview.dayChange {
                    PerformanceLabel(amount: change, bps: overview.dayChangeBps, caption: "investments since the previous close")
                }
                Text("As of \(today.formatted()) in the simulation").font(AppFont.caption).foregroundStyle(Palette.textSecondary)
                if snapshot.netWorth < .zero {
                    Label(ContentStandards.Simulation.negativeNetWorth, systemImage: "info.circle")
                        .font(AppFont.caption).foregroundStyle(Palette.textSecondary)
                        .accessibilityIdentifier("home.negativeNetWorthNote")
                }
            }
            MetricGrid {
                MetricTile(label: "Portfolio value", detail: overview.accounts.isEmpty ? "No investment account yet" : "Cash plus investments") {
                    MoneyText(amount: overview.totalValue)
                }
                MetricTile(label: "Cash available", detail: "Checking, savings and cash") {
                    MoneyText(amount: snapshot.cash)
                }
                MetricTile(label: "Overall return", detail: overview.totalReturnBps.map { "\(PerformanceText.percent(bps: $0)) on \(ThemeManager.shared.hideBalances ? "your" : MoneyFormat.string(overview.invested)) invested" } ?? "Nothing invested yet") {
                    MoneyText(amount: overview.unrealizedGain, style: .signed)
                }
                MetricTile(label: "Owed", detail: snapshot.pendingOutflows > .zero ? "\(MoneyFormat.string(snapshot.pendingOutflows)) scheduled to leave" : "Cards and loans") {
                    MoneyText(amount: snapshot.liabilities)
                }
            }
        }
    }
}

/// Shortcuts to things the app can do now. Buy and Sell appear only when an investment account is
/// open (and Sell only with something to sell).
private struct QuickActions: View {
    let overview: PortfolioOverview
    let buy: () -> Void
    let sell: () -> Void
    let transfer: () -> Void
    let record: () -> Void
    let clock: () -> Void
    let portfolio: () -> Void

    var body: some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(alignment: .top, spacing: Spacing.m) {
                if !overview.accounts.isEmpty {
                    QuickActionButton(title: ContentStandards.Actions.buy, symbol: "plus", action: buy)
                    if overview.holdingCount > 0 { QuickActionButton(title: ContentStandards.Actions.sell, symbol: "minus", action: sell) }
                }
                QuickActionButton(title: ContentStandards.Actions.transfer, symbol: "arrow.left.arrow.right", action: transfer)
                NavigationLink { DiscoverView(initialFilter: .watchlist) } label: {
                    QuickActionLabel(title: "Watchlist", symbol: "checkmark.circle")
                }
                .buttonStyle(PressableButtonStyle())
                QuickActionButton(title: "Portfolio", symbol: "chart.pie", action: portfolio)
                QuickActionButton(title: "Record", symbol: "square.and.pencil", action: record)
                QuickActionButton(title: "Move clock", symbol: "calendar.badge.clock", action: clock)
            }
            .padding(.vertical, Spacing.xs)
        }
        .scrollClipDisabled()
    }
}

/// The visual of a quick action, for use inside a NavigationLink.
struct QuickActionLabel: View {
    let title: String
    let symbol: String

    var body: some View {
        VStack(spacing: Spacing.xs) {
            IconBadge(symbol: symbol, size: .large)
            Text(title).font(AppFont.caption.weight(.medium)).foregroundStyle(Palette.textPrimary)
        }
        .frame(minWidth: 64)
        .accessibilityElement(children: .combine)
    }
}

/// Top performer, biggest decliner, invested total, cash share and recent activity.
private struct Highlights: View {
    @Environment(AppModel.self) private var model
    let overview: PortfolioOverview

    var body: some View {
        SectionHeader("Highlights")
        MetricGrid {
            moverTile("Top performer today", overview.topMover, empty: "No holding is up since the previous close")
            moverTile("Biggest decliner today", overview.biggestDecliner, empty: "No holding is down since the previous close")
            MetricTile(label: "Total invested", detail: overview.holdingCount == 0 ? ContentStandards.Empty.portfolio : "\(overview.holdingCount) holding\(overview.holdingCount == 1 ? "" : "s"), at cost") {
                MoneyText(amount: overview.invested)
            }
            MetricTile(label: "Cash in investment accounts", detail: overview.cashShareBps.map { "\(MoneyMath.formatRate($0, digits: 1)) of the accounts" } ?? "No investment account yet") {
                MoneyText(amount: overview.cash)
            }
        }
        FinancialCard(title: "Recent activity") {
            let recent = Array(model.recent.prefix(4))
            if recent.isEmpty {
                Text(ContentStandards.Empty.activity).font(AppFont.detail).foregroundStyle(Palette.textSecondary)
            }
            ForEach(recent) { transaction in
                NavigationLink { TransactionDetailView(transaction: transaction) } label: { TransactionRow(transaction: transaction) }
                    .buttonStyle(.pressableRow)
            }
            NavigationLink { AccountsView() } label: { Label("All accounts and activity", systemImage: "chevron.right").labelStyle(TrailingIconLabelStyle()) }
                .font(AppFont.label)
        }
    }

    @ViewBuilder private func moverTile(_ label: String, _ mover: PortfolioOverview.Mover?, empty: String) -> some View {
        if let mover {
            NavigationLink { SecurityView(instrumentId: mover.instrument.id) } label: {
                MetricTile(label: label, detail: "\(mover.instrument.name)\(mover.account == .retirement ? " · retirement plan" : "")") {
                    HStack(spacing: Spacing.xs) {
                        Text(mover.instrument.symbol).foregroundStyle(Palette.textPrimary)
                        ChangeText(bps: mover.dayChangeBps, digits: 2)
                    }
                }
            }
            .buttonStyle(.pressableCard(cornerRadius: Radius.control))
        } else {
            MetricTile(label: label, detail: empty) { Text("—").foregroundStyle(Palette.textSecondary) }
        }
    }
}

/// Personal finance on Home: cash flow, this month's budget and savings goals.
private struct MoneyCards: View {
    @Environment(AppModel.self) private var model
    @Environment(AppRouter.self) private var router
    let snapshot: FinancialSummary.Snapshot

    var body: some View {
        SectionHeader(title: "Money") {
            Button("Open Money") { router.section = .money }
        }
        FinancialCard(title: "Cash flow", subtitle: "Income and spending by month, simulated") {
            CashFlowChart(history: model.cashFlowHistory).frame(height: Layout.compactChartHeight)
        }
        if let budget = model.budgetView {
            NavigationLink { BudgetView() } label: { BudgetProgressCard(budget: budget) }
                .buttonStyle(.pressableCard)
        }
        if !model.goals.isEmpty {
            FinancialCard(title: "Savings goals") {
                ForEach(model.goals, id: \.goal.id) { GoalProgressRow(progress: $0) }
            }
        }
    }
}

/// Planned versus spent for the month, with a bar that says over or under in words.
struct BudgetProgressCard: View {
    let budget: Budgeting.View

    var body: some View {
        let planned = budget.totalPlanned
        let spent = budget.totalActual
        let ratio = planned > .zero ? min(Double(spent.rawValue) / Double(planned.rawValue), 1.5) : 0
        let over = planned > .zero && spent > planned
        FinancialCard(title: "Budget, \(budget.month.formatted())") {
            HStack(alignment: .firstTextBaseline) {
                MoneyText(amount: spent, font: AppFont.metric)
                Text("of \(ThemeManager.shared.hideBalances ? "••••" : MoneyFormat.string(planned)) planned").font(AppFont.detail).foregroundStyle(Palette.textSecondary)
                Spacer()
                StatusPill(text: over ? "Over plan" : planned > .zero ? "On plan" : "No plan yet", symbol: over ? "exclamationmark.triangle.fill" : "checkmark", tone: over ? .warning : .neutral)
            }
            ProgressBar(fraction: ratio, tint: over ? Palette.warning : Palette.accent)
                .accessibilityLabel("Budget used")
                .accessibilityValue(planned > .zero ? "\(Int(ratio * 100)) percent of plan\(over ? ", over plan" : "")" : "No plan for this month")
            HStack {
                Text("Income so far").foregroundStyle(Palette.textSecondary)
                Spacer()
                MoneyText(amount: budget.actualIncome, font: AppFont.smallNumber)
            }
            .font(AppFont.detail)
        }
    }
}

struct GoalProgressRow: View {
    let progress: FinancialSummary.GoalProgress
    /// The account whose balance the goal tracks, shown when given.
    var accountName: String? = nil
    /// How many other goals track the same account (they share its balance; nothing is split).
    var sharedWith: Int = 0

    var body: some View {
        VStack(alignment: .leading, spacing: Spacing.xs) {
            HStack {
                Text(progress.goal.name).font(AppFont.body)
                Spacer()
                Text(MoneyMath.formatRate(progress.progressBps, digits: 0)).font(AppFont.smallNumber).foregroundStyle(Palette.textSecondary)
            }
            ProgressBar(fraction: Double(progress.progressBps) / 10_000, tint: Palette.accent)
            Text("\(ThemeManager.shared.hideBalances ? "••••" : MoneyFormat.string(progress.saved)) of \(MoneyFormat.string(progress.goal.target))")
                .font(AppFont.caption).foregroundStyle(Palette.textSecondary)
            if let accountName {
                Text(sharedWith > 0 ? "Tracks your \(accountName) balance, shared with \(sharedWith) other goal\(sharedWith == 1 ? "" : "s")" : "Tracks your \(accountName) balance")
                    .font(AppFont.caption).foregroundStyle(Palette.textSecondary)
            }
        }
        .accessibilityElement(children: .combine)
    }
}

/// A rounded progress bar in the design system's style.
struct ProgressBar: View {
    let fraction: Double
    var tint: Color = Palette.accent

    var body: some View {
        GeometryReader { geo in
            ZStack(alignment: .leading) {
                Capsule().fill(Palette.separator.opacity(0.6))
                Capsule().fill(tint).frame(width: geo.size.width * CGFloat(min(max(fraction, 0), 1)))
            }
        }
        .frame(height: 8)
        .motion(Motion.value, value: fraction)
    }
}

/// Income and spending by month, with a spoken summary for VoiceOver.
struct CashFlowChart: View {
    let history: [MonthlyCashFlow]

    var body: some View {
        Chart {
            ForEach(history, id: \.month) { month in
                BarMark(x: .value("Month", month.month.formatted(.short)), y: .value("Dollars", Double(month.income.rawValue) / 100))
                    .foregroundStyle(by: .value("Series", "Income"))
                    .position(by: .value("Series", "Income"))
                    .cornerRadius(3)
                BarMark(x: .value("Month", month.month.formatted(.short)), y: .value("Dollars", Double(month.spending.rawValue) / 100))
                    .foregroundStyle(by: .value("Series", "Spending"))
                    .position(by: .value("Series", "Spending"))
                    .cornerRadius(3)
            }
        }
        .chartForegroundStyleScale(["Income": Palette.series[0], "Spending": Palette.series[1]])
        .chartYAxis {
            AxisMarks(position: .trailing) { _ in
                AxisGridLine().foregroundStyle(Palette.separator.opacity(0.5))
                AxisValueLabel()
            }
        }
        .chartLegend(position: .bottom, alignment: .leading)
        .accessibilityLabel("Income and spending by month, simulated")
        .accessibilityValue(summary)
    }

    private var summary: String {
        history.map { "\($0.month.formatted()): income \(MoneyFormat.string($0.income)), spending \(MoneyFormat.string($0.spending))" }.joined(separator: "; ")
    }
}

/// "Current learning path", "Recommended next" and "Skill progression", as on the web dashboard.
private struct LearningPathCard: View {
    @Environment(AppModel.self) private var model
    static let pathModuleId = "pf-first-paycheck"

    var body: some View {
        let learning = model.learning
        let path = LearningCatalog.standard.lessons(inModule: Self.pathModuleId)
        let completed = path.filter { learning.isCompleted($0.id) }.count
        let best = learning.attempts.map(\.evaluation.score).max()
        let evidenced = model.skills.filter(\.hasEvidence)
        SectionHeader("Learning")
        FinancialCard(title: "Managing Your First Paycheck", subtitle: "Current learning path · Personal Finance") {
            Text("\(completed) of \(path.count) lessons complete\(best.map { "; best challenge score \($0)/100" } ?? "")").font(AppFont.detail).foregroundStyle(Palette.textSecondary)
            ProgressBar(fraction: Double(completed) / Double(max(path.count, 1)))
                .accessibilityLabel("Learning path progress")
                .accessibilityValue("\(completed) of \(path.count) lessons")
            ForEach(path) { lesson in
                let done = learning.isCompleted(lesson.id)
                NavigationLink { LessonView(lessonId: lesson.id) } label: {
                    HStack(spacing: Spacing.m) {
                        Image(systemName: done ? "checkmark.circle.fill" : "circle").foregroundStyle(done ? Palette.positive : Palette.textSecondary)
                        Text(lesson.title).font(AppFont.body).foregroundStyle(Palette.textPrimary).multilineTextAlignment(.leading)
                        Spacer()
                        Image(systemName: "chevron.right").font(.caption).foregroundStyle(Palette.textSecondary)
                    }
                    .padding(.vertical, Spacing.xxs)
                    .contentShape(Rectangle())
                    .accessibilityElement(children: .combine)
                    .accessibilityValue(done ? "Completed" : "Not started")
                }
                .buttonStyle(.pressableRow)
            }
        }
        if !model.recommendations.isEmpty {
            FinancialCard(title: "Recommended next") {
                ForEach(model.recommendations) { RecommendationRow(recommendation: $0) }
            }
        }
        FinancialCard(title: "Skill progression") {
            if evidenced.isEmpty {
                Text("Skills appear here as you answer lesson checks and complete challenges. Progress reflects your reasoning, not simulated returns.").font(AppFont.detail).foregroundStyle(Palette.textSecondary)
            }
            ForEach(evidenced) { s in
                VStack(alignment: .leading, spacing: Spacing.xs) {
                    HStack { Text(s.label); Spacer(); Text(s.level.title).foregroundStyle(Palette.textSecondary) }.font(AppFont.body)
                    ProgressBar(fraction: Double(s.percent) / 100)
                        .accessibilityLabel(s.label)
                        .accessibilityValue("\(s.percent)%, \(s.level.title)")
                }
            }
            NavigationLink { LearningProgressView() } label: { Label("Details", systemImage: "chevron.right").labelStyle(TrailingIconLabelStyle()) }
                .font(AppFont.label)
        }
    }
}

/// Modular cards from what the app already knows: portfolio observations from the engine, how
/// the fictional market moved this month, and a way into Discover. Nothing here is live news.
private struct DiscoveryFeed: View {
    @Environment(AppModel.self) private var model
    let investing: AppModel.InvestingSnapshot

    var body: some View {
        let quotes = model.quotes
        let monthly = quotes.compactMap { $0.monthChange?.changeBps }
        let up = monthly.filter { $0 > 0 }.count
        let down = monthly.filter { $0 < 0 }.count
        let insights = InvestAccount.allCases.compactMap { investing.view($0) }.filter(\.opened).flatMap(\.insights)
        SectionHeader("Discover")
        NavigationLink { DiscoverView() } label: {
            FinancialCard {
                HStack(spacing: Spacing.m) {
                    Image(systemName: "magnifyingglass").font(.title3).foregroundStyle(Palette.accent)
                    VStack(alignment: .leading, spacing: Spacing.xxs) {
                        Text("Search investments and lessons").font(AppFont.headline).foregroundStyle(Palette.textPrimary)
                        Text("\(quotes.count) fictional funds and companies · watchlist").font(AppFont.caption).foregroundStyle(Palette.textSecondary)
                    }
                    Spacer()
                    Image(systemName: "chevron.right").foregroundStyle(Palette.textSecondary)
                }
            }
        }
        .buttonStyle(.pressableCard)
        FinancialCard(title: "Market overview", subtitle: "Synthetic prices · past month") {
            HStack(spacing: Spacing.l) {
                Label("\(up) up", systemImage: PerformanceDirection.up.symbol).foregroundStyle(Palette.positive)
                Label("\(down) down", systemImage: PerformanceDirection.down.symbol).foregroundStyle(Palette.negative)
                if quotes.count - up - down > 0 { Label("\(quotes.count - up - down) unchanged", systemImage: PerformanceDirection.flat.symbol).foregroundStyle(Palette.neutral) }
            }
            .font(AppFont.label)
            .accessibilityElement(children: .combine)
            Text("Of the \(quotes.count) fictional investments in the simulator, measured from their closes a month apart. Generated for teaching; not real market data.")
                .font(AppFont.caption).foregroundStyle(Palette.textSecondary)
        }
        if !insights.isEmpty {
            FinancialCard(title: "Portfolio observations", subtitle: "About your simulated holdings, not advice") {
                ForEach(insights.prefix(3)) { insight in
                    Label {
                        VStack(alignment: .leading, spacing: 2) {
                            Text(insight.title).font(AppFont.headline)
                            Text(insight.body).font(AppFont.detail).foregroundStyle(Palette.textSecondary)
                        }
                    } icon: {
                        Image(systemName: insight.tone == .caution ? "exclamationmark.triangle" : "lightbulb").foregroundStyle(insight.tone == .caution ? Palette.warning : Palette.accent)
                    }
                }
            }
        }
    }
}

/// Title first, icon after (for "See all ›" links).
struct TrailingIconLabelStyle: LabelStyle {
    func makeBody(configuration: Configuration) -> some View {
        HStack(spacing: Spacing.xs) {
            configuration.title
            configuration.icon.imageScale(.small)
        }
        // Used for small text links ("All accounts", "Discover"): keep a 44-point tap target.
        .frame(minHeight: 44)
        .contentShape(Rectangle())
    }
}
