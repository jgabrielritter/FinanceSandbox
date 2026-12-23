import Foundation

/// The learner's recorded lesson progress, exercise attempts, milestones and drafts.
/// Mirrors `LearningState` in `src/domain/learning/progress.ts`, as stored in the save
/// document's `learning` key.
///
/// Attempts keep the exact JSON they were saved with, so loading and saving a document
/// never rewrites a past attempt, even one written by an older version of the engine.
/// Keys this version does not know are carried through unchanged.
public struct LearningState: Codable, Sendable, Hashable {
    public var lessons: [String: LessonProgress]
    public var attempts: [ExerciseAttempt]
    /// One-time learner events used for achievements, e.g. "viewed-ledger-entries", with when they happened.
    public var milestones: [String: String]
    /// Unsubmitted exercise work by exercise id.
    public var drafts: [String: ExerciseDraft]
    /// Keys this version does not model, kept as read.
    public var unknown: [String: JSONValue] = [:]
    /// Drafts found invalid or out of date when this state was read. Not saved.
    public var droppedDrafts: [String] = []

    public init(lessons: [String: LessonProgress] = [:], attempts: [ExerciseAttempt] = [], milestones: [String: String] = [:], drafts: [String: ExerciseDraft] = [:]) {
        self.lessons = lessons; self.attempts = attempts; self.milestones = milestones; self.drafts = drafts
    }

    public static let empty = LearningState()

    enum Keys: String, CodingKey, CaseIterable { case lessons, attempts, milestones, drafts }

    public init(from decoder: Decoder) throws {
        let raw = try JSONValue(from: decoder)
        guard case .object(var o) = raw else { throw DecodingError.dataCorrupted(.init(codingPath: decoder.codingPath, debugDescription: "Learning progress is not an object")) }
        lessons = try o["lessons"].map { try $0.decode(as: [String: LessonProgress].self) } ?? [:]
        attempts = try o["attempts"].map { try $0.decode(as: [ExerciseAttempt].self) } ?? []
        milestones = try o["milestones"].map { try $0.decode(as: [String: String].self) } ?? [:]
        // Drafts are re-checked on load, as the TypeScript engine does; the learning operations
        // record an audit event for each one dropped (`droppedDrafts`).
        let sanitized = Drafts.sanitize(o["drafts"])
        drafts = sanitized.drafts
        droppedDrafts = sanitized.dropped
        for key in Keys.allCases { o[key.rawValue] = nil }
        unknown = o
    }

    public func encode(to encoder: Encoder) throws {
        var o = unknown
        o["lessons"] = try JSONValue.from(lessons)
        o["attempts"] = try JSONValue.from(attempts)
        o["milestones"] = try JSONValue.from(milestones)
        o["drafts"] = try JSONValue.from(drafts)
        try JSONValue.object(o).encode(to: encoder)
    }

    public func attempts(for exerciseId: String) -> [ExerciseAttempt] { attempts.filter { $0.exerciseId == exerciseId } }
    public func isCompleted(_ lessonId: String) -> Bool { lessons[lessonId]?.status == .completed }
}

public struct LessonProgress: Codable, Sendable, Hashable {
    public enum Status: String, Codable, Sendable { case inProgress = "in_progress", completed }
    public var status: Status
    public var startedAt: String
    public var completedAt: String?
    public var checkAnswer: String?
    public var checkCorrect: Bool?

    public init(status: Status, startedAt: String, completedAt: String? = nil, checkAnswer: String? = nil, checkCorrect: Bool? = nil) {
        self.status = status; self.startedAt = startedAt; self.completedAt = completedAt; self.checkAnswer = checkAnswer; self.checkCorrect = checkCorrect
    }
}

/// A submitted, evaluated exercise attempt.
public struct ExerciseAttempt: Codable, Sendable, Hashable, Identifiable {
    /// The parts of any evaluation that progress and comparison screens read.
    public struct Summary: Codable, Sendable, Hashable {
        public var score: Int
        public var maxScore: Int
        public var level: MasteryLevel
        public var passed: Bool
        public var headline: String?
        public var criteria: [CriterionResult]
        public var reasoning: [ReasoningResult]
    }

