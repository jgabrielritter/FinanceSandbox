import SwiftUI
import Charts
import FinanceDomain
import FinancePersistence
import FinancePresentation

/// Buy or sell a fictional investment (`OrderTicketDialog.tsx`), redesigned as a simulated trade
/// ticket: asset and latest close, buy or sell, market or limit, shares or dollars, buying power,
/// an estimate, then a review with a swipe-up confirmation (and a button that does the same), and
/// a result screen. The engine checks buying power and holdings and decides whether the order fills
/// now. The idempotency key is kept until an order is placed, so a double tap, a swipe plus a tap,
/// or a retry places one order.
struct OrderTicketView: View {
    @Environment(AppModel.self) private var model
    @Environment(AppRouter.self) private var router
    @Environment(\.dismiss) private var dismiss
    let request: TicketRequest
    let done: (String) -> Void

    private enum Stage { case edit, review, result(ResultInfo) }
    private struct ResultInfo {
        var outcome: ResultStateView.Outcome
        var title: String
        var message: String
        var details: [(String, String)]
    }

    @State private var instrumentId = ""
    @State private var side: Order.Side = .buy
    @State private var type: Order.Kind = .market
    @State private var mode: TradeInputMode = .shares
    @State private var quantity = ""
    @State private var limit = ""
    @State private var error: DomainError?
    @State private var stage: Stage = .edit
    @State private var key = UUID().uuidString
    @State private var submitting = false
    /// A new confirmation control after a failed attempt, so the learner can try again.
    @State private var attempt = 0
    /// Counts refusals (validation or engine), for the error haptic and the field's shake.
    @State private var errorPulse = 0
    @FocusState private var quantityFocused: Bool
    @Environment(\.reducedMotion) private var reducedMotion

    /// Which stage is showing, for the stage transition.
    private var stageKey: Int {
        switch stage {
        case .edit: return 0
        case .review: return 1
        case .result: return 2
        }
    }

