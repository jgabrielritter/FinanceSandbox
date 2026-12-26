import Foundation
import Testing
@testable import FinanceDomain
@testable import FinancePersistence
@testable import FinanceStore

/// End-to-end workflows from the production acceptance plan, run through the real profile database:
/// every step is saved as the app saves it, the profile is closed ("the app quits") and reopened,
/// and the reopened ledger must reconcile and match what was saved.
@Suite("Production workflows survive a relaunch")
struct ProductionWorkflowTests {
    let start: AppDocument
    let now = "2026-12-14T10:00:00.000Z"

    init() throws {
        let url = try #require(Bundle.module.url(forResource: "InitialState", withExtension: "json", subdirectory: "Fixtures"))
        start = try AppDocument(json: Data(contentsOf: url))
    }

    private func withLibrary<T>(_ body: (ProfileLibrary) throws -> T) throws -> T {
        let root = FileManager.default.temporaryDirectory.appendingPathComponent("workflow-\(UUID().uuidString)")
        defer { try? FileManager.default.removeItem(at: root) }
        return try body(try ProfileLibrary(root: root))
    }

    private func post(_ doc: inout AppDocument, _ action: FinancialCommand.Action, key: String) throws -> RecordOutcome {
        let command = FinancialCommand(action, idempotencyKey: key, source: TransactionSource(.banking), description: "Workflow \(key)")
        let outcome = try TransactionProcessor.process(doc.ledger, command, PostingContext(recordedAt: now, today: doc.today)).get()
        doc.ledger = outcome.ledger
        return outcome
    }

    private func posted(_ doc: AppDocument, _ id: AccountId) -> Cents { Ledger.balance(doc.ledger, id)?.posted ?? .zero }

    /// Banking: receive income, transfer, try an overdraft and a retry, quit, relaunch, check every balance.
    @Test func bankingWorkflow() throws {
        try withLibrary { library in
            let slot = try library.createProfile(name: "Banking", document: start)
            var session = try library.open(slot.id)
            var doc = session.document
            let checking0 = posted(doc, "pf:checking"), savings0 = posted(doc, "pf:savings")

            _ = try post(&doc, .income(accountId: "pf:checking", amount: 2_150_37, payer: "Employer"), key: "pay-1")
            try session.save(doc)
            _ = try post(&doc, .transfer(fromAccountId: "pf:checking", toAccountId: "pf:savings", amount: 500_00), key: "move-1")
            try session.save(doc)

            // The same request again (a double tap) is recorded once.
            let retry = try post(&doc, .transfer(fromAccountId: "pf:checking", toAccountId: "pf:savings", amount: 500_00), key: "move-1")
            #expect(retry.duplicate)

            // An overdraft is refused and changes nothing.
            let before = doc.ledger
            let overdraft = TransactionProcessor.process(doc.ledger, FinancialCommand(.transfer(fromAccountId: "pf:savings", toAccountId: "pf:checking", amount: 100_000_000_00), idempotencyKey: "too-much", source: TransactionSource(.banking)), PostingContext(recordedAt: now, today: doc.today))
            if case .success = overdraft { Issue.record("an overdraft was accepted") }
            #expect(doc.ledger == before)
            try session.save(doc)

            library.close(slot.id)
            session = try library.open(slot.id)
            let reopened = session.document
            #expect(reopened == doc)
            #expect(posted(reopened, "pf:checking") == checking0 + 2_150_37 - 500_00)
            #expect(posted(reopened, "pf:savings") == savings0 + 500_00)
            #expect(Ledger.reconcile(reopened.ledger).ok)
            #expect(reopened.ledger.transactions.filter { $0.idempotencyKey == "move-1" }.count == 1)
        }
    }

