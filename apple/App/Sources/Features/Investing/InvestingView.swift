import SwiftUI
import Charts
import FinanceDomain
import FinancePersistence

/// The investing simulator, ported from `src/features/investing/InvestingPage.tsx`: the brokerage
/// account and the workplace retirement plan, holdings, value over time, target mix and
/// rebalancing, orders and the market list. Every figure comes from `Portfolio` and the ledger.
struct InvestingView: View {
    @Environment(AppModel.self) private var model
    @State private var account: InvestAccount = .brokerage
    @State private var ticket: TicketRequest?
    @State private var transfer: TransferRequest?
    @State private var notice: String?
    @State private var error: String?

    var body: some View {
        let hasPlan = model.hasInvestAccount(.retirement)
        let current: InvestAccount = hasPlan ? account : .brokerage
        let plan = current == .retirement
        let portfolio = model.portfolio(current)
        List {
            Section {
                DataNotice()
                if hasPlan {
                    Picker("Account", selection: $account) {
                        Text("Brokerage account").tag(InvestAccount.brokerage)
                        Text("Retirement plan").tag(InvestAccount.retirement)
                    }
                    .pickerStyle(.segmented)
                }
            }
            if let notice { Section { Label(notice, systemImage: "checkmark.circle").foregroundStyle(Palette.positive) } }
            if let error { Section { Label(error, systemImage: "exclamationmark.triangle").foregroundStyle(Palette.negative) } }
            if !portfolio.opened {
                Section {
                    ContentUnavailableView {
                        Label("Open a simulated brokerage account", systemImage: "chart.line.uptrend.xyaxis")
                    } description: {
                        Text("A brokerage account holds cash and investments. Opening one is free and moves no money; you then transfer cash in from checking or savings and place orders. Your workplace retirement plan stays separate.")
                    } actions: {
                        Button("Open a brokerage account") {
                            switch model.openBrokerage() {
                            case .success: notice = "Brokerage account opened. Add money from checking or savings to start investing."; error = nil
                            case .failure(let e): error = "The account could not be opened: \(e.message)"
                            }
                        }
                        .buttonStyle(.borderedProminent)
                    }
                }
            } else {
                AccountSummarySection(portfolio: portfolio, plan: plan, transfer: { transfer = TransferRequest(account: current, direction: $0) })
                let history = model.valueHistory(current)
                if history.count >= 2 { ValueHistorySection(points: history, plan: plan) }
                HoldingsSection(portfolio: portfolio, buy: { ticket = TicketRequest(account: current, side: .buy) }, addMoney: { transfer = TransferRequest(account: current, direction: .in) })
                if portfolio.totalValue > .zero { TargetMixSection(account: current) }
                if !portfolio.holdings.isEmpty {
                    Section {
                        ForEach(portfolio.allocation, id: \.key) { slice in
                            VStack(alignment: .leading, spacing: 4) {
                                LabeledContent(slice.label, value: "\(MoneyFormat.string(slice.value)) · \(MoneyMath.formatRate(slice.weightBps, digits: 0))")
                                ProgressView(value: Double(slice.weightBps), total: 10_000)
                                    .accessibilityLabel("\(slice.label) share of the account")
                                    .accessibilityValue(MoneyMath.formatRate(slice.weightBps, digits: 0))
                            }
                        }
                    } header: {
                        Text("Allocation")
                    } footer: {
                        Text("Share of the account in each kind of asset.")
                    }
                    ExplainSection(conceptId: "diversification")
                    Section {
                        if portfolio.insights.isEmpty { Text("Nothing stands out yet.").foregroundStyle(.secondary) }
                        ForEach(portfolio.insights) { insight in
                            Label {
                                VStack(alignment: .leading, spacing: 2) {
                                    Text(insight.title).font(.headline)
                                    Text(insight.body)
                                }
                            } icon: {
                                Image(systemName: insight.tone == .caution ? "exclamationmark.triangle" : "info.circle").foregroundStyle(insight.tone == .caution ? Palette.warning : Palette.primary)
                            }
                        }
                    } header: {
                        Text("What stands out")
                    } footer: {
                        Text("Observations about this portfolio, not advice.")
                    }
                    ExplainSection(conceptId: "expense-ratio")
                }
                OrdersSection(portfolio: portfolio, notice: $notice, error: $error)
            }
            MarketsSection(account: current, canTrade: portfolio.opened) { ticket = TicketRequest(account: current, instrumentId: $0, side: .buy) }
        }
        .navigationTitle("Investing")
        .toolbar {
            if portfolio.opened {
                ToolbarItemGroup(placement: .primaryAction) {
                    Button { ticket = TicketRequest(account: current, side: .buy) } label: { Label("Trade", systemImage: "arrow.left.arrow.right") }
                    Button { transfer = TransferRequest(account: current, direction: .in) } label: { Label(plan ? "Contribute" : "Add money", systemImage: "arrow.down.to.line") }
                }
            }
        }
        .sheet(item: $ticket) { request in OrderTicketView(request: request) { message in notice = message; error = nil } }
        .sheet(item: $transfer) { request in MoneyTransferView(request: request) { message in notice = message; error = nil } }
        .announce(notice)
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

/// Shown wherever prices appear: the data is synthetic and the instruments are fictional.
struct DataNotice: View {
    var body: some View {
        Label {
            VStack(alignment: .leading, spacing: 2) {
                Text("Synthetic market data").font(.headline)
                Text("Every fund and company here is fictional, and every price is generated for teaching. Nothing here is real market data, a forecast or investment advice.").font(.subheadline)
            }
        } icon: {
            Image(systemName: "info.circle").foregroundStyle(Palette.primary)
        }
    }
}

/// A percentage change with its sign written out, so colour is never the only cue.
struct ChangeText: View {
    let bps: Int

    var body: some View {
        Text("\(bps > 0 ? "+" : bps < 0 ? "−" : "")\(MoneyMath.formatRate(abs(bps), digits: 1))")
            .monospacedDigit()
            .foregroundStyle(bps > 0 ? Palette.positive : bps < 0 ? Palette.negative : .secondary)
    }
}

struct WatchButton: View {
    @Environment(AppModel.self) private var model
    let instrument: MarketData.Instrument

    var body: some View {
        let watching = model.investing.watchlist.contains(instrument.id)
        Button {
            _ = model.setWatching(instrument.id, !watching)
        } label: {
            Image(systemName: watching ? "star.fill" : "star").foregroundStyle(watching ? Palette.primary : .secondary)
        }
        .buttonStyle(.borderless)
        .accessibilityLabel("Watch \(instrument.symbol)")
        .accessibilityAddTraits(watching ? .isSelected : [])
    }
}

private struct AccountSummarySection: View {
    let portfolio: Portfolio.View
    let plan: Bool
    let transfer: (TransferRequest.Direction) -> Void

    var body: some View {
        let gainBps = MoneyMath.ratioBps(portfolio.unrealizedGain, portfolio.costBasis)
        let power = portfolio.buyingPower
        Section {
            VStack(alignment: .leading, spacing: 4) {
                HStack { Text("Account value").font(.headline); Spacer(); SimulatedTag() }
                MoneyText(amount: portfolio.totalValue, font: .system(.largeTitle, design: .serif))
                Text("Cash plus investments").font(.footnote).foregroundStyle(.secondary)
            }
            .accessibilityElement(children: .combine)
            metric("Available to invest", MoneyText(amount: power.available),
                   power.reserved > .zero ? "\(MoneyFormat.string(power.reserved)) held for open orders" : plan ? "Cash in the plan" : "Brokerage cash")
            metric("Unrealized gain or loss", MoneyText(amount: portfolio.unrealizedGain, style: .signed),
                   portfolio.costBasis > .zero ? "\(gainBps >= 0 ? "+" : "−")\(MoneyMath.formatRate(abs(gainBps), digits: 1)) on \(MoneyFormat.string(portfolio.costBasis)) invested" : "Nothing invested yet")
            metric("Realized gain or loss", MoneyText(amount: portfolio.realizedGain, style: .signed), "Locked in by sales")
            metric("Dividends received", MoneyText(amount: portfolio.dividendsReceived),
                   portfolio.estimatedAnnualIncome > .zero ? "About \(MoneyFormat.string(portfolio.estimatedAnnualIncome)) a year at current yields" : "Paid in cash by funds and some companies")
            if !plan {
                Button("Move money to bank") { transfer(.out) }.disabled(power.available <= .zero)
            }
        } header: {
            Text(plan ? "Your workplace retirement plan" : "Your brokerage account")
        } footer: {
            Text("Valued at the latest synthetic close on or before \(portfolio.asOf.formatted()).\(plan ? " The plan offers funds only. Contributions go in from your bank; money can’t come back out before retirement, and withdrawals are not simulated." : "")")
        }
        ExplainSection(conceptId: "unrealized-gain")
        ExplainSection(conceptId: "dividend")
    }

    private func metric(_ label: String, _ value: some View, _ detail: String) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            LabeledContent(label) { value }
            Text(detail).font(.caption).foregroundStyle(.secondary)
        }
        .accessibilityElement(children: .combine)
    }
}