    var body: some View {
        let account = request.account
        let offered = MarketData.instruments.filter { account.offers($0) }
        let id = instrumentId.isEmpty ? (request.instrumentId ?? offered[0].id) : instrumentId
        let instrument = MarketData.instrument(id) ?? offered[0]
        let today = model.today
        let quote = MarketData.latestPrice(id, today)
        let limitCents = MoneyMath.parse(limit)
        let priceForEstimate = type == .limit ? limitCents : quote?.priceCents
        let parsed = TradeAmount.units(quantity, mode: mode, price: priceForEstimate)
        let units: Int? = { if case .success(let u) = parsed { return u } else { return nil } }()
        let power = Orders.buyingPower(model.ledger, model.investing.orders, today: today, account: account)
        let shares = Orders.sharesAvailable(model.ledger, model.investing.orders, instrumentId: id, account: account)
        let estimate: Cents? = units.flatMap { u in priceForEstimate.flatMap { $0 > .zero ? Holdings.extendedValue(quantityUnits: u, priceCents: $0) : nil } }
        let marketOpen = MarketData.isTradingDay(today)
        let fillText = type == .limit
            ? "At the first close at or \(side == .buy ? "below" : "above") your limit, within \(Orders.limitOrderDays) days"
            : marketOpen ? "Now, at the latest close (\(quote.map { MoneyFormat.string($0.priceCents) } ?? "—"))" : "At the close on \(MarketData.nextTradingDay(today).formatted())"
        NavigationStack {
            Group {
                switch stage {
                case .edit:
                    editForm(account: account, offered: offered, id: id, instrument: instrument, quote: quote, units: units, estimate: estimate,
                             power: power, shares: shares, marketOpen: marketOpen, fillText: fillText)
                        .motionTransition(.stage)
                case .review:
                    review(account: account, instrument: instrument, units: units, limitCents: limitCents, estimate: estimate, fillText: fillText, shares: shares, power: power)
                        .motionTransition(.stage)
                case .result(let info):
                    ResultStateView(outcome: info.outcome, title: info.title, message: info.message, details: info.details,
                                    primaryTitle: ContentStandards.Actions.viewPortfolio, primary: { router.section = .investing; dismiss() },
                                    secondaryTitle: ContentStandards.Actions.done, secondary: { dismiss() })
                        .motionTransition(.fade)
                }
            }
            // Edit, review and result move like pages of one flow.
            .motion(Motion.navigation, value: stageKey)
            .navigationTitle(title(account: account, instrument: instrument))
            .keyboardDoneButton()
            #if os(iOS)
            .navigationBarTitleDisplayMode(.inline)
            #endif
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    switch stage {
                    case .edit: Button("Cancel") { dismiss() }
                    case .review: Button("Edit order") { stage = .edit }
                    case .result: EmptyView()
                    }
                }
            }
            .onAppear {
                if instrumentId.isEmpty { instrumentId = request.instrumentId ?? offered[0].id }
                side = request.side
            }
        }
        .interactiveDismissDisabled(submitting)
        .haptic(.transactionFailure, trigger: errorPulse)
    }

    /// Shows a refusal: the reason in words, an error haptic and a short shake of the amount.
    private func fail(_ problem: DomainError) {
        error = problem
        errorPulse += 1
    }

    private func title(account: InvestAccount, instrument: MarketData.Instrument) -> String {
        if case .result = stage { return "Simulated order" }
        return "\(side == .buy ? "Buy" : "Sell") \(instrument.symbol)\(account == .retirement ? " · retirement plan" : "")"
    }

    // MARK: - Edit

    @ViewBuilder
    private func editForm(account: InvestAccount, offered: [MarketData.Instrument], id: String, instrument: MarketData.Instrument, quote: MarketData.PriceObservation?,
                          units: Int?, estimate: Cents?, power: Orders.BuyingPower, shares: Orders.SharesAvailable, marketOpen: Bool, fillText: String) -> some View {
        CardPage(animatesEntrance: false) {
            FinancialCard {
                HStack(alignment: .top) {
                    VStack(alignment: .leading, spacing: Spacing.xxs) {
                        Menu {
                            Picker("Investment", selection: Binding(get: { id }, set: { instrumentId = $0; error = nil })) {
                                ForEach(offered) { Text("\($0.symbol) · \($0.name)").tag($0.id) }
                            }
                        } label: {
                            HStack(spacing: Spacing.xs) {
                                Text(instrument.symbol).font(AppFont.title)
                                Image(systemName: "chevron.up.chevron.down").font(.caption)
                            }
                        }
                        .accessibilityLabel("Investment: \(instrument.symbol), \(instrument.name). Change investment")
                        Text(instrument.name).font(AppFont.detail).foregroundStyle(Palette.textSecondary)
                    }
                    Spacer()
                    VStack(alignment: .trailing, spacing: Spacing.xxs) {
                        Text(quote.map { MoneyFormat.string($0.priceCents) } ?? "No price yet").font(AppFont.metric)
                        Text(quote.map { "Latest close, \($0.asOf.formatted(.short))" } ?? "").font(AppFont.caption).foregroundStyle(Palette.textSecondary)
                    }
                    .accessibilityElement(children: .combine)
                }
                FieldError(error: error, field: "instrumentId")
                TradeSideSelector(side: Binding(get: { side }, set: { side = $0; error = nil }))
                HStack {
                    Text("Order type").font(AppFont.body)
                    Spacer()
                    Picker("Order type", selection: Binding(get: { type }, set: { type = $0; error = nil })) {
                        Text("Market").tag(Order.Kind.market)
                        Text("Limit").tag(Order.Kind.limit)
                    }
                    .pickerStyle(.menu)
                }
                Text(type == .limit ? "Limit: fills only at your price or better." : "Market: fills at the latest synthetic close.")
                    .font(AppFont.caption).foregroundStyle(Palette.textSecondary)
            }
            if let error, error.field == nil || !["quantity", "limitPrice", "instrumentId"].contains(error.field!) {
                Banner(kind: .error, message: "\(error.message) \(ContentStandards.Failure.inputKept)")
            }
            FinancialCard {
                Picker("Enter the order in", selection: Binding(get: { mode }, set: { mode = $0; quantity = ""; error = nil })) {
                    ForEach(TradeInputMode.allCases) { Text($0.title).tag($0) }
                }
                .pickerStyle(.segmented)
                VStack(spacing: Spacing.xs) {
                    TextField(mode == .shares ? "Shares" : "Amount", text: $quantity, prompt: Text(mode == .shares ? "0" : "$0"))
                        .font(AppFont.hero)
                        .multilineTextAlignment(.center)
                        #if os(iOS)
                        .keyboardType(.decimalPad)
                        #endif
                        .accessibilityLabel(mode == .shares ? "Number of shares" : "Amount in dollars")
                        .accessibilityIdentifier("ticket.quantity")
                        .focused($quantityFocused)
                        .onChange(of: quantity) { error = nil }
                    Text(conversion(units: units, estimate: estimate, instrument: instrument))
                        .font(AppFont.detail).foregroundStyle(Palette.textSecondary)
                        .multilineTextAlignment(.center)
                }
                .frame(maxWidth: .infinity)
                .padding(.vertical, Spacing.s)
                .background {
                    // The amount is the heart of the ticket: it is outlined while being typed in,
                    // and in the loss colour when it was refused.
                    let invalid = error?.field == "quantity"
                    RoundedRectangle(cornerRadius: Radius.control, style: .continuous)
                        .fill(Palette.surfaceSecondary.opacity(quantityFocused || invalid ? 0.6 : 0))
                        .overlay {
                            RoundedRectangle(cornerRadius: Radius.control, style: .continuous)
                                .strokeBorder(invalid ? Palette.negative : quantityFocused ? Palette.accent : Color.clear, lineWidth: 1.5)
                        }
                }
                .motion(Motion.interaction, value: quantityFocused)
                .motion(Motion.interaction, value: error?.field)
                .shake(trigger: errorPulse)
                FieldError(error: error, field: "quantity")
                if side == .sell && shares.available > 0 {
                    Button("Sell all \(Holdings.formatShares(shares.available)) shares") {
                        mode = .shares
                        quantity = Holdings.formatShares(shares.available).replacingOccurrences(of: ",", with: "")
                        error = nil
                    }
                    .font(AppFont.label)
                }
                if type == .limit {
                    HStack {
                        Text("Limit price per share")
                        Spacer()
                        TextField("Limit price per share", text: $limit, prompt: Text(quote.map { MoneyMath.toDecimalString($0.priceCents) } ?? "0.00"))
                            .multilineTextAlignment(.trailing).monospacedDigit()
                            #if os(iOS)
                            .keyboardType(.decimalPad)
                            #endif
                            .onChange(of: limit) { error = nil }
                    }
                    FieldError(error: error, field: "limitPrice")
                }
                Text(type == .limit
                     ? "Fractional shares are allowed, up to 4 decimal places. \(side == .buy ? "Buys at this price or lower" : "Sells at this price or higher"). Expires after \(Orders.limitOrderDays) days if it doesn’t fill."
                     : "Fractional shares are allowed, up to 4 decimal places. A dollar amount is turned into the shares it covers, rounded down.")
                    .font(AppFont.caption).foregroundStyle(Palette.textSecondary)
            }
            FinancialCard {
                if side == .buy {
                    ValueRow(label: "Available buying power", detail: power.reserved > .zero ? "\(MoneyFormat.string(power.reserved)) held for open orders" : nil) {
                        MoneyText(amount: power.available, sensitive: false)
                    }
                } else {
                    ValueRow(label: "Shares you can sell") {
                        Text(shares.held > 0 ? Holdings.formatShares(shares.available) : "None")
                    }
                }
                ValueRow(label: side == .buy ? "Estimated cost" : "Estimated proceeds") { Text(estimate.map { MoneyFormat.string($0) } ?? "—") }
                ValueRow(label: "Commission") { Text("$0.00") }
                ValueRow(label: "When it fills") { Text(fillText).font(AppFont.detail) }
                if !marketOpen && type == .market {
                    Label("The simulated market is closed at the weekend. A market order placed now fills at the close on \(MarketData.nextTradingDay(model.today).formatted()).", systemImage: "moon")
                        .font(AppFont.caption).foregroundStyle(Palette.textSecondary)
                }
            }
            if let e = LearningCatalog.standard.explanations["market-vs-limit"] {
                FinancialCard { ExplainDisclosure(explanation: e) }
            }
            Button(model.settings.confirmTransactions ? ContentStandards.Actions.review : ContentStandards.Actions.placeOrder) {
                proceed(instrument: instrument, units: units, estimate: estimate, power: power, shares: shares)
            }
            .buttonStyle(PrimaryButtonStyle())
            .disabled(submitting)
            .accessibilityIdentifier("ticket.continue")
        }
    }

    private func conversion(units: Int?, estimate: Cents?, instrument: MarketData.Instrument) -> String {
        guard let units else { return mode == .shares ? "Shares of \(instrument.symbol)" : "Dollars of \(instrument.symbol)" }
        switch mode {
        case .shares: return estimate.map { "About \(MoneyFormat.string($0))" } ?? "\(Holdings.formatShares(units)) shares"
        case .dollars: return "About \(Holdings.formatShares(units)) shares\(estimate.map { " for \(MoneyFormat.string($0))" } ?? "")"
        }
    }

    // MARK: - Review

    private func review(account: InvestAccount, instrument: MarketData.Instrument, units: Int?, limitCents: Cents?, estimate: Cents?, fillText: String,
                        shares: Orders.SharesAvailable, power: Orders.BuyingPower) -> some View {
        CardPage(animatesEntrance: false) {
            VStack(alignment: .leading, spacing: Spacing.xs) {
                HStack {
                    Text("Review your simulated order").font(AppFont.label).foregroundStyle(Palette.textSecondary)
                    Spacer()
                    // Buy and sell look different at a glance, with words and a symbol as well as colour.
                    StatusPill(text: side == .buy ? "Buy" : "Sell", symbol: side == .buy ? "plus.circle.fill" : "minus.circle.fill",
                               tone: side == .buy ? .positive : .negative)
                }
                Text("\(side == .buy ? "Buy" : "Sell") \(units.map(Holdings.formatShares) ?? "—") \(instrument.symbol)").font(AppFont.title)
                Text(estimate.map { "\(side == .buy ? "Estimated cost" : "Estimated proceeds") \(MoneyFormat.string($0))" } ?? "").font(AppFont.metric)
            }
            .accessibilityElement(children: .combine)
            FinancialCard {
                if account == .retirement { ValueRow(label: "Account") { Text("Workplace retirement plan") } }
                ValueRow(label: "Investment") { Text("\(instrument.symbol) · \(instrument.name)") }
                ValueRow(label: "Action") { Text(side == .buy ? "Buy" : "Sell") }
                ValueRow(label: "Order type") { Text(type == .limit ? "Limit at \(MoneyFormat.string(limitCents ?? .zero))" : "Market") }
                ValueRow(label: "Shares") { Text(units.map(Holdings.formatShares) ?? "—") }
                ValueRow(label: side == .buy ? "Estimated cost" : "Estimated proceeds") { Text(estimate.map { MoneyFormat.string($0) } ?? "—") }
                ValueRow(label: "Commission") { Text("$0.00") }
                ValueRow(label: "When it fills") { Text(fillText).font(AppFont.detail) }
            }
            Text("A filled order can’t be undone, only offset by a new order in the other direction. This is a simulation: no real money or securities are involved.")
                .font(AppFont.caption).foregroundStyle(Palette.textSecondary)
            SwipeToConfirm(title: ContentStandards.Actions.swipeToPlace, buttonTitle: ContentStandards.Actions.placeOrder,
                           allowsSwipe: ThemeManager.shared.preferences.swipeToConfirm, isEnabled: !submitting) {
                place(instrument: instrument, units: units, limitCents: limitCents, account: account)
            }
            .id(attempt)
        }
    }

    // MARK: - Actions

    private func proceed(instrument: MarketData.Instrument, units: Int?, estimate: Cents?, power: Orders.BuyingPower, shares: Orders.SharesAvailable) {
        let limitCents = MoneyMath.parse(limit)
        if type == .limit && (limitCents == nil || limitCents! <= .zero) {
            fail(DomainError(.validation, ContentStandards.Validation.invalidLimit, field: "limitPrice")); return
        }
        let priceForEstimate = type == .limit ? limitCents : MarketData.latestPrice(instrument.id, model.today)?.priceCents
        switch TradeAmount.units(quantity, mode: mode, price: priceForEstimate) {
        case .failure(let problem):
            fail(DomainError(.validation, problem.message, field: "quantity")); return
        case .success(let u):
            if let problem = TradeAmount.precheck(side: side, units: u, estimate: estimate, buyingPower: power.available,
                                                  sharesAvailable: shares.available, sharesHeld: shares.held, isMarketOrder: type == .market) {
                fail(DomainError(.validation, problem.message, field: "quantity")); return
            }
        }
        if model.settings.confirmTransactions {
            stage = .review
        } else {
            place(instrument: instrument, units: units, limitCents: limitCents, account: request.account)
        }
    }

    private func place(instrument: MarketData.Instrument, units: Int?, limitCents: Cents?, account: InvestAccount) {
        guard let units, !submitting else { return }
        submitting = true
        defer { submitting = false }
        let order = OrderRequest(account: account == .retirement ? .retirement : nil, instrumentId: instrument.id, side: side, type: type,
                                 quantityUnits: units, limitPriceCents: type == .limit ? limitCents : nil)
        switch model.placeOrder(order, key: key) {
        case .failure(let e):
            // Keep everything the learner entered and go back to the form with the reason.
            fail(e)
            attempt += 1
            stage = .edit
        case .success(let placed):
            key = UUID().uuidString
            var details: [(String, String)] = [
                ("Order", placed.id),
                ("Investment", instrument.symbol),
                ("Action", placed.side == .buy ? "Buy" : "Sell"),
                ("Shares", Holdings.formatShares(placed.quantityUnits)),
            ]
            switch placed.status {
            case .filled:
                let price = placed.fillPriceCents ?? .zero
                details.append(("Filled at", MoneyFormat.string(price)))
                details.append((placed.side == .buy ? "Total cost" : "Proceeds", MoneyFormat.string(Holdings.extendedValue(quantityUnits: placed.quantityUnits, priceCents: price))))
                let message = "\(placed.side == .buy ? "Bought" : "Sold") \(Holdings.formatShares(placed.quantityUnits)) \(instrument.symbol). Filled at \(MoneyFormat.string(price)) a share (\(placed.id))."
                done(message)
                stage = .result(ResultInfo(outcome: .success, title: ContentStandards.Success.order, message: message, details: details))
            case .open:
                let message = "Order \(placed.id) is open. " + (placed.type == .limit
                    ? "It fills at the first close at or \(placed.side == .buy ? "below" : "above") \(MoneyFormat.string(placed.limitPriceCents ?? .zero)), or expires on \(placed.expiresOn?.formatted() ?? "")."
                    : "It fills at the next simulated close.")
                done(message)
                stage = .result(ResultInfo(outcome: .pending, title: ContentStandards.Success.orderOpen, message: message, details: details))
            default:
                let message = "Order \(placed.id) was \(placed.status.rawValue): \(placed.reason ?? "it did not fill")"
                done(message)
                stage = .result(ResultInfo(outcome: .failure, title: ContentStandards.Failure.orderTitle, message: message, details: details))
            }
        }
    }
}

