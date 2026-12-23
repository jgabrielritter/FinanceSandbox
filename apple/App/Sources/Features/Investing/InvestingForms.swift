import SwiftUI
import Charts
import FinanceDomain
import FinancePersistence

/// Buy or sell a fictional investment (`OrderTicketDialog.tsx`). The engine checks buying power and
/// holdings and decides whether the order fills now. The key is kept until an order is placed, so a
/// double tap or a retry places one order.
struct OrderTicketView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    let request: TicketRequest
    let done: (String) -> Void

    @State private var instrumentId = ""
    @State private var side: Order.Side = .buy
    @State private var type: Order.Kind = .market
    @State private var quantity = ""
    @State private var limit = ""
    @State private var error: DomainError?
    @State private var reviewing = false
    @State private var key = UUID().uuidString

    var body: some View {
        let account = request.account
        let offered = MarketData.instruments.filter { account.offers($0) }
        let id = instrumentId.isEmpty ? (request.instrumentId ?? offered[0].id) : instrumentId
        let instrument = MarketData.instrument(id) ?? offered[0]
        let today = model.today
        let quote = MarketData.latestPrice(id, today)
        let units = Holdings.parseShares(quantity)
        let limitCents = MoneyMath.parse(limit)
        let power = Orders.buyingPower(model.ledger, model.investing.orders, today: today, account: account)
        let shares = Orders.sharesAvailable(model.ledger, model.investing.orders, instrumentId: id, account: account)
        let priceForEstimate = type == .limit ? limitCents : quote?.priceCents
        let estimate: Cents? = (units.map { $0 > 0 } ?? false) && (priceForEstimate.map { $0 > .zero } ?? false) ? Holdings.extendedValue(quantityUnits: units!, priceCents: priceForEstimate!) : nil
        let marketOpen = MarketData.isTradingDay(today)
        NavigationStack {
            Form {
                if reviewing {
                    Section {
                        if account == .retirement { LabeledContent("Account", value: "Workplace retirement plan") }
                        LabeledContent("Investment", value: "\(instrument.symbol) · \(instrument.name)")
                        LabeledContent("Action", value: side == .buy ? "Buy" : "Sell")
                        LabeledContent("Order type", value: type == .limit ? "Limit at \(MoneyFormat.string(limitCents ?? .zero))" : "Market")
                        LabeledContent("Shares", value: units.map(Holdings.formatShares) ?? "—")
                        LabeledContent(side == .buy ? "Estimated cost" : "Estimated proceeds", value: estimate.map { MoneyFormat.string($0) } ?? "—")
                        LabeledContent("When it fills", value: type == .limit
                            ? "At the first close at or \(side == .buy ? "below" : "above") your limit, within \(Orders.limitOrderDays) days"
                            : marketOpen ? "Now, at the latest close (\(quote.map { MoneyFormat.string($0.priceCents) } ?? "—"))" : "At the close on \(MarketData.nextTradingDay(today).formatted())")
                    } footer: {
                        Text("Check the order. A filled order can’t be undone, only offset by a new order in the other direction.")
                    }
                } else {
                    if let error, error.field == nil || !["quantity", "limitPrice", "instrumentId"].contains(error.field!) {
                        Section { Label(error.message, systemImage: "exclamationmark.triangle").foregroundStyle(Palette.negative) }
                    }
                    Section {
                        Picker("Investment", selection: Binding(get: { id }, set: { instrumentId = $0; error = nil })) {
                            ForEach(offered) { Text("\($0.symbol) · \($0.name)").tag($0.id) }
                        }
                        FieldError(error: error, field: "instrumentId")
                        Picker("Action", selection: Binding(get: { side }, set: { side = $0; error = nil })) {
                            Text("Buy").tag(Order.Side.buy)
                            Text("Sell").tag(Order.Side.sell)
                        }
                        .pickerStyle(.segmented)
                        Text(side == .buy ? "\(MoneyFormat.string(power.available)) available to invest" : shares.held > 0 ? "You can sell \(Holdings.formatShares(shares.available)) shares" : "You don’t own \(instrument.symbol)")
                            .font(.footnote).foregroundStyle(.secondary)
                        Picker("Order type", selection: Binding(get: { type }, set: { type = $0; error = nil })) {
                            Text("Market: fill at the latest close").tag(Order.Kind.market)
                            Text("Limit: fill only at my price or better").tag(Order.Kind.limit)
                        }
                    }
                    Section {
                        LabeledContent("Shares") {
                            TextField("Shares", text: $quantity, prompt: Text("0"))
                                .multilineTextAlignment(.trailing).monospacedDigit()
                                #if os(iOS)
                                .keyboardType(.decimalPad)
                                #endif
                                .onChange(of: quantity) { error = nil }
                        }
                        FieldError(error: error, field: "quantity")
                        if side == .sell && shares.available > 0 {
                            Button("Sell all \(Holdings.formatShares(shares.available)) shares") { quantity = Holdings.formatShares(shares.available).replacingOccurrences(of: ",", with: ""); error = nil }
                        }
                        if type == .limit {
                            LabeledContent("Limit price per share") {
                                TextField("Limit price per share", text: $limit, prompt: Text(quote.map { MoneyMath.toDecimalString($0.priceCents) } ?? "0.00"))
                                    .multilineTextAlignment(.trailing).monospacedDigit()
                                    #if os(iOS)
                                    .keyboardType(.decimalPad)
                                    #endif
                                    .onChange(of: limit) { error = nil }
                            }
                            FieldError(error: error, field: "limitPrice")
                        }
                    } footer: {
                        Text(type == .limit
                             ? "Fractional shares are allowed, up to 4 decimal places. \(side == .buy ? "Buys at this price or lower" : "Sells at this price or higher"). Expires after \(Orders.limitOrderDays) days if it doesn’t fill."
                             : "Fractional shares are allowed, up to 4 decimal places.")
                    }
                    Section {
                        LabeledContent("Latest close", value: quote.map { "\(MoneyFormat.string($0.priceCents)) on \($0.asOf.formatted())" } ?? "No price yet")
                        LabeledContent(side == .buy ? "Estimated cost" : "Estimated proceeds", value: estimate.map { MoneyFormat.string($0) } ?? "—")
                        LabeledContent("Commission", value: "$0.00")
                        if !marketOpen && type == .market {
                            Label("Markets are closed at the weekend. A market order placed now fills at the close on \(MarketData.nextTradingDay(today).formatted()).", systemImage: "info.circle")
                        }
                    }
                    ExplainSection(conceptId: "market-vs-limit")
                }
            }
            .navigationTitle("\(side == .buy ? "Buy" : "Sell") \(account == .retirement ? "in your retirement plan" : "an investment")")
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    if reviewing { Button("Edit order") { reviewing = false } } else { Button("Cancel") { dismiss() } }
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button(reviewing ? "Confirm order" : model.settings.confirmTransactions ? "Review order" : side == .buy ? "Place buy order" : "Place sell order") {
                        submit(instrument: instrument, units: units, limitCents: limitCents, shares: shares)
                    }
                }
            }
            .onAppear {
                if instrumentId.isEmpty { instrumentId = request.instrumentId ?? offered[0].id }
                side = request.side
            }
        }
    }

    private func submit(instrument: MarketData.Instrument, units: Int?, limitCents: Cents?, shares: Orders.SharesAvailable) {
        if !reviewing {
            if units == nil || units! <= 0 {
                error = DomainError(.validation, "Enter a number of shares, such as 2 or 1.5 (up to 4 decimal places)", field: "quantity"); return
            }
            if side == .sell && units! > shares.available {
                error = DomainError(.validation, shares.held == 0 ? "You do not own any \(instrument.symbol)" : "You can sell up to \(Holdings.formatShares(shares.available)) shares", field: "quantity"); return
            }
            if type == .limit && (limitCents == nil || limitCents! <= .zero) {
                error = DomainError(.validation, "Enter a limit price greater than $0", field: "limitPrice"); return
            }
            if model.settings.confirmTransactions { reviewing = true; return }
        }
        guard let units else { return }
        let order = OrderRequest(account: request.account == .retirement ? .retirement : nil, instrumentId: instrument.id, side: side, type: type, quantityUnits: units, limitPriceCents: type == .limit ? limitCents : nil)
        switch model.placeOrder(order, key: key) {
        case .failure(let e):
            reviewing = false
            error = e
        case .success(let placed):
            key = UUID().uuidString
            if placed.status == .filled {
                done("\(placed.side == .buy ? "Bought" : "Sold") \(Holdings.formatShares(placed.quantityUnits)) \(instrument.symbol). Filled at \(MoneyFormat.string(placed.fillPriceCents ?? .zero)) a share (\(placed.id)).")
            } else if placed.status == .open {
                done("Order \(placed.id) is open. " + (placed.type == .limit
                    ? "It fills at the first close at or \(placed.side == .buy ? "below" : "above") \(MoneyFormat.string(placed.limitPriceCents ?? .zero)), or expires on \(placed.expiresOn?.formatted() ?? "")."
                    : "It fills at the next close."))
            } else {
                done("Order \(placed.id) was \(placed.status.rawValue): \(placed.reason ?? "it did not fill")")
            }
            dismiss()
        }
    }
}

