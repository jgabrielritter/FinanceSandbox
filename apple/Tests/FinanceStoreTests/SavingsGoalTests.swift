import Foundation
import Testing
@testable import FinanceDomain
@testable import FinancePersistence
@testable import FinanceStore

@Suite("Savings goals")
struct SavingsGoalTests {
    let start: AppDocument
    let now = "2026-12-14T10:00:00.000Z"
    init() throws {
        let url = try #require(Bundle.module.url(forResource: "InitialState", withExtension: "json", subdirectory: "Fixtures"))
        start = try AppDocument(json: Data(contentsOf: url))
    }

    @Test func createEditDeleteAndAudit() throws {
        var doc = start
        let goal = try doc.createGoal(name: "  New laptop ", accountId: "pf:checking", target: 1_500_00, now: now).get()
        #expect(goal.name == "New laptop" && goal.id == "goal-custom-1" && goal.createdOn == doc.today)
        #expect(doc.audit.last?.type == "goal.created")
        let second = try doc.createGoal(name: "Trip", accountId: "pf:savings", target: 800_00, targetDate: doc.today.adding(days: 90), now: now).get()
        #expect(second.id == "goal-custom-2")

        let edited = try doc.updateGoal(goal.id, name: "Laptop", accountId: "pf:savings", target: 1_200_00, targetDate: nil, now: now).get()
        #expect(edited.accountId == "pf:savings" && edited.target == 1_200_00)
        #expect(doc.audit.last?.type == "goal.updated")
        let audits = doc.audit.count
        _ = try doc.updateGoal(goal.id, name: "Laptop", accountId: "pf:savings", target: 1_200_00, targetDate: nil, now: now).get()
        #expect(doc.audit.count == audits, "an unchanged edit is not audited")

        try doc.deleteGoal(goal.id, now: now).get()
        #expect(!doc.goals.contains { $0.id == goal.id })
        #expect(doc.audit.last?.type == "goal.deleted")
        // The freed id is reused, never duplicated.
        #expect(try doc.createGoal(name: "Again", accountId: "pf:wallet", target: 50_00, now: now).get().id == "goal-custom-1")
    }

    @Test func invalidGoalsChangeNothing() {
        var doc = start
        let before = doc
        let cases: [DomainResult<SavingsGoal>] = [
            doc.createGoal(name: "   ", accountId: "pf:savings", target: 100_00, now: now),
            doc.createGoal(name: String(repeating: "x", count: 41), accountId: "pf:savings", target: 100_00, now: now),
            doc.createGoal(name: "Zero", accountId: "pf:savings", target: .zero, now: now),
            doc.createGoal(name: "Negative", accountId: "pf:savings", target: -5, now: now),
            doc.createGoal(name: "Huge", accountId: "pf:savings", target: AppDocument.goalTargetMax + 1, now: now),
            doc.createGoal(name: "Card", accountId: "pf:card", target: 100_00, now: now),
            doc.createGoal(name: "Loan", accountId: "pf:student-loan", target: 100_00, now: now),
            doc.createGoal(name: "Missing", accountId: "pf:nope", target: 100_00, now: now),
            doc.createGoal(name: "Past", accountId: "pf:savings", target: 100_00, targetDate: start.today.adding(days: -1), now: now),
        ]
        for result in cases { if case .success(let g) = result { Issue.record("accepted \(g)") } }
        #expect(doc == before)
        #expect(throws: DomainError.self) { try doc.deleteGoal(AppDocument.emergencyGoalId, now: now).get() }
        #expect(throws: DomainError.self) { try doc.deleteGoal("goal-custom-99", now: now).get() }
        #expect(doc == before)
    }

    @Test func atMostTenGoals() throws {
        var doc = start
        while doc.goals.count < AppDocument.maxGoals { _ = try doc.createGoal(name: "G\(doc.goals.count)", accountId: "pf:savings", target: 10_00, now: now).get() }
        #expect(throws: DomainError.self) { try doc.createGoal(name: "One more", accountId: "pf:savings", target: 10_00, now: now).get() }
    }

    /// Progress comes from the ledger: moving money into the account moves the goal; nothing else does.
    @Test func progressFollowsTheLedgerAndSurvivesRelaunch() throws {
        let root = FileManager.default.temporaryDirectory.appendingPathComponent("goals-\(UUID().uuidString)")
        defer { try? FileManager.default.removeItem(at: root) }
        let library = try ProfileLibrary(root: root)
        let slot = try library.createProfile(name: "Saver", document: start)
        let session = try library.open(slot.id)
        var doc = session.document
        let goal = try doc.createGoal(name: "Car", accountId: "pf:savings", target: 100_000_00, now: now).get()
        let before = FinancialSummary.goalProgress(doc.ledger, goal)
        #expect(before.saved == Ledger.balance(doc.ledger, "pf:savings")!.posted)
        let command = FinancialCommand(.transfer(fromAccountId: "pf:checking", toAccountId: "pf:savings", amount: 250_00), idempotencyKey: "save", source: TransactionSource(.banking))
        doc.ledger = try TransactionProcessor.process(doc.ledger, command, PostingContext(recordedAt: now, today: doc.today)).get().ledger
        #expect(FinancialSummary.goalProgress(doc.ledger, goal).saved == before.saved + 250_00)
        try session.save(doc)
        library.close(slot.id)
        let reopened = try library.open(slot.id).document
        #expect(reopened.goals == doc.goals)
        #expect(FinancialSummary.goalProgress(reopened.ledger, goal) == FinancialSummary.goalProgress(doc.ledger, goal))
    }
}
