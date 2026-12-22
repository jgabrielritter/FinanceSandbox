import Foundation
import Testing
@testable import FinanceDomain

/// The three exercises against vectors from `src/domain/testing/learningVectors.test.ts`:
/// validation, plan summaries, the simulated ledgers, outcomes and the full evaluation text.
enum ExerciseVectors {
    /// A TypeScript `Result` as JSON.
    static func result<T: Encodable>(_ r: DomainResult<T>) throws -> JSONValue {
        switch r {
        case .success(let value): return .object(["ok": .bool(true), "value": try Vectors.json(value)])
        case .failure(let e):
            var error: [String: JSONValue] = ["code": .string(e.code.rawValue), "message": .string(e.message)]
            if let field = e.field { error["field"] = .string(field) }
            return .object(["ok": .bool(false), "error": .object(error)])
        }
    }

    /// Points at the first differing path, so a failure is readable.
    static func diff(_ a: JSONValue?, _ b: JSONValue?, _ path: String = "$") -> String? {
        switch (a, b) {
        case (.object(let x)?, .object(let y)?):
            for key in Set(x.keys).union(y.keys).sorted() { if let d = diff(x[key], y[key], "\(path).\(key)") { return d } }
            return nil
        case (.array(let x)?, .array(let y)?):
            if x.count != y.count { return "\(path): \(x.count) items vs \(y.count)" }
            for i in x.indices { if let d = diff(x[i], y[i], "\(path)[\(i)]") { return d } }
            return nil
        default:
            return a == b ? nil : "\(path): swift \(String(describing: a)) vs ts \(String(describing: b))"
        }
    }
}

@Suite("First Paycheck matches the TypeScript engine")
struct FirstPaycheckConformance {
    let v: JSONValue
    init() throws { v = try Vectors.load("first-paycheck") }

    @Test func validation() throws {
        for c in Vectors.list(v["validation"]) {
            let got = try ExerciseVectors.result(FirstPaycheck.validate(c["input"]))
            #expect(ExerciseVectors.diff(got, c["result"]) == nil, "\(ExerciseVectors.diff(got, c["result"]) ?? "")")
        }
    }

    @Test func plans() throws {
        let now = Vectors.string(v["now"])!
        for plan in Vectors.list(v["plans"]) {
            let name = Vectors.string(plan["name"])!
            let s = try FirstPaycheck.validate(plan["submission"]).get()
            #expect(ExerciseVectors.diff(try Vectors.json(s), plan["submission"]) == nil, "\(name)")
            let summary = try Vectors.json(FirstPaycheck.summarize(s))
            #expect(ExerciseVectors.diff(summary, plan["summary"]) == nil, "\(name) summary: \(ExerciseVectors.diff(summary, plan["summary"]) ?? "")")
            let ledger = try #require(ExerciseRules.scratchLedger(SimDate("2026-12-01")))
            let r = try FirstPaycheck.simulate(ledger, s, challengeId: Vectors.string(plan["challengeId"])!, recordedAt: now).get()
            for (label, got, want) in [
                ("outcome", try Vectors.json(r.outcome), plan["outcome"]),
                ("ledger", try Vectors.json(r.ledger), plan["ledger"]),
                ("evaluation", try Vectors.json(FirstPaycheck.evaluate(s, r.outcome)), plan["evaluation"]),
                ("evaluationWithoutOutcome", try Vectors.json(FirstPaycheck.evaluate(s, nil)), plan["evaluationWithoutOutcome"]),
            ] {
                let d = ExerciseVectors.diff(got, want)
                #expect(d == nil, "\(name) \(label): \(d ?? "")")
            }
        }
    }
}

@Suite("Card Paydown matches the TypeScript engine")
struct CardPaydownConformance {
    let v: JSONValue
    init() throws { v = try Vectors.load("card-paydown") }

    @Test func validation() throws {
        for c in Vectors.list(v["validation"]) {
            let got = try ExerciseVectors.result(CardPaydown.validate(c["input"]))
            #expect(ExerciseVectors.diff(got, c["result"]) == nil, "\(ExerciseVectors.diff(got, c["result"]) ?? "")")
        }
    }

    @Test func baselineAndPlans() throws {
        let baseline = try #require(CardPaydown.minimumOnlyBaseline())
        let bd = ExerciseVectors.diff(try Vectors.json(baseline), v["baseline"])
        #expect(bd == nil, "baseline: \(bd ?? "")")
        let now = Vectors.string(v["now"])!
        for plan in Vectors.list(v["plans"]) {
            let name = Vectors.string(plan["name"])!
            let s = try CardPaydown.validate(plan["submission"]).get()
            let ledger = try #require(ExerciseRules.scratchLedger(CardPaydown.definition.startDate))
            let r = try CardPaydown.simulate(ledger, s, challengeId: Vectors.string(plan["challengeId"])!, recordedAt: now).get()
            for (label, got, want) in [
                ("submission", try Vectors.json(s), plan["submission"]),
                ("outcome", try Vectors.json(r.outcome), plan["outcome"]),
                ("ledger", try Vectors.json(r.ledger), plan["ledger"]),
                ("evaluation", try Vectors.json(CardPaydown.evaluate(s, r.outcome)), plan["evaluation"]),
                ("preview", try Vectors.json(CardPaydown.preview(s)), plan["preview"]),
            ] {
                let d = ExerciseVectors.diff(got, want)
                #expect(d == nil, "\(name) \(label): \(d ?? "")")
            }
        }
    }
}

