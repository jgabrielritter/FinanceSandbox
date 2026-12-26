import Foundation
import FinanceDomain
import FinancePersistence

/// A local player profile: one person's whole simulation, saved on this device.
public struct PlayerProfile: Codable, Hashable, Sendable, Identifiable {
    public var id: UUID
    public var displayName: String
    public var createdAt: Date
    public var lastPlayedAt: Date
    public var lastSavedAt: Date
    /// Version of the profile database layout (`ProfileDatabase.schemaVersion`).
    public var profileVersion: Int

    public init(id: UUID = UUID(), displayName: String, createdAt: Date, lastPlayedAt: Date, lastSavedAt: Date, profileVersion: Int = 1) {
        self.id = id
        self.displayName = displayName
        self.createdAt = createdAt
        self.lastPlayedAt = lastPlayedAt
        self.lastSavedAt = lastSavedAt
        self.profileVersion = profileVersion
    }
}

/// What a save slot shows without loading the whole simulation.
public struct SaveSummary: Codable, Hashable, Sendable {
    public var simulationDate: SimDate
    public var netWorth: Cents
    public var lessonsCompleted: Int
    public var transactionCount: Int
    public var documentSchemaVersion: Int

    public static func of(_ doc: AppDocument) -> SaveSummary {
        let snapshot = FinancialSummary.snapshot(doc.ledger, .profile, asOf: doc.today)
        let lessons = doc.learning?["lessons"]?.objectValue?.values.filter { $0["completedAt"].map { $0 != .null } ?? false }.count ?? 0
        return SaveSummary(simulationDate: doc.today, netWorth: snapshot.netWorth, lessonsCompleted: lessons, transactionCount: doc.ledger.transactions.count, documentSchemaVersion: doc.schemaVersion)
    }
}

public enum StoreError: Error, Equatable, Sendable, CustomStringConvertible {
    case notAProfileDatabase
    case newerDatabase(version: Int)
    case wrongProfile(expected: UUID, found: UUID)
    case integrity([String])
    case unreadableDocument(String)
    case notFound
    case invalidName
    case sqlite(String)

    public var description: String {
        switch self {
        case .notAProfileDatabase: return "This file is not a Finance Sandbox save."
        case .newerDatabase(let v): return "This save was made by a newer version of Finance Sandbox (save format \(v)). Update the app to open it."
        case .wrongProfile: return "This save belongs to a different profile."
        case .integrity(let problems): return "The save failed its integrity check: \(problems.prefix(3).joined(separator: "; "))"
        case .unreadableDocument(let why): return "The saved simulation could not be read: \(why)"
        case .notFound: return "That save no longer exists."
        case .invalidName: return "Enter a name of 1 to 60 characters."
        case .sqlite(let message): return "The save could not be written: \(message)"
        }
    }
}

/// One profile's SQLite database: the authoritative ledger in constrained tables, and the rest of
/// the simulation (budget, goals, learning, investing, settings, …) as JSON parts.
///
/// The financial engine works on `AppDocument`; this type stores exactly what the engine produced,
/// in one SQL transaction per save, and rebuilds the same document on load. It never recalculates
/// balances. Posted transactions and every ledger entry are immutable at the database level.
final class ProfileDatabase {
    static let schemaVersion = 1
    static let applicationId: Int32 = 0x4653_4231 // "FSB1"

    let connection: SQLiteConnection
    private(set) var profile: PlayerProfile

