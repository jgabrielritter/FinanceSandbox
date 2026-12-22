import Foundation
import Testing
@testable import FinanceStore
import FinancePersistence
import FinanceDomain

@Suite("Persistence edge cases")
struct PersistenceEdgeTests {
    @Test func aWriteThatNeverCommitsLeavesTheSaveAsItWas() throws {
        let library = try Fixture.library()
        let slot = try library.createProfile(name: "Interrupted", document: try Fixture.document())
        let session = try library.open(slot.id)
        try session.save(try Fixture.purchase(session.document, amount: 1_200, key: "coffee"))
        let committed = session.document
        library.close(slot.id)

        // A writer that starts changing the save and stops before COMMIT (the app being killed mid-save).
        do {
            let raw = try SQLiteConnection(path: library.saveURL(slot.id).path)
            try raw.execute("BEGIN IMMEDIATE")
            try raw.execute("UPDATE parts SET json = '{\"broken\": true}' WHERE name = 'budget'")
            try raw.execute("DELETE FROM idempotency")
            // The connection closes here without committing.
        }

        let reopened = try library.open(slot.id)
        #expect(reopened.document == committed)
        #expect(Ledger.reconcile(reopened.document.ledger).ok)
    }

    @Test func aSaveFromANewerAppVersionIsRefusedUnchanged() throws {
        let library = try Fixture.library()
        let slot = try library.createProfile(name: "Future", document: try Fixture.document())
        library.close(slot.id)
        let url = library.saveURL(slot.id)
        do {
            let raw = try SQLiteConnection(path: url.path)
            try raw.execute("PRAGMA user_version = 99")
        }
        let before = try Data(contentsOf: url)
        #expect(throws: StoreError.newerDatabase(version: 99)) { _ = try library.open(slot.id) }
        #expect(try Data(contentsOf: url) == before, "a refused save must not be modified")
    }

    @Test func importingTheSameBackupTwiceGivesTwoSeparateProfiles() throws {
        let library = try Fixture.library()
        let slot = try library.createProfile(name: "Twice", document: try Fixture.document())
        let read = try Backup.read(try library.exportProfile(slot.id, includeCheckpoints: false, password: nil), password: nil, now: Fixture.now)

        let other = try Fixture.library()
        let first = try other.restore(read.profiles[0], mode: .asNewProfile(name: nil))
        let second = try other.restore(read.profiles[0], mode: .asNewProfile(name: "Twice (copy)"))
        #expect(first.id != second.id)
        #expect(other.profiles().count == 2)

        // Changing one does not touch the other.
        let a = try other.open(first.id)
        try a.save(try Fixture.purchase(a.document, amount: 900, key: "only-in-first"))
        let b = try other.open(second.id)
        #expect(b.document.ledger.transactions.count == read.profiles[0].document.ledger.transactions.count)
        #expect(a.document.ledger.transactions.count == b.document.ledger.transactions.count + 1)
    }

    @Test func aDuplicateCommandInASaveIsStoredOnce() throws {
        let library = try Fixture.library()
        let slot = try library.createProfile(name: "Idempotent", document: try Fixture.document())
        let session = try library.open(slot.id)
        let once = try Fixture.purchase(session.document, amount: 700, key: "same-key")
        let twice = try Fixture.purchase(once, amount: 700, key: "same-key")
        try session.save(twice)
        library.close(slot.id)
        let reopened = try library.open(slot.id)
        #expect(reopened.document.ledger.transactions.count == session.document.ledger.transactions.count)
        #expect(reopened.document.ledger.transactions.count == (try Fixture.document()).ledger.transactions.count + 1)
    }
}