private struct ValueHistorySection: View {
    let points: [Portfolio.ValuePoint]
    let plan: Bool

    var body: some View {
        let first = points[0], last = points[points.count - 1]
        Section {
            VStack(alignment: .leading, spacing: 4) {
                HStack(spacing: 4) {
                    Text("Time-weighted return since \(first.date.formatted()):")
                    ChangeText(bps: last.returnBps).fontWeight(.medium)
                }
                HStack(spacing: 4) {
                    Text("Gain over money added:").foregroundStyle(.secondary)
                    MoneyText(amount: last.value - last.contributed, style: .signed)
                }
                Text("The time-weighted return measures how the investments themselves did, leaving out when and how much money you moved in or out. It is the figure funds publish, so you can compare with them. It is not annualized.")
                    .font(.caption).foregroundStyle(.secondary)
            }
            .font(.subheadline)
            Chart {
                ForEach(points, id: \.date) { p in
                    LineMark(x: .value("Date", p.date.dayNumber), y: .value("Account value", Double(p.value.rawValue) / 100), series: .value("Series", "Account value"))
                        .foregroundStyle(Palette.primary)
                    LineMark(x: .value("Date", p.date.dayNumber), y: .value("Money added", Double(p.contributed.rawValue) / 100), series: .value("Series", "Money added"))
                        .foregroundStyle(.secondary)
                        .lineStyle(StrokeStyle(lineWidth: 1, dash: [4, 3]))
                }
            }
            .chartXAxis(.hidden)
            .frame(minHeight: 180)
            .accessibilityLabel(plan ? "Retirement plan value" : "Brokerage account value")
            .accessibilityValue("\(MoneyFormat.string(last.value)) on \(last.date.formatted()), against \(MoneyFormat.string(last.contributed)) of money you added.")
        } header: {
            Text("Account value over time")
        } footer: {
            Text("Solid line: cash plus investments at each weekday’s synthetic close. Dashed line: money added. The gap between the lines is what market moves and dividends have done.")
        }
    }
}

