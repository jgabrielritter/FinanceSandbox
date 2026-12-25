import SwiftUI
import Charts
import FinanceDomain
import FinancePersistence
import FinancePresentation

/// The investing simulator: the brokerage account and the workplace retirement plan. Value over
/// time with touch inspection, the figures behind it, an allocation ring, holdings with sorting,
/// target mix and rebalancing, orders, and the way into Discover. Every figure comes from
/// `Portfolio` and the ledger (through `AppModel.investingSnapshot`).
struct InvestingView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.reducedMotion) private var reducedMotion
    @State private var account: InvestAccount = .brokerage
    @State private var ticket: TicketRequest?
    @State private var transfer: TransferRequest?
    @State private var notice: String?
    @State private var error: String?
    @State private var range: ChartRange?
    @State private var selection: ChartPoint?
    @State private var sort: HoldingSortOrder = .marketValue

    var body: some View {
        let snapshot = model.investingSnapshot
        let hasPlan = model.hasInvestAccount(.retirement)
        let current: InvestAccount = hasPlan ? account : .brokerage
        let plan = current == .retirement
        let portfolio = snapshot.view(current) ?? model.portfolio(current)
        CardPage {
            if hasPlan {
                Picker("Account", selection: $account.motion(Motion.navigation, reduced: reducedMotion)) {
                    Text("Brokerage account").tag(InvestAccount.brokerage)
                    Text("Retirement plan").tag(InvestAccount.retirement)
                }
                .pickerStyle(.segmented)
                .onChange(of: account) { selection = nil; range = nil }
            }
            if let notice { Banner(kind: .success, message: notice) { self.notice = nil } }
            if let error { Banner(kind: .error, message: error) { self.error = nil } }
            if !portfolio.opened {
                FinancialCard {
                    EmptyStateView(symbol: "chart.line.uptrend.xyaxis", title: "Open a simulated brokerage account",
                                   message: "A brokerage account holds cash and investments. Opening one is free and moves no money; you then transfer cash in from checking or savings and place simulated orders. Your workplace retirement plan stays separate.",
                                   actionTitle: "Open a brokerage account") {
                        switch model.openBrokerage() {
                        case .success: notice = "Brokerage account opened. Add money from checking or savings to start investing."; error = nil
                        case .failure(let e): error = "The account could not be opened: \(e.message)"
                        }
                    }
                }
            } else {
                valueCard(portfolio: portfolio, history: snapshot.histories[current] ?? [], raw: snapshot.valueHistories[current] ?? [], plan: plan)
                actions(portfolio: portfolio, current: current, plan: plan)
                metrics(portfolio)
                if !portfolio.allocation.isEmpty {
                    FinancialCard(title: "Allocation", subtitle: "Share of the account in each kind of asset. Tap to inspect.") {
                        AllocationRing(slices: portfolio.allocation.map { slice in
                            RingSlice(id: Self.sliceId(slice.key), label: slice.label, value: slice.value, weightBps: slice.weightBps,
                                      detail: Self.sliceDetail(slice.key, portfolio))
                        }, totalLabel: plan ? "Plan value" : "Account value")
                    }
                }
                holdings(portfolio, current: current)
                FinancialCard {
                    NavigationLink { TargetMixScreen(account: current) } label: {
                        LinkRow(title: "Target mix and rebalancing", detail: model.investing.target(for: current)?.isEmpty == false ? "Compare with your target and rebalance" : "Set how much each investment should be", symbol: "scope")
                    }
                    Divider().overlay(Palette.separator)
                    NavigationLink { OrdersScreen(account: current) } label: {
                        LinkRow(title: "Orders", detail: portfolio.openOrders.isEmpty ? "\(portfolio.closedOrders.count) past order\(portfolio.closedOrders.count == 1 ? "" : "s")" : "\(portfolio.openOrders.count) open", symbol: "list.bullet.rectangle")
                    }
                    Divider().overlay(Palette.separator)
                    NavigationLink { InvestingTermsScreen() } label: {
                        LinkRow(title: "Investing terms explained", detail: "Unrealized gain, dividends, diversification, fund costs", symbol: "book")
                    }
                }
                .buttonStyle(.pressableRow)
                if !portfolio.insights.isEmpty {
                    FinancialCard(title: "What stands out", subtitle: "Observations about this portfolio, not advice") {
                        ForEach(portfolio.insights) { insight in
                            Label {
                                VStack(alignment: .leading, spacing: 2) {
                                    Text(insight.title).font(AppFont.headline)
                                    Text(insight.body).font(AppFont.detail).foregroundStyle(Palette.textSecondary)
                                }
                            } icon: {
                                Image(systemName: insight.tone == .caution ? "exclamationmark.triangle" : "info.circle").foregroundStyle(insight.tone == .caution ? Palette.warning : Palette.accent)
                            }
                        }
                    }
                }
            }
            WatchlistCard(account: current, canTrade: portfolio.opened) { ticket = TicketRequest(account: current, instrumentId: $0, side: .buy) }
            FinancialCard { DataNotice() }
        }
        .navigationTitle("Investing")
        .toolbar {
            ToolbarItem(placement: .primaryAction) {
                NavigationLink { DiscoverView() } label: { Label("Search investments", systemImage: "magnifyingglass") }
            }
            if portfolio.opened {
                ToolbarItem {
                    Button { ticket = TicketRequest(account: current, side: .buy) } label: { Label("Trade", systemImage: "arrow.left.arrow.right") }
                }
            }
        }
        .sheet(item: $ticket) { request in OrderTicketView(request: request) { message in notice = message; error = nil } }
        .sheet(item: $transfer) { request in MoneyTransferView(request: request) { message in notice = message; error = nil } }
        .motion(Motion.modal, value: notice)
        .motion(Motion.modal, value: error)
        .announce(notice)
    }

    // MARK: - Value and chart

    private func valueCard(portfolio: Portfolio.View, history: [ChartPoint], raw: [Portfolio.ValuePoint], plan: Bool) -> some View {
        let available = ChartRange.available(dates: history.map(\.date), today: model.today)
        let current = range.flatMap { available.contains($0) ? $0 : nil } ?? ChartRange.resolve(ThemeManager.shared.preferences.defaultChartRange, available: available) ?? .all
        let visible = ChartSeries.slice(history, range: current, today: model.today)
        let last = raw.last
        return FinancialCard {
            HStack {
                Text(plan ? "Your workplace retirement plan" : "Your brokerage account").font(AppFont.label).foregroundStyle(Palette.textSecondary)
                Spacer()
                SimulatedTag()
            }
            if visible.count >= 2 {
                ChartHeader(title: "Account value", points: visible, selection: selection, range: current, latest: selection == nil ? portfolio.totalValue : nil)
                PerformanceChart(points: visible, selection: $selection, accessibilityTitle: plan ? "Retirement plan value, \(current.spokenLabel)" : "Brokerage account value, \(current.spokenLabel)")
                TimeframePicker(ranges: available, selection: Binding(get: { current }, set: { range = $0; selection = nil }))
            } else {
                VStack(alignment: .leading, spacing: Spacing.xs) {
                    Text("Account value").font(AppFont.label).foregroundStyle(Palette.textSecondary)
                    MoneyText(amount: portfolio.totalValue, font: AppFont.hero)
                    Text(ContentStandards.Empty.chart).font(AppFont.caption).foregroundStyle(Palette.textSecondary)
                }
            }
            if let last, let first = raw.first, raw.count >= 2 {
                VStack(alignment: .leading, spacing: Spacing.xxs) {
                    HStack(spacing: Spacing.xs) {
                        Text("Time-weighted return since \(first.date.formatted()):").foregroundStyle(Palette.textSecondary)
                        ChangeText(bps: last.returnBps).fontWeight(.semibold)
                    }
                    HStack(spacing: Spacing.xs) {
                        Text("Gain over money added:").foregroundStyle(Palette.textSecondary)
                        MoneyText(amount: last.value - last.contributed, style: .signed, font: AppFont.smallNumber)
                    }
                }
                .font(AppFont.detail)
                .accessibilityElement(children: .combine)
                Text("The time-weighted return measures how the investments themselves did, leaving out when and how much money you moved in or out. It is not annualized. Values are at each weekday’s synthetic close, as of \(portfolio.asOf.formatted()).")
                    .font(AppFont.caption).foregroundStyle(Palette.textSecondary)
            }
        }
    }

    private func actions(portfolio: Portfolio.View, current: InvestAccount, plan: Bool) -> some View {
        HStack(spacing: Spacing.s) {
            Button(ContentStandards.Actions.trade) { ticket = TicketRequest(account: current, side: .buy) }
                .buttonStyle(PrimaryButtonStyle())
            Button(plan ? "Contribute" : "Add money") { transfer = TransferRequest(account: current, direction: .in) }
                .buttonStyle(SecondaryButtonStyle())
            if !plan {
                Menu {
                    Button("Move money to bank", systemImage: "arrow.up.to.line") { transfer = TransferRequest(account: current, direction: .out) }
                        .disabled(portfolio.buyingPower.available <= .zero)
                } label: {
                    IconBadge(symbol: "ellipsis", size: .large)
                }
                .accessibilityLabel("More money actions")
            }
        }
    }

    private func metrics(_ portfolio: Portfolio.View) -> some View {
        let power = portfolio.buyingPower
        let returnBps = portfolio.costBasis > .zero ? MoneyMath.ratioBps(portfolio.unrealizedGain, portfolio.costBasis) : nil
        return MetricGrid {
            MetricTile(label: "Buying power", detail: power.reserved > .zero ? "\(MoneyFormat.string(power.reserved)) held for open orders" : "Cash available to invest") {
                MoneyText(amount: power.available)
            }
            MetricTile(label: "Total invested", detail: "What you paid for the shares you hold") {
                MoneyText(amount: portfolio.costBasis)
            }
            MetricTile(label: "Unrealized gain or loss", detail: returnBps.map { "\(PerformanceText.percent(bps: $0)) overall return" } ?? "Nothing invested yet") {
                MoneyText(amount: portfolio.unrealizedGain, style: .signed)
            }
            MetricTile(label: "Realized gain or loss", detail: "Locked in by sales") {
                MoneyText(amount: portfolio.realizedGain, style: .signed)
            }
            MetricTile(label: "Cash balance", detail: "Uninvested cash in the account") {
                MoneyText(amount: power.cash)
            }
            MetricTile(label: "Dividends received", detail: portfolio.estimatedAnnualIncome > .zero ? "About \(MoneyFormat.string(portfolio.estimatedAnnualIncome)) a year at current yields" : "Paid in cash by funds and some companies") {
                MoneyText(amount: portfolio.dividendsReceived)
            }
        }
    }

    // MARK: - Holdings

    private func holdings(_ portfolio: Portfolio.View, current: InvestAccount) -> some View {
        FinancialCard {
            HStack {
                Text("Holdings").font(AppFont.sectionTitle).accessibilityAddTraits(.isHeader)
                Spacer()
                if portfolio.holdings.count > 1 {
                    Menu {
                        Picker("Sort holdings by", selection: $sort) {
                            ForEach(HoldingSortOrder.allCases) { Text($0.title).tag($0) }
                        }
                    } label: {
                        Label(sort.title, systemImage: "arrow.up.arrow.down").font(AppFont.label)
                    }
                    .accessibilityLabel("Sort holdings, currently by \(sort.title)")
                }
            }
            if portfolio.holdings.isEmpty {
                EmptyStateView(symbol: "tray", title: ContentStandards.Empty.portfolio,
                               message: portfolio.buyingPower.cash > .zero ? "Choose a fund or company and place a simulated order." : "Add money from checking or savings, then choose an investment.",
                               actionTitle: portfolio.buyingPower.cash > .zero ? "Place an order" : "Add money") {
                    if portfolio.buyingPower.cash > .zero { ticket = TicketRequest(account: current, side: .buy) } else { transfer = TransferRequest(account: current, direction: .in) }
                }
            }
            let rows = sort.sorted(portfolio.holdings)
            ForEach(Array(rows.enumerated()), id: \.element.id) { index, h in
                NavigationLink { SecurityView(instrumentId: h.instrument.id) } label: {
                    AssetRow(instrument: h.instrument, price: h.price?.priceCents,
                             changeBps: sort == .totalReturn ? HoldingSortOrder.totalReturnBps(h) : HoldingSortOrder.dayChangeBps(h),
                             changeCaption: sort == .totalReturn ? "total return" : "today",
                             detail: "\(Holdings.formatShares(h.quantityUnits)) shares · \(ThemeManager.shared.hideBalances ? "••••" : MoneyFormat.string(h.marketValue)) · \(MoneyMath.formatRate(h.weightBps, digits: 0))")
                }
                .buttonStyle(.pressableRow)
                if index < rows.count - 1 { Divider().overlay(Palette.separator) }
            }
        }
        .motion(Motion.card, value: sort)
    }

    static func sliceId(_ key: Portfolio.SliceKey) -> String {
        switch key {
        case .cash: return "cash"
        case .assetClass(let c): return c.rawValue
        }
    }

    static func sliceDetail(_ key: Portfolio.SliceKey, _ portfolio: Portfolio.View) -> String? {
        switch key {
        case .cash: return "Uninvested"
        case .assetClass(let c):
            let symbols = portfolio.holdings.filter { $0.instrument.assetClass == c }.map(\.instrument.symbol)
            return symbols.isEmpty ? nil : symbols.joined(separator: ", ")
        }
    }
}

