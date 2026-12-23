import Foundation

/// Unsubmitted exercise work, ported from `src/domain/learning/drafts.ts`. A draft holds the
/// learner's plan and where they were in the exercise so they can leave and come back. Drafts
/// never touch the ledger: nothing is simulated or scored until the plan is submitted.
public struct ExerciseDraft: Codable, Sendable, Hashable {
    public enum Plan: Sendable, Hashable {
        case firstPaycheck(FirstPaycheck.Submission)
        case cardPaydown(CardPaydown.Submission)
        case portfolio(PortfolioChallenge.Submission)

        var json: JSONValue {
            get throws {
                switch self {
                case .firstPaycheck(let s): return try JSONValue.from(s)
                case .cardPaydown(let s): return try JSONValue.from(s)
                case .portfolio(let s): return try JSONValue.from(s)
                }
            }
        }
    }

    public var exerciseId: String
    /// Exercise definition version the plan was written against.
    public var exerciseVersion: Int
    public var submission: Plan
    /// Step the learner was on, and the furthest step reached. The screen clamps both on restore.
    public var step: Int
    public var maxStep: Int
    /// When the learner began this attempt; kept so the attempt records its real start.
    public var startedAt: String
    public var savedAt: String
    /// Number of the earlier attempt this draft revises, if it started from "Revise this plan".
    public var basedOnAttempt: Int?

    enum CodingKeys: String, CodingKey { case exerciseId, exerciseVersion, submission, step, maxStep, startedAt, savedAt, basedOnAttempt }

    public init(exerciseId: String, exerciseVersion: Int, submission: Plan, step: Int, maxStep: Int, startedAt: String, savedAt: String, basedOnAttempt: Int?) {
        self.exerciseId = exerciseId; self.exerciseVersion = exerciseVersion; self.submission = submission; self.step = step
        self.maxStep = maxStep; self.startedAt = startedAt; self.savedAt = savedAt; self.basedOnAttempt = basedOnAttempt
    }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        exerciseId = try c.decode(String.self, forKey: .exerciseId)
        exerciseVersion = try c.decode(Int.self, forKey: .exerciseVersion)
        step = try c.decode(Int.self, forKey: .step)
        maxStep = try c.decode(Int.self, forKey: .maxStep)
        startedAt = try c.decode(String.self, forKey: .startedAt)
        savedAt = try c.decode(String.self, forKey: .savedAt)
        basedOnAttempt = try c.decodeIfPresent(Int.self, forKey: .basedOnAttempt)
        switch exerciseId {
        case FirstPaycheck.exerciseId: submission = .firstPaycheck(try c.decode(FirstPaycheck.Submission.self, forKey: .submission))
        case CardPaydown.exerciseId: submission = .cardPaydown(try c.decode(CardPaydown.Submission.self, forKey: .submission))
        case PortfolioChallenge.exerciseId: submission = .portfolio(try c.decode(PortfolioChallenge.Submission.self, forKey: .submission))
        default: throw DecodingError.dataCorruptedError(forKey: .exerciseId, in: c, debugDescription: "This exercise does not save drafts")
        }
    }

    public func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(exerciseId, forKey: .exerciseId); try c.encode(exerciseVersion, forKey: .exerciseVersion)
        try c.encode(try submission.json, forKey: .submission)
        try c.encode(step, forKey: .step); try c.encode(maxStep, forKey: .maxStep)
        try c.encode(startedAt, forKey: .startedAt); try c.encode(savedAt, forKey: .savedAt)
        try c.encodeIfPresent(basedOnAttempt, forKey: .basedOnAttempt)
    }
}

public enum Drafts {
    /// Generous bound on step positions; exercises have far fewer steps.
    public static let maxStep = 20

    /// Exercises that accept drafts, in the order they appear in the curriculum.
    public static let draftable = [FirstPaycheck.exerciseId, CardPaydown.exerciseId, PortfolioChallenge.exerciseId]

    static func version(_ exerciseId: String) -> Int? {
        switch exerciseId {
        case FirstPaycheck.exerciseId: FirstPaycheck.version
        case CardPaydown.exerciseId: CardPaydown.version
        case PortfolioChallenge.exerciseId: PortfolioChallenge.version
        default: nil
        }
    }

    static func validate(_ exerciseId: String, _ submission: JSONValue?) -> DomainResult<ExerciseDraft.Plan> {
        switch exerciseId {
        case FirstPaycheck.exerciseId: FirstPaycheck.validate(submission).map { .firstPaycheck($0) }
        case CardPaydown.exerciseId: CardPaydown.validate(submission).map { .cardPaydown($0) }
        default: PortfolioChallenge.validate(submission, draft: true).map { .portfolio($0) }
        }
    }

    static func isStep(_ v: JSONValue?) -> Int? {
        guard let n = ExerciseRules.integer(v), (0...maxStep).contains(n) else { return nil }
        return n
    }