    private static let schema = """
    CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL) WITHOUT ROWID;
    CREATE TABLE accounts (
        id TEXT PRIMARY KEY,
        profile_id TEXT NOT NULL,
        kind TEXT NOT NULL,
        scope TEXT NOT NULL,
        status TEXT NOT NULL,
        json TEXT NOT NULL
    );
    CREATE TABLE transactions (
        id TEXT PRIMARY KEY,
        profile_id TEXT NOT NULL,
        sequence INTEGER NOT NULL UNIQUE CHECK (sequence > 0),
        idempotency_key TEXT NOT NULL,
        type TEXT NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('pending', 'posted', 'voided')),
        effective_date TEXT NOT NULL,
        reversal_of TEXT REFERENCES transactions(id),
        json TEXT NOT NULL
    );
    CREATE TABLE entries (
        transaction_id TEXT NOT NULL REFERENCES transactions(id),
        position INTEGER NOT NULL,
        account_id TEXT NOT NULL REFERENCES accounts(id),
        direction TEXT NOT NULL CHECK (direction IN ('debit', 'credit')),
        amount INTEGER NOT NULL CHECK (amount > 0),
        memo TEXT,
        PRIMARY KEY (transaction_id, position)
    ) WITHOUT ROWID;
    CREATE INDEX entries_by_account ON entries(account_id);
    CREATE TABLE idempotency (
        key TEXT PRIMARY KEY,
        transaction_id TEXT NOT NULL REFERENCES transactions(id),
        fingerprint TEXT NOT NULL
    ) WITHOUT ROWID;
    CREATE TABLE parts (name TEXT PRIMARY KEY, json TEXT NOT NULL) WITHOUT ROWID;

    -- Every row belongs to this file's profile.
    CREATE TRIGGER accounts_owner BEFORE INSERT ON accounts
        WHEN NEW.profile_id IS NOT (SELECT value FROM meta WHERE key = 'profile_id')
        BEGIN SELECT RAISE(ABORT, 'account belongs to another profile'); END;
    CREATE TRIGGER transactions_owner BEFORE INSERT ON transactions
        WHEN NEW.profile_id IS NOT (SELECT value FROM meta WHERE key = 'profile_id')
        BEGIN SELECT RAISE(ABORT, 'transaction belongs to another profile'); END;
    -- Posted history is never rewritten: only a pending transaction may change, and only its status.
    CREATE TRIGGER transactions_immutable BEFORE UPDATE ON transactions
        WHEN OLD.status <> 'pending' OR NEW.id <> OLD.id OR NEW.sequence <> OLD.sequence
          OR NEW.idempotency_key <> OLD.idempotency_key OR NEW.type <> OLD.type
        BEGIN SELECT RAISE(ABORT, 'posted transactions cannot change'); END;
    CREATE TRIGGER transactions_no_delete BEFORE DELETE ON transactions
        BEGIN SELECT RAISE(ABORT, 'transactions cannot be deleted'); END;
    CREATE TRIGGER entries_no_update BEFORE UPDATE ON entries
        BEGIN SELECT RAISE(ABORT, 'ledger entries cannot change'); END;
    CREATE TRIGGER entries_no_delete BEFORE DELETE ON entries
        BEGIN SELECT RAISE(ABORT, 'ledger entries cannot be deleted'); END;
    CREATE TRIGGER idempotency_no_change BEFORE UPDATE ON idempotency
        BEGIN SELECT RAISE(ABORT, 'idempotency records cannot change'); END;
    """

    private init(connection: SQLiteConnection, profile: PlayerProfile) {
        self.connection = connection
        self.profile = profile
    }

    // MARK: - Opening

    /// Creates a new profile database holding `document`.
    static func create(at url: URL, profile: PlayerProfile, document: AppDocument) throws -> ProfileDatabase {
        let connection = try SQLiteConnection(path: url.path)
        do {
            try connection.transaction {
                try connection.execute("PRAGMA application_id = \(applicationId)")
                try connection.execute(schema)
                try connection.execute("PRAGMA user_version = \(schemaVersion)")
                try writeMeta(connection, profile)
            }
            let db = ProfileDatabase(connection: connection, profile: profile)
            try db.save(document, previous: nil, at: profile.lastSavedAt)
            return db
        } catch let error as SQLiteError {
            throw StoreError.sqlite(error.message)
        }
    }