/// Moves money between the bank and the brokerage account, or contributes to the retirement plan
/// (`AddMoneyDialog.tsx`). It is an ordinary ledger transfer; the ledger refuses withdrawals from the plan.
struct MoneyTransferView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    let request: TransferRequest
    let done: (String) -> Void

    @State private var bankId = ""
    @State private var amount = ""
    @State private var error: DomainError?
    @State private var key = UUID().uuidString

    var body: some View {
        let plan = request.account == .retirement
        let banks = model.snapshot.accounts.filter { $0.account.kind == .checking || $0.account.kind == .savings }
        let power = Orders.buyingPower(model.ledger, model.investing.orders, today: model.today, account: request.account)
        NavigationStack {
            Form {
                Section {
                    CentsTextField(label: "Amount", text: $amount).onChange(of: amount) { error = nil }
                    FieldError(error: error, field: "amount")
                    Picker(request.direction == .in ? "From" : "To", selection: $bankId) {
                        ForEach(banks, id: \.account.id) { v in
                            Text("\(v.account.name)\(v.account.mask.map { " ••\($0)" } ?? "") (\(MoneyFormat.string(v.balance.available)) available)").tag(v.account.id)
                        }
                    }
                } footer: {
                    if request.direction == .out {
                        Text("\(MoneyFormat.string(power.available)) can be moved\(power.reserved > .zero ? "; \(MoneyFormat.string(power.reserved)) is held for open buy orders" : "").")
                    } else {
                        Text(plan ? "A one-time contribution from your simulated bank. Money in the plan stays there until retirement; withdrawals are not simulated." : "A transfer between your simulated accounts. No real money moves.")
                    }
                }
                if let error, error.field != "amount" {
                    Section { Label(error.message, systemImage: "exclamationmark.triangle").foregroundStyle(Palette.negative) }
                }
            }
            .navigationTitle(plan ? "Contribute to your retirement plan" : request.direction == .in ? "Add money to invest" : "Move money to your bank")
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button(plan ? "Contribute" : request.direction == .in ? "Add money" : "Move money") { submit(power: power, plan: plan) }
                }
            }
            .onAppear { if bankId.isEmpty { bankId = banks.first?.account.id ?? "" } }
        }
    }

    private func submit(power: Orders.BuyingPower, plan: Bool) {
        guard let cents = MoneyMath.parse(amount), cents > .zero else {
            error = DomainError(.invalidAmount, "Enter an amount greater than $0, such as 500", field: "amount"); return
        }
        if request.direction == .out && cents > power.available {
            error = DomainError(.invalidAmount, power.reserved > .zero
                ? "You can move up to \(MoneyFormat.string(power.available)). The rest is held for your open buy orders; cancel one to free its cash."
                : "You can move up to \(MoneyFormat.string(power.available))", field: "amount")
            return
        }
        let cash = request.account.cashAccountId
        let (from, to) = request.direction == .in ? (bankId, cash) : (cash, bankId)
        let description = plan ? "Contribution to retirement plan" : request.direction == .in ? "Transfer to brokerage" : "Transfer from brokerage"
        switch model.post(.transfer(fromAccountId: from, toAccountId: to, amount: cents), idempotencyKey: key, description: description) {
        case .failure(let e): error = e
        case .success:
            key = UUID().uuidString
            done("\(plan ? "Contribution added to your retirement plan" : request.direction == .in ? "Money added to your brokerage account" : "Money moved to your bank"): \(MoneyFormat.string(cents)) transferred.")
            dismiss()
        }
    }
}

