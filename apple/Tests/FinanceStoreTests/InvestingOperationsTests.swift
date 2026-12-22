import Foundation
import Testing
@testable import FinanceDomain
@testable import FinancePersistence
@testable import FinanceStore

/// The investing operations on the real starting document: audit lines, milestone, retries and
/// all-or-nothing rebalancing, as `src/services/simulationApi.ts` records them.
@Suite("Investing operations")
struct InvestingOperationsTests {
    let start: AppDocument
    let now = "2026-12-14T10:00:00.000Z"
    init() throws {
        let url = try #require(Bundle.module.url(forResource: "InitialState", withExtension: "json", subdirectory: "Fixtures"))
        start = try AppDocument(json: Data(contentsOf: url))
    }

    /// Opens the brokerage and moves $1,000 in from checking.
    func funded() throws -> AppDocument {
        var doc = start
        #expect(MarketData.isTradingDay(doc.today))
        let opened = try doc.openBrokerage(now: now).get()
        #expect(opened)
        let command = FinancialCommand(.transfer(fromAccountId: "pf:checking", toAccountId: InvestAccount.brokerage.cashAccountId, amount: 1_000_00), idempotencyKey: "fund", source: TransactionSource(.banking), description: "Transfer to brokerage")
        doc.ledger = try TransactionProcessor.process(doc.ledger, command, PostingContext(recordedAt: now, today: doc.today)).get().ledger
        return doc
    }

    @Test func openingIsAuditedOnce() throws {
        var doc = start
        let first = try doc.openBrokerage(now: now).get()
        let audits = doc.audit.count
        let second = try doc.openBrokerage(now: now).get()
        #expect(first && !second)
        #expect(doc.audit.count == audits)
        #expect(doc.audit.last?.type == "brokerage.opened")
        #expect(Orders.hasAccount(doc.ledger, .brokerage))
    }

    @Test func marketOrderFillsRecordsTheMilestoneAndIgnoresARetry() throws {
        var doc = try funded()
        let request = OrderRequest(instrumentId: "SBXT", side: .buy, type: .market, quantityUnits: 2 * Holdings.shareScale)
        let order = try doc.placeOrder(request, key: "k1", now: now).get()
        #expect(order.status == .filled)
        #expect(doc.audit.last?.type == "order.filled")
        #expect(doc.audit.last?.summary == Investing.summarize(order))
        #expect(doc.learningState.milestones[AppDocument.Milestone.firstInvestmentOrder] == now)
        let saved = doc
        let again = try doc.placeOrder(request, key: "k1", now: "later").get()
        #expect(again == order)
        #expect(doc == saved)
        #expect(Holdings.positions(doc.ledger).contains { $0.instrumentId == "SBXT" && $0.securitiesAccountId == InvestAccount.brokerage.holdingsAccountId })
        #expect(Ledger.reconcile(doc.ledger).ok)
        // A second order keeps the first milestone time.
        _ = try doc.placeOrder(OrderRequest(instrumentId: "SBXB", side: .buy, type: .market, quantityUnits: Holdings.shareScale), key: "k2", now: "2026-12-15T10:00:00.000Z").get()
        #expect(doc.learningState.milestones[AppDocument.Milestone.firstInvestmentOrder] == now)
    }

    @Test func openLimitOrderCanBeCancelled() throws {
        var doc = try funded()
        let price = try #require(MarketData.latestPrice("SBXT", doc.today)).priceCents
        let order = try doc.placeOrder(OrderRequest(instrumentId: "SBXT", side: .buy, type: .limit, quantityUnits: Holdings.shareScale, limitPriceCents: Cents(price.rawValue / 2)), key: "lim", now: now).get()
        #expect(order.status == .open)
        #expect(doc.audit.last?.type == "order.open")
        #expect(Orders.buyingPower(doc.ledger, doc.investing.orders, today: doc.today).reserved > .zero)
        let cancelled = try doc.cancelOrder(order.id, now: now).get()
        #expect(cancelled.status == .cancelled)
        #expect(doc.audit.last?.type == "order.cancelled")
        #expect(Orders.buyingPower(doc.ledger, doc.investing.orders, today: doc.today).reserved == .zero)
        #expect(throws: DomainError.self) { var d = doc; _ = try d.cancelOrder(order.id, now: now).get() }
    }

    @Test func refusedOrdersChangeNothing() throws {
        var doc = try funded()
        let before = doc
        let tooBig = doc.placeOrder(OrderRequest(instrumentId: "SBXT", side: .buy, type: .market, quantityUnits: 100_000 * Holdings.shareScale), key: "big", now: now)
        let noShares = doc.placeOrder(OrderRequest(instrumentId: "SBXB", side: .sell, type: .market, quantityUnits: Holdings.shareScale), key: "sell", now: now)
        for result in [tooBig, noShares] { if case .success(let o) = result { Issue.record("accepted \(o)") } }
        #expect(doc == before)
    }

    @Test func targetsRebalanceAllOrNoneAndAuditEachOrder() throws {
        var doc = try funded()
        #expect(throws: DomainError.self) { var d = doc; _ = try d.rebalance(.brokerage, key: "r0", now: now).get() }
        try doc.setTargets(.brokerage, lines: [TargetLine(instrumentId: "SBXT", weightBps: 6_000), TargetLine(instrumentId: "SBXB", weightBps: 4_000)]).get()
        #expect(doc.investing.target(for: .brokerage)?.count == 2)
        let audits = doc.audit.count
        let orders = try doc.rebalance(.brokerage, key: "r1", now: now).get()
        #expect(!orders.isEmpty && orders.allSatisfy { $0.status == .filled })
        #expect(doc.audit.count == audits + orders.count + 1)
        #expect(doc.audit.last?.summary == "Brokerage account rebalanced to its target with \(orders.count) orders")
        let saved = doc
        let retry = try doc.rebalance(.brokerage, key: "r1", now: now).get()
        #expect(retry == orders && doc == saved)
        #expect(Ledger.reconcile(doc.ledger).ok)
        // Clearing the target.
        try doc.setTargets(.brokerage, lines: []).get()
        #expect(doc.investing.target(for: .brokerage) == nil)
        #expect(throws: DomainError.self) { var d = doc; try d.setTargets(.brokerage, lines: [TargetLine(instrumentId: "SBXT", weightBps: 5_000)]).get() }
    }

    @Test func watchlistAndSaveRoundTrip() throws {
        var doc = try funded()
        try doc.setWatching("SBXT", watching: false).get()
        #expect(!doc.investing.watchlist.contains("SBXT"))
        try doc.setWatching("SBXT", watching: true).get()
        #expect(doc.investing.watchlist.last == "SBXT")
        #expect(throws: DomainError.self) { var d = doc; try d.setWatching("NOPE", watching: true).get() }
        _ = try doc.placeOrder(OrderRequest(instrumentId: "SBXT", side: .buy, type: .market, quantityUnits: Holdings.shareScale), key: "k", now: now).get()

        let root = FileManager.default.temporaryDirectory.appendingPathComponent("investing-\(UUID().uuidString)")
        defer { try? FileManager.default.removeItem(at: root) }
        let library = try ProfileLibrary(root: root)
        let slot = try library.createProfile(name: "Investor", document: doc)
        library.close(slot.id)
        let reopened = try library.open(slot.id).document
        #expect(reopened.investing == doc.investing)
        #expect(reopened.ledger.accounts[InvestAccount.brokerage.holdingsAccountId] != nil)
        #expect(Holdings.positions(reopened.ledger) == Holdings.positions(doc.ledger))
    }
}