/// Buy or sell, as two large labelled choices. The selected one is tinted with its colour (gain
/// colour for buy, loss colour for sell) and the tint slides across, so the change of direction is
/// felt as well as read. Words and symbols carry the meaning; colour only reinforces it.
struct TradeSideSelector: View {
    @Binding var side: Order.Side
    @Namespace private var indicator
    /// Counts the learner's own changes, so a side set by the screen opening plays no haptic.
    @State private var changes = 0
    @Environment(\.reducedMotion) private var reducedMotion

    var body: some View {
        HStack(spacing: Spacing.xxs) {
            option(.buy, title: ContentStandards.Actions.buy, symbol: "plus.circle.fill", color: Palette.positive)
            option(.sell, title: ContentStandards.Actions.sell, symbol: "minus.circle.fill", color: Palette.negative)
        }
        .padding(Spacing.xxs)
        .background(Palette.surfaceSecondary, in: Capsule())
        .haptic(.selectionChange, trigger: changes)
        .accessibilityElement(children: .contain)
        .accessibilityLabel("Action")
    }

    private func option(_ value: Order.Side, title: String, symbol: String, color: Color) -> some View {
        let selected = side == value
        return Button {
            guard side != value else { return }
            changes += 1
            withMotion(Motion.interaction, reduced: reducedMotion) { side = value }
        } label: {
            Label(title, systemImage: symbol)
                .font(AppFont.headline)
                .frame(maxWidth: .infinity, minHeight: 40)
                .foregroundStyle(selected ? color : Palette.textSecondary)
                .background {
                    if selected {
                        Capsule()
                            .fill(color.opacity(0.14))
                            .overlay(Capsule().strokeBorder(color.opacity(0.5), lineWidth: 1))
                            .matchedGeometryEffect(id: "side", in: indicator)
                    }
                }
                .contentShape(Capsule())
        }
        .buttonStyle(PressableButtonStyle())
        .accessibilityLabel(title)
        .accessibilityAddTraits(selected ? .isSelected : [])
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
            Form { Group {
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
            }.listRowBackground(Palette.surface) }.themedList()
            .navigationTitle(plan ? "Contribute to your retirement plan" : request.direction == .in ? "Add money to invest" : "Move money to your bank")
            .keyboardDoneButton()
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button(plan ? "Contribute" : request.direction == .in ? "Add money" : "Move money") { submit(power: power, plan: plan) }
                }
            }
            .onAppear { if bankId.isEmpty { bankId = banks.first?.account.id ?? "" } }
        }
        .haptic(.transactionFailure, trigger: error?.message) { _, new in new != nil }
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
                    Text("On target. Nothing to trade.").foregroundStyle(Palette.textSecondary)
                } else {
                    Text("Within \(Self.percent(plan.maxDriftBps)) of target.").foregroundStyle(Palette.textSecondary)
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
                            .font(.caption).foregroundStyle(Palette.textSecondary)
                    }
                    .accessibilityElement(children: .combine)
                }
                Button("Rebalance") { reviewing = true }.disabled(plan.orders.isEmpty)
            } else {
                Text("No target yet. A common starting point is a mix of a broad stock fund and a bond fund, such as 60% and 40%.").foregroundStyle(Palette.textSecondary)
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
            Form { Group {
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
                        .foregroundStyle(total == Rebalancing.fullWeight ? Palette.positive : Palette.textSecondary)
                }
                if !current.isEmpty {
                    Section { Button("Clear target", role: .destructive) { save([]) } }
                }
            }.listRowBackground(Palette.surface) }.themedList()
            .navigationTitle("Set a target mix")
            .keyboardDoneButton()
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
            Form { Group {
                if let error { Section { Label(error, systemImage: "exclamationmark.triangle").foregroundStyle(Palette.negative) } }
                if !marketOpen {
                    Section { Label("Markets are closed today. Rebalance on \(MarketData.nextTradingDay(today).formatted()) or another weekday, so the sells fill before the buys.", systemImage: "info.circle") }
                }
                Section {
                    if plan.orders.isEmpty { Text("The account is already on target.").foregroundStyle(Palette.textSecondary) }
                    ForEach(Array(plan.orders.enumerated()), id: \.offset) { _, o in
                        let price = MarketData.latestPrice(o.instrumentId, today)?.priceCents ?? .zero
                        LabeledContent(Orders.describe(side: o.side, type: o.type, quantityUnits: o.quantityUnits, instrumentId: o.instrumentId, limitPriceCents: o.limitPriceCents, account: o.account),
                                       value: "about \(MoneyFormat.string(Holdings.extendedValue(quantityUnits: o.quantityUnits, priceCents: price)))")
                    }
                } footer: {
                    Text("Market orders at the latest close: sells first, then buys with the proceeds and your available cash. Every order fills or none does. Shares are rounded down to 1/10,000, so a few cents may stay in cash. Selling in a real taxable account can mean tax on gains; taxes are not simulated here.")
                }
            }.listRowBackground(Palette.surface) }.themedList()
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