/// A navigation row inside a card.
struct LinkRow: View {
    let title: String
    var detail: String?
    var symbol: String?

    var body: some View {
        HStack(spacing: Spacing.m) {
            if let symbol { Image(systemName: symbol).foregroundStyle(Palette.accent).frame(width: 24) }
            VStack(alignment: .leading, spacing: Spacing.xxs) {
                Text(title).font(AppFont.body).foregroundStyle(Palette.textPrimary)
                if let detail { Text(detail).font(AppFont.caption).foregroundStyle(Palette.textSecondary) }
            }
            Spacer()
            Image(systemName: "chevron.right").font(.caption.weight(.semibold)).foregroundStyle(Palette.textSecondary)
        }
        .padding(.vertical, Spacing.xs)
        .contentShape(Rectangle())
        .accessibilityElement(children: .combine)
    }
}

/// The learner's watchlist, with a way into Discover for the full list.
private struct WatchlistCard: View {
    @Environment(AppModel.self) private var model
    let account: InvestAccount
    let canTrade: Bool
    let trade: (String) -> Void

    var body: some View {
        let watchlist = model.investing.watchlist
        let quotes = model.quotes.filter { watchlist.contains($0.instrument.id) }
        FinancialCard {
            HStack {
                Text("Watchlist").font(AppFont.sectionTitle).accessibilityAddTraits(.isHeader)
                Spacer()
                NavigationLink { DiscoverView() } label: { Label("Discover", systemImage: "chevron.right").labelStyle(TrailingIconLabelStyle()) }
                    .font(AppFont.label)
            }
            if quotes.isEmpty {
                Text(ContentStandards.Empty.watchlist).font(AppFont.detail).foregroundStyle(Palette.textSecondary)
            }
            ForEach(quotes, id: \.instrument.id) { q in
                HStack(spacing: 0) {
                    NavigationLink { SecurityView(instrumentId: q.instrument.id) } label: {
                        AssetRow(instrument: q.instrument, price: q.price?.priceCents, changeBps: q.dayChange?.changeBps, changeCaption: "since the previous close",
                                 trend: MonthTrend.values(q.instrument.id, today: model.today))
                    }
                    .buttonStyle(.pressableRow)
                    WatchButton(instrument: q.instrument)
                }
                .motionTransition(.fade)
                .contextMenu {
                    if canTrade && account.offers(q.instrument) { Button("Trade \(q.instrument.symbol)") { trade(q.instrument.id) } }
                }
            }
        }
    }
}

