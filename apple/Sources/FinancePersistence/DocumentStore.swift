import Foundation
import FinanceDomain

/// The app's durable store on the device: one JSON file per document.
///
/// Same layout and names as the Tauri shell's store (`src-tauri/src/store.rs`):
/// `state.json` (guest simulation), `state-backup.json` (the one backup slot)
/// and `sync-<user id>.json` (a signed-in learner's confirmed copy and outbox).
/// Writes go to a temporary file first and are renamed into place, so a crash
/// never leaves half a document.
public final class FileDocumentStore: @unchecked Sendable {
    public static let stateName = "state"
    public static let backupName = "state-backup"
    public static func syncName(userId: String) -> String { "sync-\(userId.lowercased())" }

    /// Far above any simulation; low enough to refuse something that clearly is not one.
    public static let maxBytes = 16 * 1024 * 1024

    public let directory: URL
    private let lock = NSLock()

    public init(directory: URL) {
        self.directory = directory
    }

    /// The store in Application Support (inside the app's container on iOS and in a sandboxed Mac app).
    public static func applicationSupport(fileManager: FileManager = .default) throws -> FileDocumentStore {
        let base = try fileManager.url(for: .applicationSupportDirectory, in: .userDomainMask, appropriateFor: nil, create: true)
        return FileDocumentStore(directory: base.appendingPathComponent("FinanceSandbox", isDirectory: true).appendingPathComponent("store", isDirectory: true))
    }

    public enum StoreError: Error, Equatable {
        case badName
        case tooLarge
    }

    /// Lower-case letters, digits and hyphens only, starting with a letter or digit.
    public static func isValidName(_ name: String) -> Bool {
        guard let first = name.unicodeScalars.first, name.count <= 100 else { return false }
        let allowed = { (s: Unicode.Scalar) in ("a"..."z").contains(s) || ("0"..."9").contains(s) || s == "-" }
        return (("a"..."z").contains(first) || ("0"..."9").contains(first)) && name.unicodeScalars.allSatisfy(allowed)
    }

    private func url(_ name: String) throws -> URL {
        guard Self.isValidName(name) else { throw StoreError.badName }
        return directory.appendingPathComponent("\(name).json")
    }

    public func read(_ name: String) throws -> Data? {
        let file = try url(name)
        lock.lock(); defer { lock.unlock() }
        guard FileManager.default.fileExists(atPath: file.path) else { return nil }
        return try Data(contentsOf: file)
    }

    public func write(_ name: String, _ data: Data) throws {
        let file = try url(name)
        guard data.count <= Self.maxBytes else { throw StoreError.tooLarge }
        lock.lock(); defer { lock.unlock() }
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        #if os(iOS)
        // Readable while the device is locked after first unlock, so background sync can save.
        try data.write(to: file, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
        #else
        try data.write(to: file, options: [.atomic])
        #endif
    }

    public func remove(_ name: String) throws {
        let file = try url(name)
        lock.lock(); defer { lock.unlock() }
        if FileManager.default.fileExists(atPath: file.path) { try FileManager.default.removeItem(at: file) }
    }
}

/// A copy of earlier saved data and why it was kept (`StoredBackup` in `src/data/repository.ts`).
public struct StoredBackup: Codable, Hashable, Sendable {
    public enum Reason: String, Codable, Sendable {
        /// Saved by an earlier version and upgraded; this is the data before the upgrade.
        case upgraded
        /// Could not be read; a fresh simulation was started.
        case unreadable
        case newerVersion = "newer-version"
        case upgradeFailed = "upgrade-failed"
        /// Swift-only: copied from the previous (Tauri) app before importing it.
        case importedFromPreviousApp = "imported-from-previous-app"
    }

    public var savedAt: String
    public var reason: Reason
    public var fromVersion: Int?
    /// The saved data exactly as it was read, even if it is not valid JSON.
    public var content: String

    public init(savedAt: String, reason: Reason, fromVersion: Int?, content: String) {
        self.savedAt = savedAt
        self.reason = reason
        self.fromVersion = fromVersion
        self.content = content
    }

    public func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(savedAt, forKey: .savedAt)
        try c.encode(reason, forKey: .reason)
        // The web app's reader requires the key, with null when there is no version.
        try c.encode(fromVersion, forKey: .fromVersion)
        try c.encode(content, forKey: .content)
    }
}