/// One fictional investment (`SecurityPage.tsx`): name and ticker, latest close, change over the
/// chosen range, an interactive chart, the learner's position in each account, the facts, related
/// explanations, and a single Trade button that reveals Buy and Sell.
struct SecurityView: View {
    @Environment(AppModel.self) private var model
    let instrumentId: String
    @State private var range: ChartRange?
    @State private var selection: ChartPoint?
    @State private var style: ChartStyle?
    @State private var ticket: TicketRequest?
    @State private var notice: String?
    @State private var choosingTrade = false
    @Environment(\.reducedMotion) private var reducedMotion

    var body: some View {
        if let instrument = MarketData.instrument(instrumentId) {
            content(instrument)
        } else {
            ContentUnavailableView("Investment not found", systemImage: "questionmark.circle")
        }
    }

    private func content(_ instrument: MarketData.Instrument) -> some View {
        let today = model.today
        let full = MarketData.priceHistory(instrumentId, from: MarketData.historyStart, to: today).map { ChartPoint(date: $0.asOf, cents: $0.priceCents) }
        let available = ChartRange.available(dates: full.map(\.date), today: today)
        let current = range.flatMap { available.contains($0) ? $0 : nil } ?? ChartRange.resolve(ThemeManager.shared.preferences.defaultChartRange, available: available) ?? .all
        let visible = ChartSeries.slice(full, range: current, today: today)
        let chartStyle = style ?? ThemeManager.shared.preferences.chartStyle
        let overlays = chartStyle == .advanced ? ChartSeries.movingAverages(full, visible: visible) : []
        let latest = MarketData.latestPrice(instrumentId, today)
        let dayChange = latest.flatMap { MarketData.priceChange(instrumentId, from: $0.asOf.adding(days: -1), to: $0.asOf) }
        let yearChange = MarketData.priceChange(instrumentId, from: today.adding(days: -365), to: today)
        let snapshot = model.investingSnapshot
        let positions: [(InvestAccount, Portfolio.Holding)] = InvestAccount.allCases.compactMap { a in
            snapshot.view(a)?.holdings.first { $0.instrument.id == instrumentId }.map { (a, $0) }
        }
        let openOrders = InvestAccount.allCases.compactMap { snapshot.view($0) }.flatMap(\.openOrders).filter { $0.instrumentId == instrumentId }
        let tradeAccounts = InvestAccount.allCases.filter { snapshot.view($0)?.opened == true && $0.offers(instrument) }
        return CardPage {
            if let notice { Banner(kind: .success, message: notice) { self.notice = nil } }
            VStack(alignment: .leading, spacing: Spacing.xs) {
                HStack(spacing: Spacing.s) {
                    Text(instrument.symbol).font(AppFont.label).foregroundStyle(Palette.textSecondary)
                    SimulatedTag()
                    Spacer()
                    SimulatedMarketPill(today: today)
                }
                Text(instrument.name).font(AppFont.title)
            }
            FinancialCard {
                if visible.count >= 2 {
                    ChartHeader(title: "Latest close", points: visible, selection: selection, range: current,
                                latest: selection == nil ? latest?.priceCents : nil, sensitive: false)
                    PerformanceChart(points: visible, selection: $selection, overlays: overlays, accessibilityTitle: "\(instrument.symbol) closing price, \(current.spokenLabel)")
                    TimeframePicker(ranges: available, selection: Binding(get: { current }, set: { range = $0; selection = nil }))
                } else {
                    Text(latest.map { MoneyFormat.string($0.priceCents) } ?? "No price yet").font(AppFont.hero)
                    Text(ContentStandards.Empty.chart).font(AppFont.caption).foregroundStyle(Palette.textSecondary)
                }
                Picker("Chart style", selection: Binding(get: { chartStyle }, set: { new in withMotion(Motion.card, reduced: reducedMotion) { style = new } })) {
                    ForEach(ChartStyle.allCases) { Text($0.title).tag($0) }
                }
                .pickerStyle(.segmented)
                if chartStyle == .advanced {
                    VStack(alignment: .leading, spacing: Spacing.xs) {
                        ForEach(Array(overlays.enumerated()), id: \.element.id) { index, average in
                            Label(average.label, systemImage: index == 0 ? "line.diagonal" : "line.diagonal.arrow")
                                .foregroundStyle(Palette.series[index % Palette.series.count])
                        }
                        if overlays.isEmpty { Text("Not enough closes in this range for a 20-day average.") }
                        Text("Averages are calculated from the synthetic closing prices. Candlesticks and volume aren’t shown because the simulator generates one closing price per weekday, with no open, high, low or trading volume.")
                            .foregroundStyle(Palette.textSecondary)
                    }
                    .font(AppFont.caption)
                }
            }
            MetricGrid {
                MetricTile(label: "Since the previous close") { if let dayChange { ChangeText(bps: dayChange.changeBps, digits: 2) } else { Text("—") } }
                MetricTile(label: "Over 1 year") { if let yearChange { ChangeText(bps: yearChange.changeBps, digits: 2) } else { Text("—") } }
            }
            positionCard(instrument, positions: positions, openOrders: openOrders, opened: !tradeAccounts.isEmpty || snapshot.view(.brokerage)?.opened == true)
            FinancialCard(title: "About \(instrument.symbol)") {
                Text(instrument.description).font(AppFont.body)
                ValueRow(label: "Type") { Text(instrument.typeLabel) }
                ValueRow(label: "Asset class") { Text(instrument.assetClass.label) }
                ValueRow(label: "Risk") { Text(Self.riskLabel(instrument.risk)).foregroundStyle(instrument.risk == .higher ? Palette.warning : Palette.textPrimary) }
                ValueRow(label: "What it holds") { Text(instrument.holdingsSummary) }
                ValueRow(label: "Yearly cost (expense ratio)") { Text(instrument.expenseRatioBps.map { MoneyMath.formatRate($0) } ?? "None: a single stock has no fund cost") }
                ValueRow(label: "Commission per trade") { Text("$0.00") }
                ValueRow(label: "Dividends") {
                    Text(instrument.distribution.map { d in
                        let next = Distributions.nextPayoutDate(instrument, after: today)
                        return "\(MoneyMath.formatRate(d.yieldBps)) a year, paid \(d.frequency == .monthly ? "monthly" : "quarterly")\(next.map { "; next on \($0.formatted())" } ?? "")"
                    } ?? "None: this company keeps its profits to grow")
                }
                DataNotice(compact: true)
            }
            FinancialCard(title: "Learn") {
                if let e = LearningCatalog.standard.explanations[instrument.expenseRatioBps != nil ? "expense-ratio" : "diversification"] {
                    ExplainDisclosure(explanation: e)
                }
                if let e = LearningCatalog.standard.explanations["market-vs-limit"] {
                    ExplainDisclosure(explanation: e)
                }
            }
        }
        .navigationTitle(instrument.symbol)
        #if os(iOS)
        .navigationBarTitleDisplayMode(.inline)
        #endif
        .toolbar {
            ToolbarItem(placement: .primaryAction) { WatchButton(instrument: instrument) }
        }
        .safeAreaInset(edge: .bottom) {
            if !tradeAccounts.isEmpty {
                Button(ContentStandards.Actions.trade) { choosingTrade = true }
                    .buttonStyle(PrimaryButtonStyle())
                    .padding(.horizontal, Layout.screenPadding)
                    .padding(.vertical, Spacing.s)
                    .frame(maxWidth: Layout.readableWidth)
                    .frame(maxWidth: .infinity)
                    .background(.bar)
                    .accessibilityIdentifier("security.trade")
            }
        }
        .confirmationDialog("Trade \(instrument.symbol)", isPresented: $choosingTrade, titleVisibility: .visible) {
            ForEach(tradeAccounts, id: \.self) { account in
                let suffix = tradeAccounts.count > 1 ? (account == .retirement ? " in retirement plan" : " in brokerage") : ""
                Button("\(ContentStandards.Actions.buy)\(suffix)") { ticket = TicketRequest(account: account, instrumentId: instrumentId, side: .buy) }
                if positions.contains(where: { $0.0 == account }) {
                    Button("\(ContentStandards.Actions.sell)\(suffix)") { ticket = TicketRequest(account: account, instrumentId: instrumentId, side: .sell) }
                }
            }
        } message: {
            Text("Simulated orders fill at synthetic closing prices.")
        }
        .sheet(item: $ticket) { request in OrderTicketView(request: request) { message in notice = message } }
        .motion(Motion.modal, value: notice)
        .announce(notice)
    }