/// A month of synthetic closes for row sparklines.
enum MonthTrend {
    static func values(_ instrumentId: String, today: SimDate) -> [Double] {
        MarketData.priceHistory(instrumentId, from: today.adding(days: -30), to: today).map { Double($0.priceCents.rawValue) }
    }
}

/// Target mix and rebalancing, on its own screen.
struct TargetMixScreen: View {
    let account: InvestAccount

    var body: some View {
        List { Group { TargetMixSection(account: account) }.listRowBackground(Palette.surface) }
            .themedList()
            .navigationTitle("Target mix")
    }
}

/// Open and past orders for one account.
struct OrdersScreen: View {
    @Environment(AppModel.self) private var model
    let account: InvestAccount
    @State private var notice: String?
    @State private var error: String?

    var body: some View {
        let portfolio = model.investingSnapshot.view(account) ?? model.portfolio(account)
        List { Group {
            if let notice { Section { Label(notice, systemImage: "checkmark.circle").foregroundStyle(Palette.positive) } }
            if let error { Section { Label(error, systemImage: "exclamationmark.triangle").foregroundStyle(Palette.negative) } }
            OrdersSection(portfolio: portfolio, notice: $notice, error: $error)
        }.listRowBackground(Palette.surface) }
        .themedList()
        .navigationTitle("Orders")
        .announce(notice)
    }
}

