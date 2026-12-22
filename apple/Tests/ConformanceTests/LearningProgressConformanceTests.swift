import Foundation
import Testing
@testable import FinanceDomain

@Suite("Learning progress matches the TypeScript engine")
struct LearningProgressConformance {
    let v: JSONValue
    init() throws { v = try Vectors.load("learning-progress") }

    func check(_ got: JSONValue, _ want: JSONValue?, _ label: String) {
        let d = ExerciseVectors.diff(got, want)
        #expect(d == nil, "\(label): \(d ?? "")")
    }

    @Test func everyStateProjectsTheSame() throws {
        for entry in Vectors.list(v["states"]) {
            let name = Vectors.string(entry["name"])!
            let state = try entry["state"]!.decode(as: LearningState.self)
            #expect(state.droppedDrafts.isEmpty, "\(name)")
            // Reading and writing the state leaves it exactly as stored.
            check(try Vectors.json(state), entry["state"], "\(name) round trip")
            check(try Vectors.json(LearningProgress.skillMastery(state, hasLedger: entry["withLedger"] == .bool(true))), entry["mastery"], "\(name) mastery")
            check(try Vectors.json(LearningProgress.achievements(state)), entry["achievements"], "\(name) achievements")
            check(try Vectors.json(LearningProgress.divisions(state)), entry["divisions"], "\(name) divisions")
            #expect(LearningProgress.completedLessonCount(state) == Vectors.int(entry["completed"]), "\(name)")
            for r in Vectors.list(entry["recommendations"]) {
                let context = LearningProgress.RecommendationContext(hasBudgetThisMonth: r["context"]?["hasBudgetThisMonth"] == .bool(true), focus: r["context"]?["focus"]?.stringValue)
                check(try Vectors.json(LearningProgress.recommendations(state, context)), r["items"], "\(name) recommendations \(String(describing: r["context"]))")
            }
            // Every attempt in the vectors is readable as its full typed record.
            #expect(state.attempts.allSatisfy { $0.detail != nil }, "\(name)")
        }
    }

    @Test func unknownKeysSurvive() throws {
        let raw: JSONValue = .object(["lessons": .object([:]), "attempts": .array([]), "milestones": .object([:]), "drafts": .object([:]), "futureFeature": .object(["x": .int(1)])])
        let state = try raw.decode(as: LearningState.self)
        #expect(try Vectors.json(state) == raw)
    }
}

@Suite("Exercise drafts match the TypeScript engine")
struct DraftConformance {
    let v: JSONValue
    init() throws { v = try Vectors.load("drafts") }

    @Test func build() throws {
        let savedAt = Vectors.string(v["savedAt"])!
        for b in Vectors.list(v["builds"]) {
            let got = try ExerciseVectors.result(Drafts.build(Vectors.string(b["exerciseId"])!, b["input"]!, savedAt: savedAt))
            let d = ExerciseVectors.diff(got, b["result"])
            #expect(d == nil, "\(d ?? "")")
        }
    }

    @Test func sanitize() throws {
        for c in Vectors.list(v["sanitize"]) {
            let r = Drafts.sanitize(c["stored"])
            let got: JSONValue = .object(["drafts": try Vectors.json(r.drafts), "dropped": .array(r.dropped.map { .string($0) })])
            let d = ExerciseVectors.diff(got, c["result"])
            #expect(d == nil, "\(d ?? "")")
        }
    }

    @Test func sameContentIgnoresSaveTime() throws {
        let built = try Drafts.build(.portfolio(PortfolioChallenge.emptySubmission()), step: 0, maxStep: 1, startedAt: "2026-12-14T11:00:00.000Z", basedOnAttempt: nil, savedAt: "2026-12-14T11:01:00.000Z").get()
        var later = built
        later.savedAt = "2026-12-14T12:00:00.000Z"
        #expect(Drafts.sameContent(built, later))
        later.step = 1
        #expect(!Drafts.sameContent(built, later))
        // The learner may stand on the furthest step reached, and no further.
        #expect((try? Drafts.build(.portfolio(PortfolioChallenge.emptySubmission()), step: 2, maxStep: 2, startedAt: "2026-12-14", basedOnAttempt: 1, savedAt: "x").get()) != nil)
        #expect((try? Drafts.build(.portfolio(PortfolioChallenge.emptySubmission()), step: 21, maxStep: 21, startedAt: "2026-12-14", basedOnAttempt: 1, savedAt: "x").get()) == nil)
    }

    @Test func timestamps() {
        for good in ["2026-12-14", "2026-12-14T11:00:00.000Z", "2026-12-14T11:00Z", "2026-12-14T11:00:00+02:00"] { #expect(Drafts.isTimestamp(.string(good)), "\(good)") }
        for bad in ["yesterday", "not a date", "2026-13-01", "", "2026-12-14T25:00:00Z"] { #expect(!Drafts.isTimestamp(.string(bad)), "\(bad)") }
    }
}
