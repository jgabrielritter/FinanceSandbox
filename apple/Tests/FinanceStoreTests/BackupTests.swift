import Foundation
import Testing
@testable import FinanceStore
import FinancePersistence
import FinanceDomain

@Suite("Backups")
struct BackupTests {
    static func hex(_ data: Data) -> String { data.map { String(format: "%02x", $0) }.joined() }

    @Test func pbkdf2MatchesThePublishedVectors() {
        // RFC 7914 §11 (PBKDF2-HMAC-SHA256 test vectors).
        #expect(Self.hex(PBKDF2.sha256(password: Data("passwd".utf8), salt: Data("salt".utf8), iterations: 1, keyLength: 64))
                == "55ac046e56e3089fec1691c22544b605f94185216dde0465e68b9d57c20dacbc49ca9cccf179b645991664b39d77ef317c71b845b1e30bd509112041d3a19783")
        #expect(Self.hex(PBKDF2.sha256(password: Data("Password".utf8), salt: Data("NaCl".utf8), iterations: 80_000, keyLength: 64))
                == "4ddcd8f60b98be21830cee5ef22701f9641a4418d04c0414aeff08876b34ab56a1d425a1225833549adb841b51c9b3176a272bdebba1d078478f62b397f33c8d")
    }

    @Test func anEncryptedProfileBackupRestoresAsANewProfile() throws {
        let library = try Fixture.library()
        let slot = try library.createProfile(name: "Journey", document: try Fixture.document())
        let session = try library.open(slot.id)
        try session.save(try Fixture.purchase(session.document, amount: 2_500, key: "lunch"))
        try library.createCheckpoint(slot.id, name: "After lunch")

        let file = try library.exportProfile(slot.id, includeCheckpoints: true, password: "correct horse", iterations: 1_000)
        let text = String(decoding: file, as: UTF8.self)
        #expect(!text.contains("pf:checking"), "the simulation must not be readable without the password")
        #expect(Backup.needsPassword(file))
        #expect(throws: Backup.BackupError.passwordRequired) { _ = try Backup.read(file, password: nil, now: Fixture.now) }
        #expect(throws: Backup.BackupError.wrongPasswordOrDamaged) { _ = try Backup.read(file, password: "wrong", now: Fixture.now) }

        let read = try Backup.read(file, password: "correct horse", now: Fixture.now)
        #expect(read.encrypted)
        #expect(read.profiles.count == 1)
        #expect(read.profiles[0].document == session.document)
        #expect(library.exists(read.profiles[0].id), "same profile id: restoring needs a choice")

        // Into a different device's library, as a new profile.
        let other = try Fixture.library()
        let restored = try other.restore(read.profiles[0], mode: .asNewProfile(name: nil))
        #expect(restored.profile.id != slot.id)
        #expect(restored.checkpointCount == 1)
        let reopened = try other.open(restored.id)
        #expect(reopened.document.ledger == session.document.ledger)
        #expect(Ledger.reconcile(reopened.document.ledger).ok)
    }

    @Test func fullStrengthKeyDerivationRoundTrips() throws {
        let library = try Fixture.library()
        let slot = try library.createProfile(name: "Strong", document: try Fixture.document())
        let file = try library.exportProfile(slot.id, includeCheckpoints: false, password: "a long passphrase")
        #expect(try JSONDecoder().decode(JSONValue.self, from: file)["encryption"]?["iterations"] == .int(Backup.defaultIterations))
        #expect(try Backup.read(file, password: "a long passphrase", now: Fixture.now).profiles.count == 1)
    }

    @Test func changingTheHeaderOrTheDataIsDetected() throws {
        let library = try Fixture.library()
        let slot = try library.createProfile(name: "Tamper", document: try Fixture.document())
        let sealed = try library.exportProfile(slot.id, includeCheckpoints: false, password: "pw", iterations: 1_000)
        // Lowering the iteration count in the header breaks authentication.
        guard case .object(var file) = try JSONDecoder().decode(JSONValue.self, from: sealed), case .object(var enc)? = file["encryption"] else { Issue.record("shape"); return }
        enc["iterations"] = .int(999)
        file["encryption"] = .object(enc)
        #expect(throws: Backup.BackupError.wrongPasswordOrDamaged) { _ = try Backup.read(try JSONEncoder().encode(JSONValue.object(file)), password: "pw", now: Fixture.now) }

        // An unencrypted backup whose simulation was edited fails its checksum.
        let plain = try library.exportProfile(slot.id, includeCheckpoints: false, password: nil)
        let edited = String(decoding: plain, as: UTF8.self).replacingOccurrences(of: "Everyday Checking", with: "Everyday Chequing")
        #expect(throws: Backup.BackupError.self) { _ = try Backup.read(Data(edited.utf8), password: nil, now: Fixture.now) }
        #expect(try Backup.read(plain, password: nil, now: Fixture.now).encrypted == false)
    }

    @Test func newerFormatsAndForeignFilesAreRefused() throws {
        let newer = try JSONEncoder().encode(JSONValue.object(["format": .string(Backup.format), "formatVersion": .int(99), "contents": .string("all"), "data": .object([:])]))
        #expect(throws: Backup.BackupError.newerFormat(99)) { _ = try Backup.read(newer, password: nil, now: Fixture.now) }
        #expect(throws: Backup.BackupError.notABackup) { _ = try Backup.read(Data("{\"hello\": 1}".utf8), password: nil, now: Fixture.now) }
        #expect(throws: Backup.BackupError.notABackup) { _ = try Backup.read(Data("not json".utf8), password: nil, now: Fixture.now) }
    }

    @Test func replacingAProfileKeepsTheCurrentStateAsACheckpoint() throws {
        let library = try Fixture.library()
        let slot = try library.createProfile(name: "Main", document: try Fixture.document())
        let session = try library.open(slot.id)
        let backup = try library.exportProfile(slot.id, includeCheckpoints: false, password: nil)
        try session.save(try Fixture.purchase(session.document, amount: 7_000, key: "later"))
        let later = session.document

        let entry = try Backup.read(backup, password: nil, now: Fixture.now).profiles[0]
        try library.restore(entry, mode: .replace(slot.id, keepCurrentAs: "Before restoring backup"))
        #expect(!session.document.ledger.transactions.contains { $0.idempotencyKey == "later" })
        let kept = try #require(library.checkpoints(slot.id).first { $0.name == "Before restoring backup" })
        #expect(try library.checkpointDocument(slot.id, kept.id) == later)
        #expect(library.profiles().count == 1)
        #expect(library.profiles().first?.profile.displayName == "Main")
    }

    @Test func exportAllAndCheckpointExports() throws {
        let library = try Fixture.library()
        let a = try library.createProfile(name: "A", document: try Fixture.document())
        try library.createProfile(name: "B", document: try Fixture.document())
        let checkpoint = try library.createCheckpoint(a.id, name: "Chapter 1")
        let all = try Backup.read(try library.exportAll(password: "pw", iterations: 1_000), password: "pw", now: Fixture.now)
        #expect(all.contents == .all)
        #expect(Set(all.profiles.map(\.profile.displayName)) == ["A", "B"])
        #expect(all.profiles.first { $0.profile.displayName == "A" }?.checkpoints.map(\.name) == ["Chapter 1"])

        let one = try Backup.read(try library.exportCheckpoint(a.id, checkpoint.id, password: nil), password: nil, now: Fixture.now)
        #expect(one.contents == .checkpoint)
        #expect(one.profiles[0].profile.displayName == "A – Chapter 1")
    }

    @Test func anExportFromTheEarlierAppImportsAsAProfile() throws {
        // The v1 fixture is a save from before card statements; the web app's export wraps it in `state`.
        let url = try #require(Bundle.module.url(forResource: "v1-before-card-statements", withExtension: "json", subdirectory: "Fixtures"))
        let state = try JSONDecoder().decode(JSONValue.self, from: Data(contentsOf: url))
        let export = try JSONEncoder().encode(JSONValue.object(["notice": .string("Finance Sandbox export."), "exportedAt": .string("2026-12-20T10:00:00.000Z"), "state": state]))
        let read = try Backup.read(export, password: nil, now: Fixture.now)
        #expect(read.legacyExport)
        #expect(read.profiles[0].upgradedFrom == 1)
        #expect(read.profiles[0].document.schemaVersion == AppDocument.currentSchemaVersion)
        let library = try Fixture.library()
        let slot = try library.restore(read.profiles[0], mode: .asNewProfile(name: "Imported from the earlier app"))
        #expect(try Ledger.reconcile(library.open(slot.id).document.ledger).ok)
    }
}