/// What loading the guest simulation found. Mirrors `LoadStatus` in `simulationApi.ts`.
public enum LoadResult: Sendable {
    /// No saved data: start a new simulation.
    case empty
    case ready(AppDocument, upgradedFrom: Int?, notes: [String])
    /// Saved by a newer release. Nothing was changed and nothing may be saved over it.
    case newerVersion(Int)
    /// An upgrade step failed. Nothing was changed; the original is in the backup slot.
    case upgradeFailed(from: Int, message: String)
    /// Not a Finance Sandbox save. The original is in the backup slot.
    case unreadable
    /// The ledger failed its integrity checks; the learner can export or reset.
    case integrityFailed(AppDocument, [ReconciliationIssue])
}

/// Loads, upgrades and saves the guest simulation, with the same backup rules as the web app.
public struct LocalSimulationStore: Sendable {
    public let files: FileDocumentStore
    public let now: @Sendable () -> String

    public init(files: FileDocumentStore, now: @escaping @Sendable () -> String = { ISO8601.now() }) {
        self.files = files
        self.now = now
    }

    public func load() throws -> LoadResult {
        guard let data = try files.read(FileDocumentStore.stateName) else { return .empty }
        let text = String(decoding: data, as: UTF8.self)
        guard let json = try? JSONDecoder().decode(JSONValue.self, from: data) else {
            try saveBackup(.unreadable, fromVersion: nil, content: text)
            return .unreadable
        }
        let version = json["schemaVersion"]?.intValue
        switch DocumentMigrations.migrate(json, now: now()) {
        case .unrecognized:
            try saveBackup(.unreadable, fromVersion: version, content: text)
            return .unreadable
        case .newer(let v):
            return .newerVersion(v)
        case .failed(let from, _, let message):
            try saveBackup(.upgradeFailed, fromVersion: from, content: text)
            return .upgradeFailed(from: from, message: message)
        case .current(let raw):
            return try verify(AppDocument(raw: raw), upgradedFrom: nil, notes: [])
        case .migrated(let raw, let from, let steps):
            // Keep the data exactly as it was before the upgrade, then save the upgraded copy.
            try saveBackup(.upgraded, fromVersion: from, content: text)
            let doc = try AppDocument(raw: raw)
            try save(doc)
            return try verify(doc, upgradedFrom: from, notes: steps.flatMap(\.notes))
        }
    }

    private func verify(_ doc: AppDocument, upgradedFrom: Int?, notes: [String]) throws -> LoadResult {
        let report = Ledger.reconcile(doc.ledger)
        if report.ok { return .ready(doc, upgradedFrom: upgradedFrom, notes: notes) }
        if report.issues.allSatisfy({ $0.kind == .projectionMismatch }) {
            // The cached projection is only a cache: rebuild it from the entries.
            var repaired = doc
            repaired.ledger = Ledger.rebuildProjection(doc.ledger)
            try save(repaired)
            return .ready(repaired, upgradedFrom: upgradedFrom, notes: notes + ["Rebuilt account balances from the transaction history"])
        }
        return .integrityFailed(doc, report.issues)
    }

    /// Saves the document. Refuses to write a document older than the current schema.
    public func save(_ doc: AppDocument) throws {
        precondition(doc.schemaVersion == AppDocument.currentSchemaVersion, "Only current-version documents are saved")
        try files.write(FileDocumentStore.stateName, doc.encoded())
    }

    public func loadBackup() throws -> StoredBackup? {
        guard let data = try files.read(FileDocumentStore.backupName) else { return nil }
        return try? JSONDecoder().decode(StoredBackup.self, from: data)
    }

    public func saveBackup(_ reason: StoredBackup.Reason, fromVersion: Int?, content: String) throws {
        let backup = StoredBackup(savedAt: now(), reason: reason, fromVersion: fromVersion, content: content)
        try files.write(FileDocumentStore.backupName, JSONEncoder().encode(backup))
    }
}

public enum ISO8601 {
    /// "2026-12-22T21:32:14.000Z", the format `new Date().toISOString()` writes.
    public static func string(_ date: Date) -> String {
        let formatter = ISO8601DateFormatter()
        formatter.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        return formatter.string(from: date)
    }

    public static func now() -> String { string(Date()) }
}