/// The account's target mix next to its current mix, with editing and rebalancing (`TargetMix.tsx`).
struct TargetMixSection: View {
    @Environment(AppModel.self) private var model
    let account: InvestAccount
    @State private var editing = false
    @State private var reviewing = false

    private static let driftNoticeBps = 500
    static func percent(_ bps: Int) -> String { MoneyMath.formatRate(bps, digits: bps % 100 == 0 ? 0 : 1) }

    var body: some View {
        let target = model.investing.target(for: account)
        let plan = (target?.isEmpty == false) ? Rebalancing.plan(model.ledger, model.investing.orders, account: account, target: target!, today: model.today) : nil
        Section {
            if let plan {
                if plan.maxDriftBps >= Self.driftNoticeBps {
                    Label {
                        VStack(alignment: .leading, spacing: 2) {
                            Text("Off target by up to \(Self.percent(plan.maxDriftBps))").font(.headline)
                            Text("Rebalancing would bring each investment back to its share. It is a choice, not a rule: some people rebalance on a schedule, others when the drift passes a threshold.")
                        }
                    } icon: { Image(systemName: "exclamationmark.triangle").foregroundStyle(Palette.warning) }
                } else if plan.orders.isEmpty {
                    Text("On target. Nothing to trade.").foregroundStyle(.secondary)
                } else {
                    Text("Within \(Self.percent(plan.maxDriftBps)) of target.").foregroundStyle(.secondary)
                }
                ForEach(plan.lines, id: \.instrumentId) { line in
                    let symbol = MarketData.instrument(line.instrumentId)?.symbol ?? line.instrumentId
                    VStack(alignment: .leading, spacing: 4) {
                        HStack {
                            Text(symbol).fontWeight(.medium)
                            Spacer()
                            Text("Now \(Self.percent(line.currentBps)) · target \(Self.percent(line.targetBps))").monospacedDigit()
                        }
                        ProgressView(value: Double(min(line.currentBps, Rebalancing.fullWeight)), total: Double(Rebalancing.fullWeight))
                        Text(abs(line.gap.rawValue) < 100 ? "No trade needed" : "\(line.gap > .zero ? "Buy" : "Sell") about \(MoneyFormat.string(Cents(abs(line.gap.rawValue))))")
                            .font(.caption).foregroundStyle(.secondary)
                    }
                    .accessibilityElement(children: .combine)
                }
                Button("Rebalance") { reviewing = true }.disabled(plan.orders.isEmpty)
            } else {
                Text("No target yet. A common starting point is a mix of a broad stock fund and a bond fund, such as 60% and 40%.").foregroundStyle(.secondary)
            }
            Button(plan == nil ? "Set a target" : "Change target") { editing = true }
        } header: {
            Text("Target mix")
        } footer: {
            if let plan {
                Text("Shares are of \(MoneyFormat.string(plan.total)): the investments plus the cash available to invest. Prices move, so the mix drifts; rebalancing sells what has grown past its share and buys what has fallen behind.")
            } else {
                Text("Choose how much of the account each investment should be.")
            }
        }
        .sheet(isPresented: $editing) { TargetEditor(account: account, current: target ?? []) }
        .sheet(isPresented: $reviewing) { RebalanceSheet(account: account) }
    }
}

