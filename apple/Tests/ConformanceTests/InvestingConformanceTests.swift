import Foundation
import Testing
@testable import FinanceDomain
import FinancePersistence

@Suite("Synthetic market data matches the TypeScript engine")
struct MarketConformance {
    let v: JSONValue
    init() throws { v = try Vectors.load("markets") }

    static func observation(_ p: MarketData.PriceObservation?) -> JSONValue {
        guard let p else { return .null }
        return .object(["asOf": .string(p.asOf.description), "priceCents": .int(p.priceCents.rawValue)])
    }

    @Test func everyCloseIsIdentical() {
        let through = SimDate(Vectors.string(v["through"])!)!
        for s in Vectors.list(v["series"]) {
            let id = Vectors.string(s["instrumentId"])!
            let history = MarketData.priceHistory(id, from: MarketData.historyStart, to: through)
            #expect(history.map { JSONValue.string($0.asOf.description) } == Vectors.list(s["dates"]), "\(id) dates")
            #expect(history.map { JSONValue.int($0.priceCents.rawValue) } == Vectors.list(s["prices"]), "\(id) prices")
        }
    }

    @Test func quotesAndChanges() {
        func change(_ c: Portfolio.Change?) -> JSONValue { c.map { .object(["change": .int($0.change.rawValue), "changeBps": .int($0.changeBps)]) } ?? .null }
        for q in Vectors.list(v["quotes"]) {
            let date = SimDate(Vectors.string(q["date"])!)!
            let quote = Portfolio.quote(MarketData.instrument(Vectors.string(q["instrumentId"])!)!, today: date)
            #expect(Self.observation(quote.price) == q["price"], "\(q)")
            #expect(change(quote.dayChange) == q["dayChange"], "\(q)")
            #expect(change(quote.monthChange) == q["monthChange"], "\(q)")
        }
        func full(_ c: MarketData.PriceChange?) -> JSONValue {
            guard let c else { return .null }
            func obs(_ p: MarketData.PriceObservation) -> JSONValue {
                .object(["instrumentId": .string(p.instrumentId), "asOf": .string(p.asOf.description), "priceCents": .int(p.priceCents.rawValue),
                         "provenance": .object(["mode": .string("synthetic"), "source": .string("Finance Sandbox scenario library"), "note": .string(MarketData.provenanceNote)])])
            }
            return .object(["from": obs(c.from), "to": obs(c.to), "change": .int(c.change.rawValue), "changeBps": .int(c.changeBps)])
        }
        for c in Vectors.list(v["changes"]) {
            let id = Vectors.string(c["instrumentId"])!
            #expect(full(MarketData.priceChange(id, from: "2025-11-01", to: "2027-03-15")) == c["change"], "\(id)")
            #expect(full(MarketData.priceChange(id, from: "2026-12-06", to: "2027-03-15")) == c["change2"], "\(id)")
        }
    }

    @Test func payoutCalendarAndShareText() {
        for p in Vectors.list(v["payoutDates"]) {
            #expect(Distributions.payoutDate(MonthKey(Vectors.string(p["month"])!)!).description == Vectors.string(p["date"]), "\(p)")
        }
        for n in Vectors.list(v["nextPayout"]) {
            let next = Distributions.nextPayoutDate(MarketData.instrument(Vectors.string(n["instrumentId"])!)!, after: SimDate(Vectors.string(n["date"])!)!)
            #expect(next.map { JSONValue.string($0.description) } ?? .null == n["next"], "\(n)")
        }
        for s in Vectors.list(v["shares"]) {
            #expect(Holdings.formatShares(Vectors.int(s["units"])) == Vectors.string(s["text"]), "\(s)")
        }
    }
}

@Suite("Brokerage orders, payouts, rebalancing and the clock match the TypeScript engine")
struct InvestingConformance {
    let v: JSONValue
    let result: (outcomes: [JSONValue], state: Investing.State)

    init() throws {
        v = try Vectors.load("investing")
        result = try Self.run(v)
    }

