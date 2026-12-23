import Foundation
import Testing
@testable import FinanceStore
import FinancePersistence
import FinanceDomain

enum Fixture {
    static func document() throws -> AppDocument {
        let url = try #require(Bundle.module.url(forResource: "InitialState", withExtension: "json", subdirectory: "Fixtures"))
        return try AppDocument(json: Data(contentsOf: url))
    }

    static func library() throws -> ProfileLibrary {
        let root = FileManager.default.temporaryDirectory.appendingPathComponent("fs-store-\(UUID().uuidString)", isDirectory: true)
        return try ProfileLibrary(root: root)
    }

    static let now = "2026-12-22T12:00:00.000Z"

    /// A purchase through the real engine.
    static func purchase(_ doc: AppDocument, amount: Int, key: String) throws -> AppDocument {
        let command = FinancialCommand(.expense(fromAccountId: "pf:checking", amount: Cents(amount), categoryAccountId: "sys:expense:groceries", payee: "Corner Market (fictional)"),
                                       idempotencyKey: key, source: TransactionSource(.banking))
        let outcome = try TransactionProcessor.process(doc.ledger, command, PostingContext(recordedAt: now, today: doc.today)).get()
        var next = doc
        next.ledger = outcome.ledger
        return next
    }
}

@Suite("Profile database")
struct ProfileDatabaseTests {
    @Test func newProfileReopensToTheIdenticalDocument() throws {
        let library = try Fixture.library()
        let original = try Fixture.document()
        let slot = try library.createProfile(name: "My Financial Journey", document: original)
        let session = try library.open(slot.id)
        var expected = original
        expected.profile.displayName = "My Financial Journey"
        if case .object(var p)? = expected.raw["profile"] { p["displayName"] = .string("My Financial Journey"); expected.raw["profile"] = .object(p) }
        #expect(JSONValue.object(try session.document.jsonObject()) == JSONValue.object(try expected.jsonObject()))
        #expect(Ledger.reconcile(session.document.ledger).ok)
    }

    @Test func savesSurviveReopeningTheLibrary() throws {
        let library = try Fixture.library()
        let slot = try library.createProfile(name: "Saver", document: try Fixture.document())
        let session = try library.open(slot.id)
        var doc = try Fixture.purchase(session.document, amount: 4_250, key: "groceries-1")
        doc = try SimulationClock.advance(ledger: doc.ledger, investing: doc.investing, recurring: doc.recurring, from: doc.today, to: doc.today.adding(days: 40), now: Fixture.now).map { r -> AppDocument in
            var d = doc
            d.ledger = r.ledger
            d.investing = r.investing
            d.today = doc.today.adding(days: 40)
            return d
        }.get()
        try session.save(doc)

        // A fresh library on the same folder, as after an app restart.
        let reopened = try ProfileLibrary(root: library.root)
        let again = try reopened.open(slot.id)
        #expect(JSONValue.object(try again.document.jsonObject()) == JSONValue.object(try doc.jsonObject()))
        #expect(again.document.today == doc.today)
        #expect(reopened.lastActiveProfileId == slot.id)
        #expect(reopened.profiles().first?.summary?.simulationDate == doc.today)
    }

    @Test func theDatabaseRefusesToRewritePostedHistory() throws {
        let library = try Fixture.library()
        let slot = try library.createProfile(name: "Tamper", document: try Fixture.document())
        let session = try library.open(slot.id)
        var doc = session.document
        let index = try #require(doc.ledger.transactions.firstIndex { $0.status == .posted })
        doc.ledger.transactions[index].description = "Edited after posting"
        #expect(throws: StoreError.self) { try session.save(doc) }
        // Nothing was written and the session keeps the committed state.
        #expect(session.document.ledger.transactions[index].description != "Edited after posting")
        let reloaded = try ProfileLibrary(root: library.root).open(slot.id)
        #expect(reloaded.document.ledger.transactions[index].description != "Edited after posting")
    }