private struct TargetEditor: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    let account: InvestAccount
    let current: [TargetLine]
    @State private var values: [String: String] = [:]
    @State private var error: String?

    var body: some View {
        let offered = MarketData.instruments.filter { account.offers($0) }
        let parsed = offered.map { i -> TargetLine? in
            let text = (values[i.id] ?? "").trimmingCharacters(in: .whitespaces)
            if text.isEmpty { return TargetLine(instrumentId: i.id, weightBps: 0) }
            guard let n = Double(text), n.isFinite else { return nil }
            return TargetLine(instrumentId: i.id, weightBps: JS.round(n * 100))
        }
        let total = parsed.compactMap { $0?.weightBps }.reduce(0, +)
        NavigationStack {
            Form {
                if let error { Section { Label(error, systemImage: "exclamationmark.triangle").foregroundStyle(Palette.negative) } }
                Section {
                    ForEach(offered) { i in
                        LabeledContent("\(i.symbol) · \(i.name) (%)") {
                            TextField("\(i.symbol) share", text: Binding(get: { values[i.id] ?? "" }, set: { values[i.id] = $0; error = nil }), prompt: Text("0"))
                                .multilineTextAlignment(.trailing).monospacedDigit().frame(maxWidth: 80)
                                #if os(iOS)
                                .keyboardType(.decimalPad)
                                #endif
                        }
                    }
                } footer: {
                    Text("Total: \(TargetMixSection.percent(total)) of 100%. Give each investment a share of the account and leave the rest blank. This is your plan, not a recommendation.")
                        .foregroundStyle(total == Rebalancing.fullWeight ? Palette.positive : .secondary)
                }
                if !current.isEmpty {
                    Section { Button("Clear target", role: .destructive) { save([]) } }
                }
            }
            .navigationTitle("Set a target mix")
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Save target") {
                        if parsed.contains(where: { $0 == nil || $0!.weightBps < 0 || $0!.weightBps > Rebalancing.fullWeight }) {
                            error = "Enter each share as a percentage from 0 to 100, such as 60 or 12.5"; return
                        }
                        if total != Rebalancing.fullWeight { error = "The shares add up to \(TargetMixSection.percent(total)); make them add up to 100%"; return }
                        save(parsed.compactMap { $0 }.filter { $0.weightBps > 0 })
                    }
                }
            }
            .onAppear {
                if values.isEmpty {
                    for i in offered {
                        let bps = current.first { $0.instrumentId == i.id }?.weightBps ?? 0
                        values[i.id] = bps == 0 ? "" : JS.number(Double(bps) / 100)
                    }
                }
            }
        }
    }

    private func save(_ lines: [TargetLine]) {
        switch model.setTargets(account, lines: lines) {
        case .success: dismiss()
        case .failure(let e): error = e.message
        }
    }
}