    /// Investing: buy, let prices move, sell part, check realized and unrealized separately, relaunch.
    @Test func investmentWorkflow() throws {
        try withLibrary { library in
            let slot = try library.createProfile(name: "Investor", document: start)
            var session = try library.open(slot.id)
            var doc = session.document

            #expect(try doc.openBrokerage(now: now).get())
            _ = try post(&doc, .transfer(fromAccountId: "pf:checking", toAccountId: InvestAccount.brokerage.cashAccountId, amount: 2_000_00), key: "fund")
            try session.save(doc)
            let cashAfterFunding = posted(doc, InvestAccount.brokerage.cashAccountId)

            let buy = try doc.placeOrder(OrderRequest(instrumentId: "SBXT", side: .buy, type: .market, quantityUnits: 4 * Holdings.shareScale), key: "buy", now: now).get()
            #expect(buy.status == .filled)
            try session.save(doc)
            let buyPrice = try #require(buy.fillPriceCents)
            let bought = try #require(doc.ledger.transactions.first { $0.id == buy.transactionId })
            let basis = try #require(Holdings.positions(doc.ledger).first { $0.instrumentId == "SBXT" && $0.securitiesAccountId == InvestAccount.brokerage.holdingsAccountId }?.costBasis)
            // Cash falls by exactly what the purchase debited, and the basis is what was paid for the shares.
            let paid = bought.entries.filter { $0.accountId == InvestAccount.brokerage.cashAccountId && $0.direction == .credit }.reduce(Cents.zero) { $0 + $1.amount }
            #expect(posted(doc, InvestAccount.brokerage.cashAccountId) == cashAfterFunding - paid)
            #expect(basis >= Holdings.extendedValue(quantityUnits: 4 * Holdings.shareScale, priceCents: buyPrice))

            // Move the simulation forward to a later trading day so the price changes.
            var target = doc.today.adding(days: 14)
            while !MarketData.isTradingDay(target) { target = target.adding(days: 1) }
            let advanced = try SimulationClock.advance(ledger: doc.ledger, investing: doc.investing, recurring: doc.recurring, from: doc.today, to: target, now: now).get()
            doc.ledger = advanced.ledger
            doc.investing = advanced.investing
            doc.today = target
            try session.save(doc)

            let sell = try doc.placeOrder(OrderRequest(instrumentId: "SBXT", side: .sell, type: .market, quantityUnits: Holdings.shareScale), key: "sell", now: now).get()
            #expect(sell.status == .filled)
            try session.save(doc)
            let sold = try #require(doc.ledger.transactions.first { $0.id == sell.transactionId })
            let removed = try #require(sold.details?.costBasisRemoved)
            #expect(removed == Holdings.costBasisForSale(Holdings.Position(securitiesAccountId: InvestAccount.brokerage.holdingsAccountId, instrumentId: "SBXT", quantityUnits: 4 * Holdings.shareScale, costBasis: basis), quantityUnits: Holdings.shareScale))
            let proceeds = sold.entries.filter { $0.accountId == InvestAccount.brokerage.cashAccountId && $0.direction == .debit }.reduce(Cents.zero) { $0 + $1.amount }
            #expect(sold.details?.realizedGain == proceeds - removed)

            library.close(slot.id)
            session = try library.open(slot.id)
            let reopened = session.document
            #expect(reopened == doc)
            #expect(Ledger.reconcile(reopened.ledger).ok)

            let view = Portfolio.view(reopened.ledger, reopened.investing.orders, today: reopened.today)
            let holding = try #require(view.holdings.first { $0.instrument.id == "SBXT" })
            #expect(holding.quantityUnits == 3 * Holdings.shareScale)
            #expect(holding.costBasis == basis - removed)
            // Realized comes only from the sale; unrealized only from the shares still held.
            #expect(view.realizedGain == proceeds - removed)
            #expect(holding.unrealizedGain == holding.marketValue - holding.costBasis)
            #expect(reopened.investing.orders.map(\.id).contains(buy.id) && reopened.investing.orders.map(\.id).contains(sell.id))
        }
    }

    /// A long history: hundreds of transactions, each saved, still reconcile and reopen intact.
    @Test func largeHistoryReconcilesAfterRelaunch() throws {
        try withLibrary { library in
            let slot = try library.createProfile(name: "Busy", document: start)
            var session = try library.open(slot.id)
            var doc = session.document
            let startCount = doc.ledger.transactions.count
            for i in 0..<300 {
                _ = try post(&doc, .income(accountId: "pf:checking", amount: Cents(10_00 + i), payer: "Employer"), key: "inc-\(i)")
                _ = try post(&doc, .expense(fromAccountId: "pf:checking", amount: Cents(7_33 + i), categoryAccountId: "sys:expense:groceries", payee: "Grocer"), key: "exp-\(i)")
                if i % 10 == 0 { try session.save(doc) }
            }
            try session.save(doc)
            library.close(slot.id)
            session = try library.open(slot.id)
            let reopened = session.document
            #expect(reopened.ledger.transactions.count == startCount + 600)
            let report = Ledger.reconcile(reopened.ledger)
            #expect(report.ok)
            #expect(report.totalDebits == report.totalCredits)
            #expect(reopened == doc)
        }
    }
}