    static func failure(_ e: DomainError) -> [String: JSONValue] {
        var object: [String: JSONValue] = ["ok": .bool(false), "code": .string(e.code.rawValue), "message": .string(e.message)]
        if let field = e.field { object["field"] = .string(field) }
        return object
    }

    static func planJSON(_ plan: Rebalancing.Plan) throws -> JSONValue {
        .object([
            "total": .int(plan.total.rawValue),
            "lines": .array(plan.lines.map { .object(["instrumentId": .string($0.instrumentId), "value": .int($0.value.rawValue), "currentBps": .int($0.currentBps), "targetBps": .int($0.targetBps), "gap": .int($0.gap.rawValue)]) }),
            "maxDriftBps": .int(plan.maxDriftBps),
            "orders": .array(plan.orders.map { r in
                var o: [String: JSONValue] = ["instrumentId": .string(r.instrumentId), "side": .string(r.side.rawValue), "type": .string(r.type.rawValue), "quantityUnits": .int(r.quantityUnits)]
                if let account = r.account { o["account"] = .string(account.rawValue) }
                return .object(o)
            }),
        ])
    }

    static func run(_ v: JSONValue) throws -> ([JSONValue], Investing.State) {
        let now = Vectors.string(v["now"])!
        let documents = try Vectors.load("documents")
        let doc = try AppDocument(raw: documents["initialState"]!.objectValue!)
        var state = Investing.State(ledger: doc.ledger, investing: doc.investing, today: doc.today)
        let recurring = doc.recurring
        var outcomes: [JSONValue] = []

        for step in Vectors.list(v["steps"]) {
            switch Vectors.string(step["op"])! {
            case "open":
                switch Investing.openBrokerage(state) {
                case .success(let r): state = r.state; outcomes.append(.object(["ok": .bool(true), "opened": .bool(r.opened)]))
                case .failure(let e): outcomes.append(.object(failure(e)))
                }
            case "transfer":
                let command = FinancialCommand(.transfer(fromAccountId: "pf:checking", toAccountId: Vectors.string(step["to"])!, amount: Cents(Vectors.int(step["amount"]))),
                                               idempotencyKey: Vectors.string(step["key"])!, source: TransactionSource(.banking))
                switch TransactionProcessor.process(state.ledger, command, PostingContext(recordedAt: now, today: state.today)) {
                case .success(let r): state.ledger = r.ledger; outcomes.append(.object(["ok": .bool(true), "transactionId": .string(r.transaction.id)]))
                case .failure(let e): outcomes.append(.object(failure(e)))
                }
            case "order":
                let r = step["request"]!
                let request = OrderRequest(account: Vectors.string(r["account"]).flatMap(InvestAccount.init(rawValue:)), instrumentId: Vectors.string(r["instrumentId"])!,
                                           side: Order.Side(rawValue: Vectors.string(r["side"])!)!, type: Order.Kind(rawValue: Vectors.string(r["type"])!)!,
                                           quantityUnits: Vectors.int(r["quantityUnits"]), limitPriceCents: r["limitPriceCents"].flatMap { $0.intValue }.map { Cents($0) })
                switch Investing.placeOrder(state, request, requestKey: Vectors.string(step["key"])!, now: now) {
                case .success(let p):
                    state = p.state
                    outcomes.append(.object(["ok": .bool(true), "order": try Vectors.json(p.order), "duplicate": .bool(p.duplicate), "summary": .string(Investing.summarize(p.order))]))
                case .failure(let e): outcomes.append(.object(failure(e)))
                }
            case "cancel":
                switch Investing.cancelOrder(state, orderId: Vectors.string(step["orderId"])!) {
                case .success(let c): state = c.state; outcomes.append(.object(["ok": .bool(true), "order": try Vectors.json(c.order)]))
                case .failure(let e): outcomes.append(.object(failure(e)))
                }
            case "targets":
                let account = InvestAccount(rawValue: Vectors.string(step["account"])!)!
                let lines = Vectors.list(step["lines"]).map { TargetLine(instrumentId: Vectors.string($0["instrumentId"])!, weightBps: Vectors.int($0["weightBps"])) }
                switch Investing.setTargets(state, account: account, lines: lines) {
                case .success(let s): state = s; outcomes.append(.object(["ok": .bool(true), "targets": try Vectors.json(s.investing.targets ?? [:])]))
                case .failure(let e): outcomes.append(.object(failure(e)))
                }
            case "rebalance":
                let account = InvestAccount(rawValue: Vectors.string(step["account"])!)!
                let plan = try state.investing.target(for: account).map { try planJSON(Rebalancing.plan(state.ledger, state.investing.orders, account: account, target: $0, today: state.today)) }
                switch Investing.rebalance(state, account: account, requestKey: Vectors.string(step["key"])!, now: now) {
                case .success(let r):
                    state = r.state
                    var o: [String: JSONValue] = ["ok": .bool(true), "orders": try Vectors.json(r.orders), "duplicate": .bool(r.duplicate)]
                    if let plan { o["plan"] = plan }
                    outcomes.append(.object(o))
                case .failure(let e):
                    var o = failure(e)
                    if let plan { o["plan"] = plan }
                    outcomes.append(.object(o))
                }
            case "watch":
                switch Investing.setWatching(state.investing, instrumentId: Vectors.string(step["instrumentId"])!, watching: step["watching"] == .bool(true)) {
                case .success(let i): state.investing = i; outcomes.append(.object(["ok": .bool(true), "watchlist": .array(i.watchlist.map(JSONValue.string))]))
                case .failure(let e): outcomes.append(.object(failure(e)))
                }
            default:
                let target = SimDate(Vectors.string(step["to"])!)!
                switch SimulationClock.advance(ledger: state.ledger, investing: state.investing, recurring: recurring, from: state.today, to: target, now: now) {
                case .failure(let e): outcomes.append(.object(failure(e)))
                case .success(let r):
                    state.ledger = r.ledger
                    state.investing = r.investing
                    state.today = target
                    let s = r.summary
                    outcomes.append(.object([
                        "ok": .bool(true),
                        "posted": .array(s.posted.map { .string($0.id) }),
                        "settled": .array(s.settled.map { .string($0.id) }),
                        "payouts": .array(s.payouts.map { .object(["account": .string($0.account.rawValue), "instrumentId": .string($0.instrumentId), "amount": .int($0.amount.rawValue), "transactionId": .string($0.transaction.id)]) }),
                        "orders": .array(try s.orders.map { .object(["order": try Vectors.json($0.order), "transactionId": $0.transaction.map { .string($0.id) } ?? .null]) }),
                        "audit": .string(s.auditSummary),
                    ]))
                }
            }
        }
        return (outcomes, state)
    }