private struct RebalanceSheet: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    let account: InvestAccount
    @State private var error: String?
    @State private var key = UUID().uuidString

    var body: some View {
        let today = model.today
        let plan = Rebalancing.plan(model.ledger, model.investing.orders, account: account, target: model.investing.target(for: account) ?? [], today: today)
        let marketOpen = MarketData.isTradingDay(today)
        NavigationStack {
            Form {
                if let error { Section { Label(error, systemImage: "exclamationmark.triangle").foregroundStyle(Palette.negative) } }
                if !marketOpen {
                    Section { Label("Markets are closed today. Rebalance on \(MarketData.nextTradingDay(today).formatted()) or another weekday, so the sells fill before the buys.", systemImage: "info.circle") }
                }
                Section {
                    if plan.orders.isEmpty { Text("The account is already on target.").foregroundStyle(.secondary) }
                    ForEach(Array(plan.orders.enumerated()), id: \.offset) { _, o in
                        let price = MarketData.latestPrice(o.instrumentId, today)?.priceCents ?? .zero
                        LabeledContent(Orders.describe(side: o.side, type: o.type, quantityUnits: o.quantityUnits, instrumentId: o.instrumentId, limitPriceCents: o.limitPriceCents, account: o.account),
                                       value: "about \(MoneyFormat.string(Holdings.extendedValue(quantityUnits: o.quantityUnits, priceCents: price)))")
                    }
                } footer: {
                    Text("Market orders at the latest close: sells first, then buys with the proceeds and your available cash. Every order fills or none does. Shares are rounded down to 1/10,000, so a few cents may stay in cash. Selling in a real taxable account can mean tax on gains; taxes are not simulated here.")
                }
            }
            .navigationTitle("Rebalance to your target")
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Place \(plan.orders.count) \(plan.orders.count == 1 ? "order" : "orders")") {
                        switch model.rebalance(account, key: key) {
                        case .success: key = UUID().uuidString; dismiss()
                        case .failure(let e): error = e.message
                        }
                    }
                    .disabled(!marketOpen || plan.orders.isEmpty)
                }
            }
        }
    }
}

