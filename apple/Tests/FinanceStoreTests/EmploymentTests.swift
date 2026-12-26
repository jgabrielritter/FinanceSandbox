import Foundation
import Testing
@testable import FinanceDomain
@testable import FinancePersistence
@testable import FinanceStore

@Suite("Employment changes apply from the next payday")
struct EmploymentTests {
    let start: AppDocument
    let now = "2026-12-14T10:00:00.000Z"
    init() throws {
        let url = try #require(Bundle.module.url(forResource: "InitialState", withExtension: "json", subdirectory: "Fixtures"))
        start = try AppDocument(json: Data(contentsOf: url))
    }

    func advance(_ doc: inout AppDocument, days: Int) throws -> [LedgerTransaction] {
        let target = doc.today.adding(days: days)
        let r = try SimulationClock.advance(ledger: doc.ledger, investing: doc.investing, recurring: doc.recurring, from: doc.today, to: target, now: now).get()
        doc.ledger = r.ledger; doc.investing = r.investing; doc.today = target
        return r.summary.posted.filter { $0.type == .income }
    }

    @Test func readsTheStartingJob() throws {
        let job = try #require(start.employment)
        #expect(job.employer.contains("Brightpath"))
        #expect(job.takeHomePerPaycheck == 2_011_87 && job.schedule == .everyTwoWeeks)
        // Anchor 14 Nov, every 14 days: after 1 Dec the next payday is 12 Dec.
        #expect(job.nextPayday == "2026-12-12")
        #expect(job.takeHomePerYear == Cents(2_011_87 * 26))
    }

    @Test func aRaiseAppliesFromTheNextPaydayAndHistoryIsUntouched() throws {
        var doc = start
        let first = try advance(&doc, days: 12) // pays 12 Dec at the old rate
        #expect(first.map(\.effectiveDate) == ["2026-12-12"])
        #expect(first.first?.entries.first?.amount == 2_011_87)
        let historyBefore = doc.ledger.transactions

        let job = try doc.updateEmployment(employer: "Northwind Labs (fictional)", takeHomePerPaycheck: 2_400_00, schedule: .everyTwoWeeks, now: now).get()
        #expect(job.nextPayday == "2026-12-26")
        #expect(doc.audit.last?.type == "employment.updated")
        #expect(Array(doc.ledger.transactions.prefix(historyBefore.count)) == historyBefore)

        let later = try advance(&doc, days: 28)
        #expect(later.map(\.effectiveDate) == ["2026-12-26", "2027-01-09"])
        #expect(later.allSatisfy { $0.entries.allSatisfy { $0.amount == 2_400_00 } })
        // The earlier paycheck still shows the old amount and payer.
        #expect(doc.ledger.transactions.first { $0.id == first.first?.id }?.entries.first?.amount == 2_011_87)
        #expect(Ledger.reconcile(doc.ledger).ok)
    }

    @Test func aNewScheduleKeepsTheNextPaydayThenUsesTheNewInterval() throws {
        var doc = start
        _ = try doc.updateEmployment(employer: start.employment!.employer, takeHomePerPaycheck: 1_000_00, schedule: .weekly, now: now).get()
        #expect(doc.employment?.nextPayday == "2026-12-12")
        let paid = try advance(&doc, days: 25)
        #expect(paid.map(\.effectiveDate) == ["2026-12-12", "2026-12-19", "2026-12-26"])
    }

    @Test func invalidChangesAreRefusedAndChangeNothing() {
        var doc = start
        let before = doc
        for (name, amount) in [("", Cents(1_000_00)), (String(repeating: "x", count: 61), 1_000_00), ("Co", .zero), ("Co", -1), ("Co", AppDocument.paycheckMax + 1)] {
            if case .success = doc.updateEmployment(employer: name, takeHomePerPaycheck: amount, schedule: .everyTwoWeeks, now: now) { Issue.record("accepted \(name) \(amount)") }
        }
        #expect(doc == before)
        // Saving the same job again records nothing.
        let job = start.employment!
        _ = doc.updateEmployment(employer: job.employer, takeHomePerPaycheck: job.takeHomePerPaycheck, schedule: .everyTwoWeeks, now: now)
        #expect(doc == before)
    }

    @Test func survivesRelaunch() throws {
        let root = FileManager.default.temporaryDirectory.appendingPathComponent("job-\(UUID().uuidString)")
        defer { try? FileManager.default.removeItem(at: root) }
        let library = try ProfileLibrary(root: root)
        let slot = try library.createProfile(name: "Worker", document: start)
        let session = try library.open(slot.id)
        var doc = session.document
        _ = try doc.updateEmployment(employer: "Contoso (fictional)", takeHomePerPaycheck: 1_800_00, schedule: .everyFourWeeks, now: now).get()
        try session.save(doc)
        library.close(slot.id)
        let reopened = try library.open(slot.id).document
        #expect(reopened.employment == doc.employment)
        #expect(reopened.recurring == doc.recurring)
    }
}
