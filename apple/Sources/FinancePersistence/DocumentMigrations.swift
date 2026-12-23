import Foundation
import FinanceDomain

/// Versioned upgrades for saved simulations: a port of `src/services/migrations`.
///
/// Rules (same as the TypeScript runner): steps are pure; they never edit or
/// remove financial history and only add postings through the transaction
/// processor with idempotency keys; a document a step does not recognise is
/// reported, never guessed at; a document from a newer release is never
/// overwritten.
public enum DocumentMigrations {
    public struct Step: Sendable {
        public var from: Int
        public var to: Int
        public var description: String
        public var migrate: @Sendable (_ doc: [String: JSONValue], _ now: String) -> Result<(doc: [String: JSONValue], notes: [String]), StepFailure>
    }

    public enum StepFailure: Error, Equatable {
        /// Not a Finance Sandbox save of the step's version.
        case unreadable
        case failed(String)
    }

    public struct AppliedStep: Sendable, Equatable {
        public var from: Int
        public var to: Int
        public var description: String
        public var notes: [String]
    }

    public enum Outcome: Sendable, Equatable {
        case current([String: JSONValue])
        case migrated([String: JSONValue], from: Int, steps: [AppliedStep])
        /// Saved by a newer release. Must not be overwritten.
        case newer(version: Int)
        case unrecognized
        /// A step failed on a document that looked valid. Must not be overwritten.
        case failed(from: Int, at: Int, message: String)
    }

    public static let steps: [Step] = [v1ToV2, v2ToV3]

    public static func migrate(_ raw: JSONValue, now: String, steps: [Step] = steps, target: Int = AppDocument.currentSchemaVersion) -> Outcome {
        guard case .object(var doc) = raw, let from = doc["schemaVersion"]?.intValue, from >= 1 else { return .unrecognized }
        if from > target { return .newer(version: from) }
        if from == target { return .current(doc) }
        var applied: [AppliedStep] = []
        while let at = doc["schemaVersion"]?.intValue, at < target {
            guard let step = steps.first(where: { $0.from == at }) else { return .failed(from: from, at: at, message: "No upgrade is available for version \(at) data") }
            switch step.migrate(doc, now) {
            case .failure(.unreadable): return .unrecognized
            case .failure(.failed(let message)): return .failed(from: from, at: at, message: message)
            case .success(let result):
                guard result.doc["schemaVersion"]?.intValue == step.to, step.to > at else {
                    return .failed(from: from, at: at, message: "The version \(at) upgrade did not produce version \(step.to) data")
                }
                applied.append(AppliedStep(from: at, to: step.to, description: step.description, notes: result.notes))
                doc = result.doc
            }
        }
        return .migrated(doc, from: from, steps: applied)
    }

    /// Checks that steps cover every version from 1 to the target exactly once.
    public static func chainIsComplete(_ steps: [Step] = steps, target: Int = AppDocument.currentSchemaVersion) -> Bool {
        for version in 1..<target {
            let matching = steps.filter { $0.from == version }
            if matching.count != 1 || matching[0].to != version + 1 { return false }
        }
        return !steps.contains { $0.from >= target }
    }

    static func isObject(_ value: JSONValue?) -> Bool { value?.objectValue != nil }

    /// 1 → 2: adds `learning.drafts` and backfills card interest and late fees the clock had skipped.
    static let v1ToV2 = Step(from: 1, to: 2, description: "Adds an empty exercise-draft list where missing and posts card interest and late fees the clock had skipped") { doc, now in
        guard doc["schemaVersion"]?.intValue == 1,
              let ledgerJSON = doc["ledger"], isObject(ledgerJSON["accounts"]), ledgerJSON["transactions"]?.arrayValue != nil,
              let today = doc["clock"]?["today"]?.stringValue.flatMap(SimDate.init),
              isObject(doc["budget"]), isObject(doc["learning"]), isObject(doc["settings"]), isObject(doc["profile"]) else {
            return .failure(.unreadable)
        }
        var next = doc
        var notes: [String] = []
        if case .object(var learning) = doc["learning"]!, learning["drafts"] == nil {
            learning["drafts"] = .object([:])
            next["learning"] = .object(learning)
            notes.append("Added an empty list of saved exercise drafts")
        }
        guard var ledger = try? ledgerJSON.decode(as: LedgerState.self) else { return .failure(.failed("The saved ledger could not be read")) }
        let report = Ledger.reconcile(ledger)
        let projectionOnly = !report.ok && report.issues.allSatisfy { $0.kind == .projectionMismatch }
        if projectionOnly { ledger = Ledger.rebuildProjection(ledger) }
        if report.ok || projectionOnly {
            var days = Set<SimDate>()
            for card in ledger.accounts.values where card.scope == .profile && card.kind == .creditCard {
                days.formUnion(CardStatements.chargeDays(ledger, card.id, through: today))
            }
            for day in days.sorted() {
                let result = SimulationClock.postDueCardCharges(ledger, today: day, now: now)
                ledger = result.ledger
                for t in result.posted {
                    let entry = t.entries.first { ledger.accounts[$0.accountId]?.kind == .creditCard }
                    let name = entry.flatMap { ledger.accounts[$0.accountId]?.name } ?? "the card"
                    notes.append("\(t.type == .fee ? "Late fee" : "Interest") of \(MoneyFormat.string(entry?.amount ?? .zero)) posted to \(name), dated \(t.effectiveDate.formatted())")
                }
            }
        } else {
            notes.append("Card charges were not checked because the saved ledger failed its integrity checks")
        }
        guard let ledgerValue = try? JSONValue.from(ledger) else { return .failure(.failed("The upgraded ledger could not be written")) }
        next["ledger"] = ledgerValue
        next["schemaVersion"] = .int(2)
        return .success((next, notes))
    }

    /// 2 → 3: adds `investing` with no orders and the default watchlist.
    static let v2ToV3 = Step(from: 2, to: 3, description: "Adds an empty list of brokerage orders and a starting watchlist for the investing simulator") { doc, _ in
        guard doc["schemaVersion"]?.intValue == 2, let ledger = doc["ledger"], isObject(ledger["accounts"]), ledger["transactions"]?.arrayValue != nil,
              isObject(doc["learning"]?["drafts"]), isObject(doc["clock"]), isObject(doc["profile"]) else {
            return .failure(.unreadable)
        }
        var next = doc
        next["schemaVersion"] = .int(3)
        if let existing = doc["investing"], existing["orders"]?.arrayValue != nil, existing["watchlist"]?.arrayValue != nil {
            return .success((next, []))
        }
        next["investing"] = .object(["orders": .array([]), "watchlist": .array([.string("SBXT"), .string("SBXB")])])
        return .success((next, ["Added the investing simulator (no orders yet)"]))
    }
}