/// One fictional investment: price, chart, facts and the learner's position (`SecurityPage.tsx`).
struct SecurityView: View {
    @Environment(AppModel.self) private var model
    let instrumentId: String
    @State private var rangeDays = 91
    @State private var ticket: TicketRequest?
    @State private var notice: String?

    struct Range: Identifiable {
        var id: Int { days }
        var days: Int
        var label: String
    }
    private static let ranges = [Range(days: 30, label: "1 month"), Range(days: 91, label: "3 months"), Range(days: 365, label: "1 year")]

    var body: some View {
        if let instrument = MarketData.instrument(instrumentId) {
            let today = model.today
            let candidate = today.adding(days: -rangeDays)
            let from = candidate < MarketData.historyStart ? MarketData.historyStart : candidate
            let history = MarketData.priceHistory(instrumentId, from: from, to: today)
            let latest = history.last
            let rangeChange = MarketData.priceChange(instrumentId, from: from, to: today)
            let dayChange = latest.flatMap { MarketData.priceChange(instrumentId, from: $0.asOf.adding(days: -1), to: $0.asOf) }
            let yearChange = MarketData.priceChange(instrumentId, from: today.adding(days: -365), to: today)
            let portfolio = model.portfolio(.brokerage)
            let holding = portfolio.holdings.first { $0.instrument.id == instrumentId }
            let openOrders = portfolio.openOrders.filter { $0.instrumentId == instrumentId }
            let rangeLabel = Self.ranges.first { $0.days == rangeDays }?.label ?? ""
            List {
                Section {
                    Text(instrument.description)
                    HStack {
                        SimulatedTag()
                        Text("\(instrument.typeLabel) · \(instrument.assetClass.label) · \(Self.riskLabel(instrument.risk))").font(.caption).foregroundStyle(instrument.risk == .higher ? Palette.warning : .secondary)
                    }
                    DataNotice()
                }
                if let notice { Section { Label(notice, systemImage: "checkmark.circle").foregroundStyle(Palette.positive) } }
                Section("Price") {
                    LabeledContent("Latest close", value: latest.map { "\(MoneyFormat.string($0.priceCents)) on \($0.asOf.formatted())" } ?? "No price yet")
                    LabeledContent("Since the previous close") { if let dayChange { ChangeText(bps: dayChange.changeBps) } else { Text("—") } }
                    LabeledContent("Over \(rangeLabel)") { if let rangeChange { ChangeText(bps: rangeChange.changeBps) } else { Text("—") } }
                    LabeledContent("Over 1 year") { if let yearChange { ChangeText(bps: yearChange.changeBps) } else { Text("—") } }
                    Picker("Chart range", selection: $rangeDays) {
                        ForEach(Self.ranges) { Text($0.label).tag($0.days) }
                    }
                    .pickerStyle(.segmented)
                    Chart(history, id: \.asOf) { p in
                        LineMark(x: .value("Date", p.asOf.dayNumber), y: .value("Close", Double(p.priceCents.rawValue) / 100))
                            .foregroundStyle(Palette.primary)
                    }
                    .chartXAxis(.hidden)
                    .chartYScale(domain: .automatic(includesZero: false))
                    .frame(minHeight: 180)
                    .accessibilityLabel("\(instrument.symbol) closing price, \(rangeLabel)")
                    .accessibilityValue(rangeChange.map { "From \(MoneyFormat.string($0.from.priceCents)) on \($0.from.asOf.formatted()) to \(MoneyFormat.string($0.to.priceCents)) on \($0.to.asOf.formatted())." } ?? "No prices in this range.")
                    Text("Synthetic closing prices on weekdays. Past movement in a simulation says nothing about the future.").font(.caption).foregroundStyle(.secondary)
                }
                Section("About this investment") {
                    LabeledContent("Type", value: instrument.typeLabel)
                    LabeledContent("Asset class", value: instrument.assetClass.label)
                    LabeledContent("What it holds", value: instrument.holdingsSummary)
                    LabeledContent("Yearly cost (expense ratio)", value: instrument.expenseRatioBps.map { MoneyMath.formatRate($0) } ?? "None: a single stock has no fund cost")
                    LabeledContent("Commission per trade", value: "$0.00")
                    LabeledContent("Dividends", value: instrument.distribution.map { d in
                        let next = Distributions.nextPayoutDate(instrument, after: today)
                        return "\(MoneyMath.formatRate(d.yieldBps)) a year, paid \(d.frequency == .monthly ? "monthly" : "quarterly")\(next.map { "; next on \($0.formatted())" } ?? "")"
                    } ?? "None: this company keeps its profits to grow")
                }
                ExplainSection(conceptId: instrument.expenseRatioBps != nil ? "expense-ratio" : "diversification")
                Section("Your position") {
                    if !portfolio.opened {
                        Text("Open a brokerage account on the Investing screen to buy \(instrument.symbol).").foregroundStyle(.secondary)
                    } else if let holding {
                        LabeledContent("Shares", value: Holdings.formatShares(holding.quantityUnits))
                        LabeledContent("Market value", value: MoneyFormat.string(holding.marketValue))
                        LabeledContent("Cost basis", value: MoneyFormat.string(holding.costBasis))
                        LabeledContent("Average cost per share", value: MoneyFormat.string(Cents(JS.round(Double(holding.costBasis.rawValue * Holdings.shareScale) / Double(holding.quantityUnits)))))
                        LabeledContent("Unrealized gain or loss") { MoneyText(amount: holding.unrealizedGain, style: .signed) }
                        if instrument.distribution != nil {
                            LabeledContent("Expected dividends", value: "About \(MoneyFormat.string(Distributions.estimatedAnnualIncome(instrument, marketValue: holding.marketValue))) a year")
                        }
                    } else {
                        Text("You don’t own \(instrument.symbol).").foregroundStyle(.secondary)
                    }
                    ForEach(openOrders) { o in Text("Open order \(o.id): \(Orders.describe(o))").font(.footnote).foregroundStyle(.secondary) }
                }
            }
            .navigationTitle("\(instrument.symbol) · \(instrument.name)")
            .toolbar {
                ToolbarItemGroup(placement: .primaryAction) {
                    WatchButton(instrument: instrument)
                    if portfolio.opened {
                        Button("Buy") { ticket = TicketRequest(account: .brokerage, instrumentId: instrumentId, side: .buy) }
                        if holding != nil { Button("Sell") { ticket = TicketRequest(account: .brokerage, instrumentId: instrumentId, side: .sell) } }
                    }
                }
            }
            .sheet(item: $ticket) { request in OrderTicketView(request: request) { message in notice = message } }
            .announce(notice)
        } else {
            ContentUnavailableView("Investment not found", systemImage: "questionmark.circle")
        }
    }

    static func riskLabel(_ risk: MarketData.Risk) -> String {
        switch risk {
        case .lower: return "Lower risk"
        case .moderate: return "Moderate risk"
        case .higher: return "Higher risk"
        }
    }
}