@Suite("Portfolio exercise matches the TypeScript engine")
struct PortfolioConformance {
    let v: JSONValue
    init() throws { v = try Vectors.load("portfolio-challenge") }

    static func mixJSON(_ m: PortfolioChallenge.Mix) -> JSONValue {
        var o: [String: JSONValue] = [
            "allocated": .int(m.allocated.rawValue), "uninvested": .int(m.uninvested.rawValue),
            "stockShareBps": .int(m.stockShareBps), "bondShareBps": .int(m.bondShareBps), "cashShareBps": .int(m.cashShareBps),
            "slices": .array(m.slices.map { .object(["key": .string($0.key), "label": .string($0.label), "value": .int($0.value.rawValue), "weightBps": .int($0.weightBps)]) }),
            "meaningfulClasses": .array(m.meaningfulClasses.map { .string($0.rawValue) }),
            "weightedExpenseRatioBps": .int(m.weightedExpenseRatioBps),
        ]
        if let l = m.largestStock { o["largestStock"] = .object(["instrumentId": .string(l.instrument.id), "weightBps": .int(l.weightBps)]) }
        return .object(o)
    }

    @Test func validation() throws {
        for c in Vectors.list(v["validation"]) {
            let got = try ExerciseVectors.result(PortfolioChallenge.validate(c["input"], draft: c["draft"] == .bool(true)))
            #expect(ExerciseVectors.diff(got, c["result"]) == nil, "\(ExerciseVectors.diff(got, c["result"]) ?? "")")
        }
    }

    @Test func percentFormatting() {
        for c in Vectors.list(v["percents"]) {
            let bps = Vectors.int(c["bps"])
            #expect(MoneyMath.formatRate(bps, digits: 0) == Vectors.string(c["d0"]), "\(c)")
            #expect(MoneyMath.formatRate(bps, digits: 1) == Vectors.string(c["d1"]), "\(c)")
            #expect(MoneyMath.formatRate(bps, digits: 2) == Vectors.string(c["d2"]), "\(c)")
        }
    }

    @Test func plans() throws {
        let now = Vectors.string(v["now"])!
        for plan in Vectors.list(v["plans"]) {
            let name = Vectors.string(plan["name"])!
            let s = try PortfolioChallenge.validate(plan["submission"]).get()
            var wantMix = plan["mix"]!
            if case .object(var o) = wantMix, case .object(let l)? = o["largestStock"], case .object(let instrument)? = l["instrument"] {
                o["largestStock"] = .object(["instrumentId": instrument["id"]!, "weightBps": l["weightBps"]!])
                wantMix = .object(o)
            }
            let ledger = try #require(ExerciseRules.scratchLedger(PortfolioChallenge.definition.startDate))
            let r = try PortfolioChallenge.simulate(ledger, s, challengeId: Vectors.string(plan["challengeId"])!, recordedAt: now).get()
            for (label, got, want) in [
                ("submission", try Vectors.json(s), plan["submission"]),
                ("mix", Self.mixJSON(PortfolioChallenge.mix(s)), wantMix),
                ("outcome", try Vectors.json(r.outcome), plan["outcome"]),
                ("ledger", try Vectors.json(r.ledger), plan["ledger"]),
                ("evaluation", try Vectors.json(PortfolioChallenge.evaluate(s, r.outcome)), plan["evaluation"]),
                ("comparison", try Vectors.json(PortfolioChallenge.compareDropResponses(s)), plan["comparison"]),
                ("preview", try Vectors.json(PortfolioChallenge.preview(s)), plan["preview"]),
            ] {
                let d = ExerciseVectors.diff(got, want)
                #expect(d == nil, "\(name) \(label): \(d ?? "")")
            }
        }
    }
}

@Suite("Learning catalogue")
struct LearningCatalogTests {
    @Test func decodesEveryLessonAndExercise() {
        let c = LearningCatalog.standard
        #expect(c.lessons.count == 15)
        #expect(!c.divisions.isEmpty)
        #expect(FirstPaycheck.definition.id == FirstPaycheck.exerciseId)
        #expect(CardPaydown.definition.id == CardPaydown.exerciseId)
        #expect(PortfolioChallenge.definition.id == PortfolioChallenge.exerciseId)
        #expect(PortfolioChallenge.definition.instruments.map(\.instrumentId) == PortfolioChallenge.instrumentIds)
    }
}