private struct HoldingsSection: View {
    let portfolio: Portfolio.View
    let buy: () -> Void
    let addMoney: () -> Void

    var body: some View {
        Section("Holdings") {
            if portfolio.holdings.isEmpty {
                Text(portfolio.buyingPower.cash > .zero ? "No investments yet. Choose a fund or company from the market list below and place an order." : "No investments yet. Add money from checking or savings, then choose an investment below.")
                    .foregroundStyle(.secondary)
                if portfolio.buyingPower.cash > .zero { Button("Place an order", action: buy) } else { Button("Add money", action: addMoney) }
            }
            ForEach(portfolio.holdings) { h in
                NavigationLink { SecurityView(instrumentId: h.instrument.id) } label: {
                    VStack(alignment: .leading, spacing: 2) {
                        HStack {
                            Text(h.instrument.symbol).fontWeight(.medium)
                            Spacer()
                            Text(MoneyFormat.string(h.marketValue)).monospacedDigit()
                        }
                        HStack {
                            Text("\(Holdings.formatShares(h.quantityUnits)) shares · \(h.price.map { MoneyFormat.string($0.priceCents) } ?? "—") · \(MoneyMath.formatRate(h.weightBps, digits: 0)) of account")
                            Spacer()
                            MoneyText(amount: h.unrealizedGain, style: .signed, font: .caption)
                        }
                        .font(.caption).foregroundStyle(.secondary)
                        Text("\(h.instrument.name) · cost \(MoneyFormat.string(h.costBasis))").font(.caption).foregroundStyle(.secondary)
                    }
                    .accessibilityElement(children: .combine)
                }
            }
        }
    }
}

