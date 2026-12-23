import Foundation
import FinanceDomain

/// Export files and imports, compatible with the web and Tauri app.
public enum DataTransfer {
    public static let notice = "Finance Sandbox export. All balances, accounts and transactions are simulated and fictional."

    /// The export file the web app downloads: `{notice, exportedAt, reconciliation, state}`.
    public static func exportFile(_ doc: AppDocument, exportedAt: String) throws -> Data {
        let report = Ledger.reconcile(doc.ledger)
        let reconciliation: JSONValue = .object([
            "ok": .bool(report.ok),
            "issues": .array(report.issues.map { issue in
                var o: [String: JSONValue] = ["kind": .string(issue.kind.rawValue), "message": .string(issue.message)]
                if let id = issue.accountId { o["accountId"] = .string(id) }
                if let id = issue.transactionId { o["transactionId"] = .string(id) }
                return .object(o)
            }),
            "postedTransactionCount": .int(report.postedTransactionCount),
            "totalDebits": .int(report.totalDebits),
            "totalCredits": .int(report.totalCredits),
        ])
        let file: JSONValue = .object([
            "notice": .string(notice),
            "exportedAt": .string(exportedAt),
            "reconciliation": reconciliation,
            "state": .object(try doc.jsonObject()),
        ])
        let encoder = JSONEncoder()
        encoder.outputFormatting = [.prettyPrinted, .sortedKeys]
        return try encoder.encode(file)
    }

    public enum ImportError: Error, Equatable, CustomStringConvertible {
        case notJSON
        case notASave
        case newerVersion(Int)
        case upgradeFailed(String)
        case integrity(String)

        public var description: String {
            switch self {
            case .notJSON: return "That file is not a Finance Sandbox export."
            case .notASave: return "That file does not contain a Finance Sandbox simulation."
            case .newerVersion(let v): return "That file was made by a newer version of Finance Sandbox (data version \(v)). Update the app, then import it again."
            case .upgradeFailed(let m): return "That file could not be upgraded: \(m)"
            case .integrity(let m): return "That file's transactions do not add up: \(m)"
            }
        }
    }

    /// Reads an export file or a bare saved state (as the server's import endpoint accepts), upgrading old versions.
    public static func importDocument(_ data: Data, now: String) -> Result<(document: AppDocument, upgradedFrom: Int?), ImportError> {
        guard let json = try? JSONDecoder().decode(JSONValue.self, from: data) else { return .failure(.notJSON) }
        let state = json["state"] ?? json
        let raw: [String: JSONValue]
        let from: Int?
        switch DocumentMigrations.migrate(state, now: now) {
        case .unrecognized: return .failure(.notASave)
        case .newer(let v): return .failure(.newerVersion(v))
        case .failed(_, _, let message): return .failure(.upgradeFailed(message))
        case .current(let r): raw = r; from = nil
        case .migrated(let r, let v, _): raw = r; from = v
        }
        guard let doc = try? AppDocument(raw: raw) else { return .failure(.notASave) }
        let report = Ledger.reconcile(doc.ledger)
        guard report.ok || report.issues.allSatisfy({ $0.kind == .projectionMismatch }) else {
            return .failure(.integrity(report.issues.first?.message ?? "unknown"))
        }
        var repaired = doc
        if !report.ok { repaired.ledger = Ledger.rebuildProjection(doc.ledger) }
        return .success((repaired, from))
    }
}

/// Finds data saved by the previous Tauri app so it can be moved into the Swift app.
///
/// The Tauri shell keeps its store at `<app data dir>/store/<name>.json`, where
/// the app data dir is Application Support joined with the bundle identifier.
/// On iPhone and iPad an App Store update that keeps the same bundle identifier
/// keeps the same container, so the Swift app can read those files directly.
/// A sandboxed Mac app cannot read another app's folder; there the learner
/// picks the old folder or an export file once (see existing-user-data-migration.md).
public enum PreviousAppData {
    public static let tauriIdentifier = "com.financesandbox.FinanceSandbox"

    /// Where the Tauri store would be for this user, if it can be reached at all.
    public static func candidateStoreDirectories(fileManager: FileManager = .default) -> [URL] {
        guard let support = try? fileManager.url(for: .applicationSupportDirectory, in: .userDomainMask, appropriateFor: nil, create: false) else { return [] }
        return [support.appendingPathComponent(tauriIdentifier, isDirectory: true).appendingPathComponent("store", isDirectory: true)]
    }

    public struct Found: Sendable {
        public var directory: URL
        public var state: Data?
        public var backup: Data?
        /// sync-<user id>.json files: signed-in copies with unsent changes.
        public var syncFiles: [URL]
    }

    public static func find(in directories: [URL] = candidateStoreDirectories()) -> Found? {
        for dir in directories {
            let store = FileDocumentStore(directory: dir)
            let state = try? store.read(FileDocumentStore.stateName)
            let backup = try? store.read(FileDocumentStore.backupName)
            let syncFiles = ((try? FileManager.default.contentsOfDirectory(at: dir, includingPropertiesForKeys: nil)) ?? [])
                .filter { $0.lastPathComponent.hasPrefix("sync-") && $0.pathExtension == "json" }
            if state != nil || !syncFiles.isEmpty { return Found(directory: dir, state: state ?? nil, backup: backup ?? nil, syncFiles: syncFiles) }
        }
        return nil
    }

    public enum Decision: Equatable {
        /// Nothing saved in the Swift app yet: import.
        case importPrevious
        /// The Swift app already has a simulation: ask the learner; never overwrite silently.
        case askLearner
        case nothingToImport
    }

    public static func decide(previous: Found?, currentStateExists: Bool) -> Decision {
        guard previous?.state != nil else { return .nothingToImport }
        return currentStateExists ? .askLearner : .importPrevious
    }

    /// Imports the previous app's guest simulation. The original text goes to the backup slot first;
    /// the previous app's files are left untouched so the old app keeps working.
    public static func importGuest(_ found: Found, into store: LocalSimulationStore) throws -> Result<AppDocument, DataTransfer.ImportError> {
        guard let data = found.state else { return .failure(.notASave) }
        try store.saveBackup(.importedFromPreviousApp, fromVersion: (try? JSONDecoder().decode(JSONValue.self, from: data))?["schemaVersion"]?.intValue, content: String(decoding: data, as: UTF8.self))
        switch DataTransfer.importDocument(data, now: store.now()) {
        case .failure(let error): return .failure(error)
        case .success(let result):
            try store.save(result.document)
            return .success(result.document)
        }
    }
}