    /// Opens an existing profile database and checks it belongs to `expected` (when given).
    static func open(at url: URL, expected: UUID? = nil, readOnly: Bool = false) throws -> ProfileDatabase {
        guard FileManager.default.fileExists(atPath: url.path) else { throw StoreError.notFound }
        let connection: SQLiteConnection
        do { connection = try SQLiteConnection(path: url.path, readOnly: readOnly) } catch let error as SQLiteError { throw StoreError.sqlite(error.message) }
        do {
            guard try connection.run("PRAGMA application_id").first?.first?.int == Int(applicationId) else { throw StoreError.notAProfileDatabase }
            let version = try connection.run("PRAGMA user_version").first?.first?.int ?? 0
            if version > schemaVersion { throw StoreError.newerDatabase(version: version) }
            let profile = try readMeta(connection)
            if let expected, expected != profile.id { throw StoreError.wrongProfile(expected: expected, found: profile.id) }
            return ProfileDatabase(connection: connection, profile: profile)
        } catch let error as SQLiteError {
            throw StoreError.sqlite(error.message)
        }
    }

    nonisolated(unsafe) private static let iso: ISO8601DateFormatter = {
        let f = ISO8601DateFormatter()
        f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        return f
    }()

    static func string(_ date: Date) -> String { iso.string(from: date) }
    static func date(_ text: String?) -> Date? { text.flatMap { iso.date(from: $0) } }

    private static func writeMeta(_ c: SQLiteConnection, _ p: PlayerProfile) throws {
        let values: [(String, String)] = [
            ("profile_id", p.id.uuidString), ("display_name", p.displayName),
            ("created_at", string(p.createdAt)), ("last_played_at", string(p.lastPlayedAt)), ("last_saved_at", string(p.lastSavedAt)),
        ]
        for (key, value) in values {
            try c.run("INSERT INTO meta(key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", [.text(key), .text(value)])
        }
    }

    private static func readMeta(_ c: SQLiteConnection) throws -> PlayerProfile {
        var meta: [String: String] = [:]
        for row in try c.run("SELECT key, value FROM meta") { if let k = row[0].text, let v = row[1].text { meta[k] = v } }
        guard let id = meta["profile_id"].flatMap(UUID.init(uuidString:)), let name = meta["display_name"],
              let created = date(meta["created_at"]), let played = date(meta["last_played_at"]), let saved = date(meta["last_saved_at"]) else { throw StoreError.notAProfileDatabase }
        let version = try c.run("PRAGMA user_version").first?.first?.int ?? schemaVersion
        return PlayerProfile(id: id, displayName: name, createdAt: created, lastPlayedAt: played, lastSavedAt: saved, profileVersion: version)
    }

    func meta(_ key: String) throws -> String? {
        try connection.run("SELECT value FROM meta WHERE key = ?", [.text(key)]).first?.first?.text
    }

    func setMeta(_ pairs: [String: String]) throws {
        try connection.transaction {
            for (key, value) in pairs {
                try connection.run("INSERT INTO meta(key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", [.text(key), .text(value)])
            }
        }
        profile = try Self.readMeta(connection)
    }

    func updateProfile(_ change: (inout PlayerProfile) -> Void) throws {
        var next = profile
        change(&next)
        next.id = profile.id
        try connection.transaction { try Self.writeMeta(connection, next) }
        profile = next
    }

    // MARK: - Saving

    private static let encoder: JSONEncoder = {
        let e = JSONEncoder()
        e.outputFormatting = [.sortedKeys]
        return e
    }()

    private static func text(_ value: JSONValue) throws -> String {
        String(decoding: try encoder.encode(value), as: UTF8.self)
    }