    /// A timestamp the app could have written. The TypeScript engine accepts anything `Date.parse`
    /// reads; the Swift port accepts ISO 8601 dates and date-times, which is every timestamp either
    /// app writes.
    public static func isTimestamp(_ v: JSONValue?) -> Bool {
        guard case .string(let s)? = v, s.utf16.count <= 40 else { return false }
        let pattern = #"^(\d{4})-(\d{2})-(\d{2})(T(\d{2}):(\d{2})(:(\d{2})(\.\d{1,9})?)?(Z|[+-]\d{2}:\d{2})?)?$"#
        guard let match = s.range(of: pattern, options: .regularExpression), match == s.startIndex..<s.endIndex else { return false }
        let parts = s.split(whereSeparator: { !$0.isNumber }).compactMap { Int($0) }
        guard parts.count >= 3, (1...12).contains(parts[1]), (1...31).contains(parts[2]) else { return false }
        if parts.count >= 5 { guard parts[3] <= 24, parts[4] <= 59 else { return false } }
        if parts.count >= 6, s.contains("T"), s.split(separator: "T")[1].split(separator: ":").count >= 3 { guard parts[5] <= 59 else { return false } }
        return true
    }

    /// Validates draft input from the exercise screen and returns the draft to store.
    /// `input` holds submission, step, maxStep, startedAt and optionally basedOnAttempt.
    public static func build(_ exerciseId: String, _ input: JSONValue, savedAt: String) -> DomainResult<ExerciseDraft> {
        guard let version = version(exerciseId) else { return fail(.notFound, "This exercise does not save drafts") }
        guard let step = isStep(input["step"]), let maxStep = isStep(input["maxStep"]), step <= maxStep else { return fail(.validation, "The exercise step is invalid", field: "step") }
        guard isTimestamp(input["startedAt"]), let startedAt = input["startedAt"]?.stringValue else { return fail(.validation, "The attempt start time is invalid", field: "startedAt") }
        var basedOn: Int?
        if let raw = input["basedOnAttempt"] {
            guard let n = ExerciseRules.integer(raw), n >= 1 else { return fail(.validation, "The revised attempt number is invalid", field: "basedOnAttempt") }
            basedOn = n
        }
        return validate(exerciseId, input["submission"]).map {
            ExerciseDraft(exerciseId: exerciseId, exerciseVersion: version, submission: $0, step: step, maxStep: maxStep, startedAt: startedAt, savedAt: savedAt, basedOnAttempt: basedOn)
        }
    }

    /// The same, from typed values (the native screens).
    public static func build(_ plan: ExerciseDraft.Plan, step: Int, maxStep: Int, startedAt: String, basedOnAttempt: Int?, savedAt: String) -> DomainResult<ExerciseDraft> {
        let exerciseId: String
        switch plan {
        case .firstPaycheck: exerciseId = FirstPaycheck.exerciseId
        case .cardPaydown: exerciseId = CardPaydown.exerciseId
        case .portfolio: exerciseId = PortfolioChallenge.exerciseId
        }
        guard let submission = try? plan.json else { return fail(.validation, "The plan is missing or unreadable") }
        var input: [String: JSONValue] = ["submission": submission, "step": .int(step), "maxStep": .int(maxStep), "startedAt": .string(startedAt)]
        if let basedOnAttempt { input["basedOnAttempt"] = .int(basedOnAttempt) }
        return build(exerciseId, .object(input), savedAt: savedAt)
    }

    /// True when two drafts hold the same work (ignoring when they were saved).
    public static func sameContent(_ a: ExerciseDraft, _ b: ExerciseDraft) -> Bool {
        var a = a, b = b
        a.savedAt = ""; b.savedAt = ""
        return a == b
    }

    /// Re-checks stored drafts when saved data is loaded. Drafts written for an older exercise
    /// version, or that no longer pass validation, are dropped: a plan built against different
    /// rules would be scored unfairly. `dropped` lists exercise ids in curriculum order, then any
    /// unknown ids alphabetically (the TypeScript engine lists them in stored order).
    public static func sanitize(_ stored: JSONValue?) -> (drafts: [String: ExerciseDraft], dropped: [String]) {
        guard case .object(let o)? = stored else { return ([:], []) }
        var drafts: [String: ExerciseDraft] = [:]
        var dropped: [String] = []
        let keys = draftable.filter { o[$0] != nil } + o.keys.filter { !draftable.contains($0) }.sorted()
        for exerciseId in keys {
            let value = o[exerciseId]!
            guard let version = version(exerciseId), case .object = value, value["exerciseVersion"] == .int(version), isTimestamp(value["savedAt"]), let savedAt = value["savedAt"]?.stringValue else {
                dropped.append(exerciseId)
                continue
            }
            var input: [String: JSONValue] = [:]
            for key in ["submission", "step", "maxStep", "startedAt", "basedOnAttempt"] { input[key] = value[key] }
            switch build(exerciseId, .object(input), savedAt: savedAt) {
            case .success(let d): drafts[exerciseId] = d
            case .failure: dropped.append(exerciseId)
            }
        }
        return (drafts, dropped)
    }
}