    private func positionCard(_ instrument: MarketData.Instrument, positions: [(InvestAccount, Portfolio.Holding)], openOrders: [Order], opened: Bool) -> some View {
        FinancialCard(title: "Your position") {
            if !opened {
                Text("Open a brokerage account on the Investing screen to buy \(instrument.symbol).").font(AppFont.detail).foregroundStyle(Palette.textSecondary)
            } else if positions.isEmpty {
                Text("You don’t own \(instrument.symbol).").font(AppFont.detail).foregroundStyle(Palette.textSecondary)
            }
            ForEach(positions.indices, id: \.self) { index in
                let account = positions[index].0
                let holding = positions[index].1
                VStack(alignment: .leading, spacing: Spacing.s) {
                    if positions.count > 1 || account == .retirement {
                        Text(account == .retirement ? "Retirement plan" : "Brokerage account").font(AppFont.label).foregroundStyle(Palette.textSecondary)
                    }
                    MetricGrid {
                        MetricTile(label: "Shares") { Text(Holdings.formatShares(holding.quantityUnits)) }
                        MetricTile(label: "Market value") { MoneyText(amount: holding.marketValue) }
                        MetricTile(label: "Average cost per share") {
                            MoneyText(amount: Cents(JS.round(Double(holding.costBasis.rawValue * Holdings.shareScale) / Double(holding.quantityUnits))))
                        }
                        MetricTile(label: "Unrealized gain or loss", detail: HoldingSortOrder.totalReturnBps(holding).map { "\(PerformanceText.percent(bps: $0)) total return" }) {
                            MoneyText(amount: holding.unrealizedGain, style: .signed)
                        }
                        if let day = holding.dayChange {
                            MetricTile(label: "Today’s change") { MoneyText(amount: day, style: .signed) }
                        }
                        if instrument.distribution != nil {
                            MetricTile(label: "Expected dividends", detail: "A year, at the current yield") {
                                MoneyText(amount: Distributions.estimatedAnnualIncome(instrument, marketValue: holding.marketValue))
                            }
                        }
                    }
                }
            }
            ForEach(openOrders) { o in
                Label("Open order \(o.id): \(Orders.describe(o))", systemImage: "clock").font(AppFont.caption).foregroundStyle(Palette.textSecondary)
            }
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