    @Test func everyStepHasTheSameOutcome() {
        let expected = Vectors.list(v["outcomes"])
        #expect(result.outcomes.count == expected.count)
        for (i, (mine, theirs)) in zip(result.outcomes, expected).enumerated() {
            #expect(mine == theirs, "step \(i): \(Vectors.list(v["steps"])[i])")
        }
    }

    @Test func finalLedgerAndOrdersAreIdentical() throws {
        #expect(result.state.today.description == Vectors.string(v["finalToday"]))
        #expect(try Vectors.json(result.state.ledger) == v["finalLedger"])
        #expect(try Vectors.json(result.state.investing) == v["finalInvesting"])
        #expect(Ledger.reconcile(result.state.ledger).ok)
    }

    @Test func portfolioViewsMatch() throws {
        for (i, expected) in Vectors.list(v["portfolios"]).enumerated() {
            let account = InvestAccount.allCases[i]
            let view = Portfolio.view(result.state.ledger, result.state.investing.orders, today: result.state.today, account: account)
            #expect(view.opened == (expected["opened"] == .bool(true)))
            #expect(view.holdingsValue.rawValue == Vectors.int(expected["holdingsValue"]))
            #expect(view.costBasis.rawValue == Vectors.int(expected["costBasis"]))
            #expect(view.unrealizedGain.rawValue == Vectors.int(expected["unrealizedGain"]))
            #expect(view.realizedGain.rawValue == Vectors.int(expected["realizedGain"]))
            #expect(view.dividendsReceived.rawValue == Vectors.int(expected["dividendsReceived"]))
            #expect(view.estimatedAnnualIncome.rawValue == Vectors.int(expected["estimatedAnnualIncome"]))
            #expect(view.totalValue.rawValue == Vectors.int(expected["totalValue"]))
            #expect(view.weightedExpenseRatioBps == Vectors.int(expected["weightedExpenseRatioBps"]))
            #expect(view.buyingPower.cash.rawValue == Vectors.int(expected["buyingPower"]?["cash"]))
            #expect(view.buyingPower.reserved.rawValue == Vectors.int(expected["buyingPower"]?["reserved"]))
            #expect(view.buyingPower.available.rawValue == Vectors.int(expected["buyingPower"]?["available"]))
            let holdings: [JSONValue] = view.holdings.map { h in
                .object(["instrumentId": .string(h.instrument.id), "quantityUnits": .int(h.quantityUnits), "costBasis": .int(h.costBasis.rawValue), "price": MarketConformance.observation(h.price),
                         "marketValue": .int(h.marketValue.rawValue), "unrealizedGain": .int(h.unrealizedGain.rawValue), "weightBps": .int(h.weightBps), "dayChange": h.dayChange.map { .int($0.rawValue) } ?? .null])
            }
            #expect(JSONValue.array(holdings) == expected["holdings"])
            let allocation: [JSONValue] = view.allocation.map { s in
                let key: String
                switch s.key { case .cash: key = "cash"; case .assetClass(let c): key = c.rawValue }
                return .object(["key": .string(key), "label": .string(s.label), "value": .int(s.value.rawValue), "weightBps": .int(s.weightBps)])
            }
            #expect(JSONValue.array(allocation) == expected["allocation"])
            #expect(JSONValue.array(view.insights.map { .object(["id": .string($0.id), "tone": .string($0.tone.rawValue), "title": .string($0.title), "body": .string($0.body)]) }) == expected["insights"])
            #expect(view.openOrders.map { JSONValue.string($0.id) } == Vectors.list(expected["openOrders"]))
            #expect(view.closedOrders.map { JSONValue.string($0.id) } == Vectors.list(expected["closedOrders"]))
        }
    }

