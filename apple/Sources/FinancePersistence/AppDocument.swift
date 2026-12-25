import Foundation
import FinanceDomain

/// The saved simulation (`AppState` in `src/services/appState.ts`).
///
/// The parts the Swift engine already runs are decoded into typed values. The
/// rest (learning progress, exercise attempts and drafts, and
/// anything a newer release adds) is kept as raw JSON and written back
/// unchanged, so loading and saving a document in the Swift app can never
/// drop data it does not understand yet.
public struct AppDocument: Sendable, Equatable {
    /// Version of the saved shape. Matches `SCHEMA_VERSION` in the TypeScript app.
    public static let currentSchemaVersion = 3

    public var schemaVersion: Int
    public var seedVersion: Int
    public var today: SimDate
    public var ledger: LedgerState
    public var budget: BudgetState
    public var goals: [SavingsGoal]
    public var recurring: [RecurringIncomeRule]
    public var profile: Profile
    public var settings: Settings
    public var audit: [AuditEvent]
    /// Every top-level key as read, including the ones above. Typed fields win when saving.
    public var raw: [String: JSONValue]

    /// Learning progress, kept verbatim until the learning engine is migrated.
    public var learning: JSONValue? { raw["learning"] }
    /// Brokerage orders, watchlist and target mixes. Keys the Swift type does not know are kept.
    public var investing: InvestingState {
        get { (try? raw["investing"]?.decode(as: InvestingState.self)) ?? .empty }
        set {
            guard case .object(let typed)? = try? JSONValue.from(newValue) else { return }
            var merged: [String: JSONValue] = [:]
            if case .object(let existing)? = raw["investing"] { merged = existing }
            merged["targets"] = nil
            for (key, value) in typed { merged[key] = value }
            raw["investing"] = .object(merged)
        }
    }

    /// Two documents are equal when they save to the same JSON (typed fields win over `raw`).
    public static func == (lhs: AppDocument, rhs: AppDocument) -> Bool {
        guard let a = try? lhs.jsonObject(), let b = try? rhs.jsonObject() else { return false }
        return a == b
    }

    public init(raw: [String: JSONValue]) throws {
        func field<T: Decodable>(_ key: String, _ type: T.Type) throws -> T {
            guard let value = raw[key] else { throw DocumentError.missingField(key) }
            do { return try value.decode(as: T.self) } catch { throw DocumentError.invalidField(key, String(describing: error)) }
        }
        guard let version = raw["schemaVersion"]?.intValue else { throw DocumentError.missingField("schemaVersion") }
        schemaVersion = version
        seedVersion = raw["seedVersion"]?.intValue ?? 1
        today = try field("clock", Clock.self).today
        ledger = try field("ledger", LedgerState.self)
        budget = try field("budget", BudgetState.self)
        goals = raw["goals"] == nil ? [] : try field("goals", [SavingsGoal].self)
        recurring = raw["recurring"] == nil ? [] : try field("recurring", [RecurringIncomeRule].self)
        profile = try field("profile", Profile.self)
        settings = try field("settings", Settings.self)
        audit = raw["audit"] == nil ? [] : try field("audit", [AuditEvent].self)
        self.raw = raw
    }

    public init(json data: Data) throws {
        guard case .object(let object) = try JSONDecoder().decode(JSONValue.self, from: data) else { throw DocumentError.notAnObject }
        try self.init(raw: object)
    }

    /// The document as JSON, with every key that was read.
    public func jsonObject() throws -> [String: JSONValue] {
        var out = try jsonObjectWithoutLedger()
        out["ledger"] = try JSONValue.from(ledger)
        return out
    }

    /// Everything except `ledger`. The profile database keeps accounts, transactions and
    /// idempotency records in their own tables, so a save does not re-encode the whole history.
    public func jsonObjectWithoutLedger() throws -> [String: JSONValue] {
        var out = raw
        out["ledger"] = nil
        out["schemaVersion"] = .int(schemaVersion)
        out["seedVersion"] = .int(seedVersion)
        out["clock"] = try JSONValue.from(Clock(today: today))
        out["budget"] = try JSONValue.from(budget)
        out["goals"] = try JSONValue.from(goals)
        out["recurring"] = try JSONValue.from(recurring)
        out["profile"] = try JSONValue.from(profile)
        out["settings"] = try JSONValue.from(settings)
        out["audit"] = try JSONValue.from(audit)
        return out
    }

    public func encoded() throws -> Data {
        let encoder = JSONEncoder()
        encoder.outputFormatting = [.sortedKeys]
        return try encoder.encode(JSONValue.object(jsonObject()))
    }

    /// Appends an audit event, keeping the last 500 as the web app does.
    public mutating func appendAudit(at: String, type: String, summary: String) {
        audit = Array(audit.suffix(499))
        audit.append(AuditEvent(id: "audit-\(audit.count + 1)", at: at, simDate: today, type: type, summary: summary))
    }

    struct Clock: Codable { var today: SimDate }
}

public enum DocumentError: Error, Equatable, CustomStringConvertible {
    case notAnObject
    case missingField(String)
    case invalidField(String, String)

    public var description: String {
        switch self {
        case .notAnObject: return "The file is not a Finance Sandbox save."
        case .missingField(let key): return "The save has no \(key)."
        case .invalidField(let key, let detail): return "The save's \(key) could not be read (\(detail))."
        }
    }
}

public struct Settings: Codable, Hashable, Sendable {
    public enum Mode: String, Codable, Sendable { case guided, independent }
    public enum Motion: String, Codable, Sendable { case system, reduce, full }
    public enum Theme: String, Codable, Sendable { case system, light, dark }
    public enum TextSize: String, Codable, Sendable { case `default`, large, larger }

    public var mode: Mode
    public var motion: Motion
    public var theme: Theme
    public var textSize: TextSize
    /// Ask before posting consequential transactions.
    public var confirmTransactions: Bool

    public static let defaults = Settings(mode: .guided, motion: .system, theme: .system, textSize: .default, confirmTransactions: true)
}

public struct Profile: Codable, Hashable, Sendable {
    public enum Experience: String, Codable, Sendable { case beginner, intermediate, advanced }
    public struct Onboarding: Codable, Hashable, Sendable {
        public enum Status: String, Codable, Sendable { case completed, skipped }
        public var status: Status
        public var at: String
    }

    public var displayName: String
    public var experienceLevel: Experience
    public var createdAt: String
    /// What the learner wants to work on first. Kept as text: the learning module owns its values.
    public var focus: String?
    public var onboarding: Onboarding?
}

public struct AuditEvent: Codable, Hashable, Sendable, Identifiable {
    public var id: String
    public var at: String
    public var simDate: SimDate
    public var type: String
    public var summary: String
}