    /// Writes the document in one SQL transaction. `previous` is the last saved document (nil to
    /// write everything); only changed ledger rows are written. Fails, writing nothing, if the
    /// engine's state would break a database rule (an edited posted transaction, an unbalanced
    /// entry set, a duplicate idempotency key, …).
    func save(_ doc: AppDocument, previous: AppDocument?, at date: Date) throws {
        let pid = profile.id.uuidString
        let oldAccounts = previous?.ledger.accounts ?? [:]
        var oldTransactions: [TransactionId: LedgerTransaction] = [:]
        for t in previous?.ledger.transactions ?? [] { oldTransactions[t.id] = t }
        // The ledger's accounts, transactions and idempotency records are written as rows below;
        // only its projection and next sequence number go in `parts`. Encoding the whole ledger on
        // every save made each save slower as the history grew.
        let raw = try doc.jsonObjectWithoutLedger()
        let projection = try JSONValue.from(doc.ledger.projection)

        do {
            try connection.transaction {
                for account in doc.ledger.accounts.values.sorted(by: { $0.id < $1.id }) where oldAccounts[account.id] != account {
                    try connection.run("""
                        INSERT INTO accounts(id, profile_id, kind, scope, status, json) VALUES (?, ?, ?, ?, ?, ?)
                        ON CONFLICT(id) DO UPDATE SET kind = excluded.kind, scope = excluded.scope, status = excluded.status, json = excluded.json
                        """, [.text(account.id), .text(pid), .text(account.kind.rawValue), .text(account.scope.rawValue), .text(account.status.rawValue), .text(try Self.text(JSONValue.from(account)))])
                }
                var written: [TransactionId] = []
                for transaction in doc.ledger.transactions {
                    let old = oldTransactions[transaction.id]
                    if old == transaction { continue }
                    var json = try JSONValue.from(transaction)
                    if case .object(var object) = json { object["entries"] = nil; json = .object(object) }
                    if old == nil {
                        try connection.run("""
                            INSERT INTO transactions(id, profile_id, sequence, idempotency_key, type, status, effective_date, reversal_of, json)
                            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                            """, [.text(transaction.id), .text(pid), .int(transaction.sequence), .text(transaction.idempotencyKey), .text(transaction.type.rawValue),
                                  .text(transaction.status.rawValue), .text(transaction.effectiveDate.description), transaction.reversalOf.map { .text($0) } ?? .null, .text(try Self.text(json))])
                        for (position, entry) in transaction.entries.enumerated() {
                            try connection.run("INSERT INTO entries(transaction_id, position, account_id, direction, amount, memo) VALUES (?, ?, ?, ?, ?, ?)",
                                               [.text(transaction.id), .int(position), .text(entry.accountId), .text(entry.direction.rawValue), .int(entry.amount.rawValue), entry.memo.map { .text($0) } ?? .null])
                        }
                    } else {
                        if old?.entries != transaction.entries { throw StoreError.integrity(["entries of \(transaction.id) changed"]) }
                        try connection.run("UPDATE transactions SET status = ?, json = ? WHERE id = ?", [.text(transaction.status.rawValue), .text(try Self.text(json)), .text(transaction.id)])
                    }
                    written.append(transaction.id)
                }
                let oldKeys = previous?.ledger.idempotency ?? [:]
                for (key, record) in doc.ledger.idempotency.sorted(by: { $0.key < $1.key }) where oldKeys[key] == nil {
                    try connection.run("INSERT INTO idempotency(key, transaction_id, fingerprint) VALUES (?, ?, ?)", [.text(key), .text(record.transactionId), .text(record.fingerprint)])
                }
                // Every written transaction must balance (debits equal credits).
                for id in written {
                    let rows = try connection.run("SELECT COALESCE(SUM(CASE direction WHEN 'debit' THEN amount ELSE -amount END), 0), COUNT(*) FROM entries WHERE transaction_id = ?", [.text(id)])
                    if rows.first?[0].int != 0 || (rows.first?[1].int ?? 0) < 2 { throw StoreError.integrity(["\(id) does not balance"]) }
                }
                // Everything outside the ledger tables, kept exactly as the engine wrote it.
                var parts = raw
                parts["ledger.projection"] = projection
                parts["ledger.nextSequence"] = .int(doc.ledger.nextSequence)
                for (name, value) in parts.sorted(by: { $0.key < $1.key }) {
                    try connection.run("INSERT INTO parts(name, json) VALUES (?, ?) ON CONFLICT(name) DO UPDATE SET json = excluded.json", [.text(name), .text(try Self.text(value))])
                }
                let gone = try connection.run("SELECT name FROM parts").compactMap { $0.first?.text }.filter { parts[$0] == nil }
                for name in gone { try connection.run("DELETE FROM parts WHERE name = ?", [.text(name)]) }
                var next = profile
                next.lastSavedAt = date
                try Self.writeMeta(connection, next)
                try connection.run("INSERT INTO meta(key, value) VALUES ('summary', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
                                   [.text(String(decoding: try Self.encoder.encode(SaveSummary.of(doc)), as: UTF8.self))])
            }
            profile.lastSavedAt = date
        } catch let error as SQLiteError {
            throw StoreError.sqlite(error.message)
        }
    }