    /// The full typed record, when this version can read it.
    public enum Detail: Sendable, Hashable {
        case firstPaycheck(FirstPaycheck.Submission, FirstPaycheck.Evaluation, FirstPaycheck.Outcome)
        case cardPaydown(CardPaydown.Submission, CardPaydown.Evaluation, CardPaydown.Outcome)
        case portfolio(PortfolioChallenge.Submission, PortfolioChallenge.Evaluation, PortfolioChallenge.Outcome)
    }

    public var id: String
    public var exerciseId: String
    public var exerciseVersion: Int
    /// 1-based, counted per exercise.
    public var number: Int
    public var challengeId: String
    public var startedAt: String
    public var submittedAt: String
    public var evaluation: Summary
    public var detail: Detail?
    /// The attempt exactly as stored.
    public let raw: JSONValue

    struct Header: Decodable { var id: String; var exerciseId: String; var exerciseVersion: Int; var number: Int; var challengeId: String; var startedAt: String; var submittedAt: String; var evaluation: Summary }

    public init(from decoder: Decoder) throws {
        raw = try JSONValue(from: decoder)
        let h = try raw.decode(as: Header.self)
        id = h.id; exerciseId = h.exerciseId; exerciseVersion = h.exerciseVersion; number = h.number
        challengeId = h.challengeId; startedAt = h.startedAt; submittedAt = h.submittedAt; evaluation = h.evaluation
        detail = Self.readDetail(raw, exerciseId: h.exerciseId)
    }

    public func encode(to encoder: Encoder) throws { try raw.encode(to: encoder) }

    /// A new attempt, recorded by the learning operations.
    public init(id: String, exerciseId: String, exerciseVersion: Int, number: Int, challengeId: String, startedAt: String, submittedAt: String, submission: JSONValue, evaluation: JSONValue, outcome: JSONValue) throws {
        let raw = JSONValue.object([
            "id": .string(id), "exerciseId": .string(exerciseId), "exerciseVersion": .int(exerciseVersion), "number": .int(number),
            "challengeId": .string(challengeId), "startedAt": .string(startedAt), "submittedAt": .string(submittedAt),
            "submission": submission, "evaluation": evaluation, "outcome": outcome,
        ])
        let decoded = try raw.decode(as: ExerciseAttempt.self)
        self = decoded
    }

    static func readDetail(_ raw: JSONValue, exerciseId: String) -> Detail? {
        guard let s = raw["submission"], let e = raw["evaluation"], let o = raw["outcome"] else { return nil }
        switch exerciseId {
        case FirstPaycheck.exerciseId:
            guard let s = try? s.decode(as: FirstPaycheck.Submission.self), let e = try? e.decode(as: FirstPaycheck.Evaluation.self), let o = try? o.decode(as: FirstPaycheck.Outcome.self) else { return nil }
            return .firstPaycheck(s, e, o)
        case CardPaydown.exerciseId:
            guard let s = try? s.decode(as: CardPaydown.Submission.self), let e = try? e.decode(as: CardPaydown.Evaluation.self), let o = try? o.decode(as: CardPaydown.Outcome.self) else { return nil }
            return .cardPaydown(s, e, o)
        case PortfolioChallenge.exerciseId:
            guard let s = try? s.decode(as: PortfolioChallenge.Submission.self), let e = try? e.decode(as: PortfolioChallenge.Evaluation.self), let o = try? o.decode(as: PortfolioChallenge.Outcome.self) else { return nil }
            return .portfolio(s, e, o)
        default: return nil
        }
    }

    public static func == (a: ExerciseAttempt, b: ExerciseAttempt) -> Bool { a.raw == b.raw }
    public func hash(into h: inout Hasher) { h.combine(raw) }
}