/// The explanations that used to sit between the investing sections, collected in one place.
struct InvestingTermsScreen: View {
    var body: some View {
        List { Group {
            ForEach(["unrealized-gain", "dividend", "diversification", "expense-ratio", "market-vs-limit"], id: \.self) { ExplainSection(conceptId: $0) }
        }.listRowBackground(Palette.surface) }
        .themedList()
        .navigationTitle("Investing terms")
    }
}

struct TicketRequest: Identifiable {
    let id = UUID()
    var account: InvestAccount
    var instrumentId: String?
    var side: Order.Side
}

struct TransferRequest: Identifiable {
    enum Direction { case `in`, out }
    let id = UUID()
    var account: InvestAccount
    var direction: Direction
}

struct OrdersSection: View {
    @Environment(AppModel.self) private var model
    let portfolio: Portfolio.View
    @Binding var notice: String?
    @Binding var error: String?

    var body: some View {
        Section {
            if portfolio.openOrders.isEmpty && portfolio.closedOrders.isEmpty { Text("No orders yet.").foregroundStyle(Palette.textSecondary) }
            ForEach(portfolio.openOrders) { o in
                HStack {
                    VStack(alignment: .leading, spacing: 2) {
                        Text(Orders.describe(o))
                        Text("\(o.id) · placed \(o.placedOn.formatted())\(o.expiresOn.map { " · expires \($0.formatted())" } ?? "")").font(.caption).foregroundStyle(Palette.textSecondary)
                    }
                    Spacer()
                    Button("Cancel") {
                        switch model.cancelOrder(o.id) {
                        case .success: notice = "Order \(o.id) cancelled"; error = nil
                        case .failure(let e): error = "The order could not be cancelled: \(e.message)"
                        }
                    }
                    .buttonStyle(.bordered)
                    .accessibilityLabel("Cancel order \(o.id): \(Orders.describe(o))")
                }
            }
            ForEach(portfolio.closedOrders.prefix(12)) { o in
                HStack(alignment: .top) {
                    VStack(alignment: .leading, spacing: 2) {
                        Text(Orders.describe(o))
                        Text("\(o.id) · \(o.closedOn?.formatted() ?? "")\(o.fillPriceCents.map { " · filled at \(MoneyFormat.string($0))" } ?? "")\(o.reason.map { " · \($0)" } ?? "")").font(.caption).foregroundStyle(Palette.textSecondary)
                    }
                    Spacer()
                    Text(Self.statusText(o.status)).font(.caption).fontWeight(.medium).foregroundStyle(Self.statusColor(o.status))
                }
                .accessibilityElement(children: .combine)
            }
        } header: {
            Text("Orders")
        } footer: {
            Text("Open orders hold back the cash or shares they need until they fill, expire or you cancel them.")
        }
    }

    static func statusText(_ s: Order.Status) -> String {
        switch s {
        case .filled: return "Filled"
        case .cancelled: return "Cancelled"
        case .expired: return "Expired"
        case .rejected: return "Rejected"
        case .open: return "Open"
        }
    }

    static func statusColor(_ s: Order.Status) -> Color {
        switch s {
        case .filled: return Palette.positive
        case .expired: return Palette.warning
        case .rejected: return Palette.negative
        case .open: return Palette.primary
        case .cancelled: return Palette.textSecondary
        }
    }
}