    @Test func netWorthUsesTheSameClosingPrices() {
        let snapshot = FinancialSummary.snapshot(result.state.ledger, .profile, asOf: result.state.today)
        let s = v["snapshot"]!
        #expect(snapshot.netWorth.rawValue == Vectors.int(s["netWorth"]))
        #expect(snapshot.investments.rawValue == Vectors.int(s["investments"]))
        #expect(snapshot.cash.rawValue == Vectors.int(s["cash"]))
        #expect(snapshot.valuationAsOf?.description == Vectors.string(s["valuationAsOf"]))
    }

    @Test func valueHistoryAndPlansMatch() throws {
        for (i, expected) in Vectors.list(v["valueHistory"]).enumerated() {
            let points = Portfolio.valueHistory(result.state.ledger, today: result.state.today, account: InvestAccount.allCases[i])
            let mine: [JSONValue] = points.map { .object(["date": .string($0.date.description), "value": .int($0.value.rawValue), "contributed": .int($0.contributed.rawValue), "returnBps": .int($0.returnBps)]) }
            #expect(JSONValue.array(mine) == expected)
        }
        for (i, expected) in Vectors.list(v["plans"]).enumerated() {
            let account = InvestAccount.allCases[i]
            let plan = Rebalancing.plan(result.state.ledger, result.state.investing.orders, account: account, target: result.state.investing.target(for: account) ?? [], today: result.state.today)
            #expect(try Self.planJSON(plan) == expected)
        }
    }
}
