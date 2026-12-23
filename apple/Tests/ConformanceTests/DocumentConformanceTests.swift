import Foundation
import Testing
@testable import FinanceDomain
@testable import FinancePersistence

@Suite("Saved documents and upgrades match the TypeScript app")
struct DocumentConformance {
    let v: JSONValue
    init() throws { v = try Vectors.load("documents") }

    @Test func versionOneSaveUpgradesIdentically() throws {
        let outcome = DocumentMigrations.migrate(v["v1"]!, now: Vectors.string(v["now"])!)
        guard case .migrated(let doc, let from, let steps) = outcome else {
            Issue.record("expected a migration, got \(outcome)")
            return
        }
        #expect(from == 1)
        #expect(steps.map { [$0.from, $0.to] } == [[1, 2], [2, 3]])
        let expectedSteps = Vectors.list(v["steps"])
        for (got, want) in zip(steps, expectedSteps) {
            #expect(got.notes == Vectors.list(want["notes"]).compactMap(\.stringValue))
            #expect(got.description == Vectors.string(want["description"]))
        }
        #expect(JSONValue.object(doc) == v["migrated"])
    }

    @Test func currentStateRoundTripsWithoutLosingAnything() throws {
        guard case .object(let raw) = v["initialState"]! else { Issue.record("no state"); return }
        let doc = try AppDocument(raw: raw)
        #expect(doc.schemaVersion == AppDocument.currentSchemaVersion)
        #expect(Ledger.reconcile(doc.ledger).ok)
        // Learning is not modelled yet: it must survive untouched. Investing round-trips through its type.
        #expect(doc.learning == raw["learning"])
        #expect(try JSONValue.from(doc.investing) == raw["investing"])
        var edited = doc
        edited.investing = doc.investing
        #expect(JSONValue.object(try edited.jsonObject()) == v["initialState"])
        #expect(JSONValue.object(try doc.jsonObject()) == v["initialState"])
        let reread = try AppDocument(json: doc.encoded())
        #expect(reread == doc)
    }

    @Test func migrationChainIsComplete() {
        #expect(DocumentMigrations.chainIsComplete())
    }
}