    @Test func anUnbalancedTransactionIsRejectedAtomically() throws {
        let library = try Fixture.library()
        let slot = try library.createProfile(name: "Unbalanced", document: try Fixture.document())
        let session = try library.open(slot.id)
        let good = try Fixture.purchase(session.document, amount: 1_000, key: "ok")
        var bad = try Fixture.purchase(good, amount: 2_000, key: "bad")
        bad.ledger.transactions[bad.ledger.transactions.count - 1].entries[0].amount = Cents(1_999)
        #expect(throws: StoreError.self) { try session.save(bad) }
        try session.save(good)
        let reloaded = try ProfileLibrary(root: library.root).open(slot.id)
        #expect(reloaded.document.ledger.transactions.count == good.ledger.transactions.count)
    }

    @Test func pendingTransactionsMayStillSettle() throws {
        let library = try Fixture.library()
        let slot = try library.createProfile(name: "Bills", document: try Fixture.document())
        let session = try library.open(slot.id)
        var doc = session.document
        let bill = FinancialCommand(.billPayment(fromAccountId: "pf:checking", amount: 5_000, categoryAccountId: "sys:expense:utilities", payee: "City Power (fictional)", scheduledDate: doc.today.adding(days: 3)),
                                    idempotencyKey: "bill-1", source: TransactionSource(.banking))
        doc.ledger = try TransactionProcessor.process(doc.ledger, bill, PostingContext(recordedAt: Fixture.now, today: doc.today)).get().ledger
        try session.save(doc)
        let settled = try SimulationClock.advance(ledger: doc.ledger, investing: doc.investing, recurring: doc.recurring, from: doc.today, to: doc.today.adding(days: 5), now: Fixture.now).get()
        doc.ledger = settled.ledger
        doc.investing = settled.investing
        doc.today = doc.today.adding(days: 5)
        #expect(!settled.summary.settled.isEmpty)
        try session.save(doc)
        let reloaded = try ProfileLibrary(root: library.root).open(slot.id)
        #expect(reloaded.document.ledger.transactions.first { $0.idempotencyKey == "bill-1" }?.status == .posted)
    }
}

@Suite("Player profiles")
struct PlayerProfileTests {
    @Test func profilesAreIsolated() throws {
        let library = try Fixture.library()
        let a = try library.createProfile(name: "Investment Practice", document: try Fixture.document())
        let b = try library.createProfile(name: "Personal Finance Challenge", document: try Fixture.document())
        let sessionA = try library.open(a.id)
        try sessionA.save(try Fixture.purchase(sessionA.document, amount: 12_345, key: "only-a"))
        let sessionB = try library.open(b.id)
        #expect(!sessionB.document.ledger.transactions.contains { $0.idempotencyKey == "only-a" })
        #expect(sessionA.document.ledger.transactions.contains { $0.idempotencyKey == "only-a" })

        // Deleting one profile leaves the other intact.
        try library.deleteProfile(a.id)
        #expect(library.profiles().map(\.id) == [b.id])
        let reopened = try ProfileLibrary(root: library.root).open(b.id)
        #expect(Ledger.reconcile(reopened.document.ledger).ok)
    }

    @Test func aSaveFileCannotBeOpenedAsAnotherProfile() throws {
        let library = try Fixture.library()
        let a = try library.createProfile(name: "A", document: try Fixture.document())
        let b = try library.createProfile(name: "B", document: try Fixture.document())
        library.close(a.id)
        library.close(b.id)
        // Copy A's save into B's folder: opening B must refuse it.
        try FileManager.default.removeItem(at: library.saveURL(b.id))
        try FileManager.default.copyItem(at: library.saveURL(a.id), to: library.saveURL(b.id))
        #expect(throws: StoreError.wrongProfile(expected: b.id, found: a.id)) { _ = try library.open(b.id) }
    }

    @Test func profilesCanBeRenamedAndListedByLastPlayed() throws {
        let library = try Fixture.library()
        let first = try library.createProfile(name: "First", document: try Fixture.document(), now: Date(timeIntervalSince1970: 1_000))
        let second = try library.createProfile(name: "Second", document: try Fixture.document(), now: Date(timeIntervalSince1970: 2_000))
        #expect(library.profiles().map(\.id) == [second.id, first.id])
        _ = try library.open(first.id, now: Date(timeIntervalSince1970: 3_000))
        #expect(library.profiles().map(\.id) == [first.id, second.id])
        try library.rename(first.id, to: "  My Financial Journey ")
        #expect(library.profiles().first?.profile.displayName == "My Financial Journey")
        #expect(throws: StoreError.invalidName) { try library.rename(first.id, to: "   ") }
        #expect(throws: StoreError.invalidName) { try library.createProfile(name: String(repeating: "x", count: 61), document: try Fixture.document()) }
    }

