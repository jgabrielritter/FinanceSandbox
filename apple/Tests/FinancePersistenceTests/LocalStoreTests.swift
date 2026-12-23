import Foundation
import Testing
@testable import FinanceDomain
@testable import FinancePersistence

private func temporaryStore() -> (LocalSimulationStore, FileDocumentStore) {
    let dir = FileManager.default.temporaryDirectory.appendingPathComponent("fs-store-\(UUID().uuidString)", isDirectory: true)
    let files = FileDocumentStore(directory: dir)
    return (LocalSimulationStore(files: files, now: { "2027-01-15T09:00:00.000Z" }), files)
}

private func fixture() throws -> Data {
    let url = try #require(Bundle.module.url(forResource: "v1-before-card-statements", withExtension: "json", subdirectory: "Fixtures"))
    return try Data(contentsOf: url)
}

@Suite("On-device store")
struct LocalStoreTests {
    @Test func emptyStoreStartsFresh() throws {
        let (store, _) = temporaryStore()
        guard case .empty = try store.load() else { Issue.record("expected empty"); return }
    }

    @Test func olderSaveIsUpgradedAndTheOriginalKept() throws {
        let (store, files) = temporaryStore()
        let original = try fixture()
        try files.write(FileDocumentStore.stateName, original)
        guard case .ready(let doc, let from, let notes) = try store.load() else { Issue.record("expected ready"); return }
        #expect(from == 1)
        #expect(doc.schemaVersion == 3)
        #expect(!notes.isEmpty)
        let backup = try #require(try store.loadBackup())
        #expect(backup.reason == .upgraded)
        #expect(backup.fromVersion == 1)
        #expect(backup.content == String(decoding: original, as: UTF8.self))
        // The upgraded copy was saved: the next load needs no upgrade.
        guard case .ready(_, let again, _) = try store.load() else { Issue.record("expected ready"); return }
        #expect(again == nil)
    }

    @Test func newerSaveIsNeverTouched() throws {
        let (store, files) = temporaryStore()
        let newer = Data(#"{"schemaVersion": 99, "ledger": {}}"#.utf8)
        try files.write(FileDocumentStore.stateName, newer)
        guard case .newerVersion(99) = try store.load() else { Issue.record("expected newer"); return }
        #expect(try files.read(FileDocumentStore.stateName) == newer)
        #expect(try store.loadBackup() == nil)
    }

    @Test func corruptSaveIsBackedUpVerbatim() throws {
        let (store, files) = temporaryStore()
        try files.write(FileDocumentStore.stateName, Data("{not json".utf8))
        guard case .unreadable = try store.load() else { Issue.record("expected unreadable"); return }
        #expect(try store.loadBackup()?.content == "{not json")
        #expect(try store.loadBackup()?.reason == .unreadable)
    }

    @Test func projectionDamageIsRepairedFromEntries() throws {
        let (store, files) = temporaryStore()
        guard case .ready(var doc, _, _) = try { try files.write(FileDocumentStore.stateName, fixture()); return try store.load() }() else { Issue.record("setup"); return }
        doc.ledger.projection.postedNet["pf:checking"] = Cents(1)
        try store.save(doc)
        guard case .ready(let repaired, _, let notes) = try store.load() else { Issue.record("expected repair"); return }
        #expect(Ledger.reconcile(repaired.ledger).ok)
        #expect(notes.contains { $0.contains("Rebuilt") })
    }

    @Test func unbalancedHistoryIsReportedNotHidden() throws {
        let (store, files) = temporaryStore()
        guard case .ready(var doc, _, _) = try { try files.write(FileDocumentStore.stateName, fixture()); return try store.load() }() else { Issue.record("setup"); return }
        doc.ledger.transactions[1].entries[0].amount += Cents(5)
        try store.save(doc)
        guard case .integrityFailed(_, let issues) = try store.load() else { Issue.record("expected integrity failure"); return }
        #expect(issues.contains { $0.kind == .unbalancedTransaction })
    }

    @Test func namesCannotEscapeTheFolder() {
        #expect(FileDocumentStore.isValidName("state"))
        #expect(FileDocumentStore.isValidName("sync-0f8a"))
        for bad in ["", "../state", "State", "-x", "a/b", "a.json", String(repeating: "a", count: 101)] {
            #expect(!FileDocumentStore.isValidName(bad), "\(bad)")
        }
    }
}

@Suite("Export, import and the previous app's data")
struct TransferTests {
    @Test func exportThenImportIsLossless() throws {
        guard case .success(let imported) = DataTransfer.importDocument(try fixture(), now: "2027-01-15T09:00:00.000Z") else { Issue.record("import"); return }
        #expect(imported.upgradedFrom == 1)
        let file = try DataTransfer.exportFile(imported.document, exportedAt: "2027-01-15T09:00:00.000Z")
        let json = try JSONDecoder().decode(JSONValue.self, from: file)
        #expect(json["notice"]?.stringValue == DataTransfer.notice)
        #expect(json["reconciliation"]?["ok"] == .bool(true))
        guard case .success(let again) = DataTransfer.importDocument(file, now: "x") else { Issue.record("reimport"); return }
        #expect(again.document == imported.document)
        #expect(again.upgradedFrom == nil)
    }

    @Test func importRefusesNewerAndForeignFiles() {
        #expect(DataTransfer.importDocument(Data("hello".utf8), now: "x").failureValue == .notJSON)
        #expect(DataTransfer.importDocument(Data(#"{"a":1}"#.utf8), now: "x").failureValue == .notASave)
        #expect(DataTransfer.importDocument(Data(#"{"state":{"schemaVersion":7}}"#.utf8), now: "x").failureValue == .newerVersion(7))
    }

    @Test func previousAppDataIsImportedOnceAndNeverOverwritesSilently() throws {
        let oldDir = FileManager.default.temporaryDirectory.appendingPathComponent("tauri-\(UUID().uuidString)/store", isDirectory: true)
        let old = FileDocumentStore(directory: oldDir)
        try old.write("state", fixture())
        try old.write("sync-abc", Data("{}".utf8))
        let found = try #require(PreviousAppData.find(in: [oldDir]))
        #expect(found.syncFiles.count == 1)
        #expect(PreviousAppData.decide(previous: found, currentStateExists: true) == .askLearner)
        #expect(PreviousAppData.decide(previous: found, currentStateExists: false) == .importPrevious)
        #expect(PreviousAppData.decide(previous: nil, currentStateExists: false) == .nothingToImport)

        let (store, _) = temporaryStore()
        guard case .success(let doc) = try PreviousAppData.importGuest(found, into: store) else { Issue.record("import"); return }
        #expect(doc.schemaVersion == 3)
        #expect(try store.loadBackup()?.reason == .importedFromPreviousApp)
        // The previous app's file is left as it was.
        #expect(try old.read("state") == fixture())
    }
}