private struct OrdersSection: View {
    @Environment(AppModel.self) private var model
    let portfolio: Portfolio.View
    @Binding var notice: String?
    @Binding var error: String?

    var body: some View {
        Section {
            if portfolio.openOrders.isEmpty && portfolio.closedOrders.isEmpty { Text("No orders yet.").foregroundStyle(.secondary) }
            ForEach(portfolio.openOrders) { o in
                HStack {
                    VStack(alignment: .leading, spacing: 2) {
                        Text(Orders.describe(o))
                        Text("\(o.id) · placed \(o.placedOn.formatted())\(o.expiresOn.map { " · expires \($0.formatted())" } ?? "")").font(.caption).foregroundStyle(.secondary)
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
                        Text("\(o.id) · \(o.closedOn?.formatted() ?? "")\(o.fillPriceCents.map { " · filled at \(MoneyFormat.string($0))" } ?? "")\(o.reason.map { " · \($0)" } ?? "")").font(.caption).foregroundStyle(.secondary)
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
        case .cancelled: return .secondary
        }
    }
}

private struct MarketsSection: View {
    @Environment(AppModel.self) private var model
    let account: InvestAccount
    let canTrade: Bool
    let trade: (String) -> Void

    var body: some View {
        let watchlist = model.investing.watchlist
        let quotes = model.quotes
        let ordered = quotes.filter { watchlist.contains($0.instrument.id) } + quotes.filter { !watchlist.contains($0.instrument.id) }
        Section {
            ForEach(ordered, id: \.instrument.id) { q in
                HStack {
                    WatchButton(instrument: q.instrument)
                    NavigationLink { SecurityView(instrumentId: q.instrument.id) } label: {
                        VStack(alignment: .leading, spacing: 2) {
                            HStack {
                                Text(q.instrument.symbol).fontWeight(.medium)
                                Spacer()
                                Text(q.price.map { MoneyFormat.string($0.priceCents) } ?? "—").monospacedDigit()
                            }
                            HStack {
                                Text("\(q.instrument.name) · \(q.instrument.typeLabel)\(q.instrument.distribution.map { " · yield \(MoneyMath.formatRate($0.yieldBps, digits: 2))" } ?? "")")
                                Spacer()
                                if let change = q.monthChange { Text("1 month").foregroundStyle(.secondary); ChangeText(bps: change.changeBps) } else { Text("—") }
                            }
                            .font(.caption).foregroundStyle(.secondary)
                        }
                        .accessibilityElement(children: .combine)
                    }
                }
                .swipeActions {
                    if canTrade && account.offers(q.instrument) { Button("Trade") { trade(q.instrument.id) }.tint(Palette.primary) }
                }
                .contextMenu {
                    if canTrade && account.offers(q.instrument) { Button("Trade \(q.instrument.symbol)") { trade(q.instrument.id) } }
                }
            }
        } header: {
            Text("Markets")
        } footer: {
            Text("Every investment here is fictional. Starred investments are on your watchlist. Swipe or press and hold a row to trade.")
        }
    }
}