    // MARK: - Loading

    func summary() throws -> SaveSummary? {
        guard let text = try meta("summary") else { return nil }
        return try? JSONDecoder().decode(SaveSummary.self, from: Data(text.utf8))
    }

    /// Rebuilds the saved document from the tables.
    func load() throws -> AppDocument {
        let decoder = JSONDecoder()
        func json(_ text: String?) throws -> JSONValue {
            guard let text else { throw StoreError.unreadableDocument("missing value") }
            return try decoder.decode(JSONValue.self, from: Data(text.utf8))
        }
        do {
            var raw: [String: JSONValue] = [:]
            var projection: JSONValue = .object(["postedNet": .object([:])])
            var nextSequence: JSONValue = .int(1)
            for row in try connection.run("SELECT name, json FROM parts") {
                guard let name = row[0].text else { continue }
                let value = try json(row[1].text)
                switch name {
                case "ledger.projection": projection = value
                case "ledger.nextSequence": nextSequence = value
                default: raw[name] = value
                }
            }
            var accounts: [String: JSONValue] = [:]
            for row in try connection.run("SELECT id, json FROM accounts") {
                if let id = row[0].text { accounts[id] = try json(row[1].text) }
            }
            var entries: [String: [JSONValue]] = [:]
            for row in try connection.run("SELECT transaction_id, account_id, direction, amount, memo FROM entries ORDER BY transaction_id, position") {
                guard let id = row[0].text, let account = row[1].text, let direction = row[2].text, let amount = row[3].int else { continue }
                var entry: [String: JSONValue] = ["accountId": .string(account), "direction": .string(direction), "amount": .int(amount)]
                if let memo = row[4].text { entry["memo"] = .string(memo) }
                entries[id, default: []].append(.object(entry))
            }
            var transactions: [JSONValue] = []
            for row in try connection.run("SELECT id, json FROM transactions ORDER BY sequence") {
                guard let id = row[0].text, case .object(var object) = try json(row[1].text) else { continue }
                object["entries"] = .array(entries[id] ?? [])
                transactions.append(.object(object))
            }
            var idempotency: [String: JSONValue] = [:]
            for row in try connection.run("SELECT key, transaction_id, fingerprint FROM idempotency") {
                if let key = row[0].text, let id = row[1].text, let print = row[2].text {
                    idempotency[key] = .object(["transactionId": .string(id), "fingerprint": .string(print)])
                }
            }
            raw["ledger"] = .object(["accounts": .object(accounts), "transactions": .array(transactions), "idempotency": .object(idempotency), "projection": projection, "nextSequence": nextSequence])
            do { return try AppDocument(raw: raw) } catch { throw StoreError.unreadableDocument(String(describing: error)) }
        } catch let error as SQLiteError {
            throw StoreError.sqlite(error.message)
        }
    }

    /// File-level checks plus ledger reconciliation. Empty means sound.
    func verify() throws -> [String] {
        var problems: [String]
        do { problems = try connection.integrityProblems() } catch let error as SQLiteError { throw StoreError.sqlite(error.message) }
        if !problems.isEmpty { return problems }
        let doc = try load()
        let report = Ledger.reconcile(doc.ledger)
        problems += report.issues.map { "\($0)" }
        return problems
    }

    /// A consistent copy of this database at `url` (checkpoints, safety copies).
    func copy(to url: URL) throws {
        try? FileManager.default.removeItem(at: url)
        do {
            let destination = try SQLiteConnection(path: url.path)
            try connection.backup(into: destination)
            try destination.execute("PRAGMA journal_mode = DELETE")
            destination.close()
        } catch let error as SQLiteError {
            throw StoreError.sqlite(error.message)
        }
    }

    /// Replaces this database's contents with `source`'s, in one step.
    func replaceContents(with source: ProfileDatabase) throws {
        do { try source.connection.backup(into: connection) } catch let error as SQLiteError { throw StoreError.sqlite(error.message) }
        profile = try Self.readMeta(connection)
    }
}