    @Test func deleteEverythingRemovesAllProfiles() throws {
        let library = try Fixture.library()
        try library.createProfile(name: "One", document: try Fixture.document())
        try library.createProfile(name: "Two", document: try Fixture.document())
        try library.deleteEverything()
        #expect(library.profiles().isEmpty)
        #expect(library.lastActiveProfileId == nil)
    }
}

@Suite("Checkpoints")
struct CheckpointTests {
    @Test func restoreBringsBackTheCheckpointAndCanKeepTheCurrentState() throws {
        let library = try Fixture.library()
        let slot = try library.createProfile(name: "Journey", document: try Fixture.document())
        let session = try library.open(slot.id)
        let before = session.document
        let checkpoint = try library.createCheckpoint(slot.id, name: "Before groceries")
        try session.save(try Fixture.purchase(session.document, amount: 9_900, key: "after-checkpoint"))
        let afterPurchase = session.document

        let restored = try library.restoreCheckpoint(slot.id, checkpoint.id, keepCurrentAs: "Current save before restore")
        #expect(JSONValue.object(try restored.jsonObject()) == JSONValue.object(try before.jsonObject()))
        #expect(session.document == restored)
        #expect(library.profiles().first?.profile.displayName == "Journey")

        // The state that was replaced is kept as its own checkpoint.
        let kept = try #require(library.checkpoints(slot.id).first { $0.name == "Current save before restore" })
        let keptDoc = try library.checkpointDocument(slot.id, kept.id)
        #expect(JSONValue.object(try keptDoc.jsonObject()) == JSONValue.object(try afterPurchase.jsonObject()))

        // Saving after a restore continues from the restored state.
        try session.save(try Fixture.purchase(session.document, amount: 500, key: "after-restore"))
        let reopened = try ProfileLibrary(root: library.root).open(slot.id)
        #expect(reopened.document.ledger.transactions.contains { $0.idempotencyKey == "after-restore" })
        #expect(!reopened.document.ledger.transactions.contains { $0.idempotencyKey == "after-checkpoint" })
    }

    @Test func checkpointsCanBeRenamedDeletedAndStayWithTheirProfile() throws {
        let library = try Fixture.library()
        let a = try library.createProfile(name: "A", document: try Fixture.document())
        let b = try library.createProfile(name: "B", document: try Fixture.document())
        let checkpoint = try library.createCheckpoint(a.id, name: "End of Chapter 1")
        #expect(library.checkpoints(b.id).isEmpty)
        #expect(library.profiles().first { $0.id == a.id }?.checkpointCount == 1)
        try library.renameCheckpoint(a.id, checkpoint.id, to: "Before Investment Challenge")
        #expect(library.checkpoints(a.id).map(\.name) == ["Before Investment Challenge"])
        #expect(throws: StoreError.notFound) { _ = try library.restoreCheckpoint(b.id, checkpoint.id, keepCurrentAs: nil) }
        try library.deleteCheckpoint(a.id, checkpoint.id)
        #expect(library.checkpoints(a.id).isEmpty)
    }
}

@Suite("Recovery")
struct RecoveryTests {
    @Test func aCorruptedSaveIsDetectedAndRecoveredFromTheLastGoodOpen() throws {
        let library = try Fixture.library()
        let slot = try library.createProfile(name: "Fragile", document: try Fixture.document())
        let session = try library.open(slot.id)
        let good = session.document
        library.close(slot.id)

        // Overwrite the middle of the file, as a torn write or disk fault might.
        let url = library.saveURL(slot.id)
        var bytes = try Data(contentsOf: url)
        for i in 4_096..<min(bytes.count, 12_288) { bytes[i] = 0xA5 }
        try bytes.write(to: url)

        #expect(throws: (any Error).self) { _ = try library.open(slot.id) }
        try library.recoverFromLastOpen(slot.id)
        let recovered = try library.open(slot.id)
        #expect(recovered.document == good)
    }
}
