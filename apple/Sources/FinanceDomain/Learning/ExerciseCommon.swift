import Foundation

/// Result types shared by every exercise's evaluation (`src/domain/learning/exercises/mastery.ts`).
public enum MasteryLevel: String, Codable, Sendable, CaseIterable {
    case notYet = "not_yet", developing, proficient, mastered

    public var label: String {
        switch self {
        case .notYet: return "Not yet demonstrated"
        case .developing: return "Developing"
        case .proficient: return "Proficient"
        case .mastered: return "Mastered"
        }
    }

    /// The score bands every exercise uses.
    static func forScore(_ score: Int) -> MasteryLevel {
        score >= 92 ? .mastered : score >= 80 ? .proficient : score >= 60 ? .developing : .notYet
    }
}

public struct CriterionResult: Codable, Sendable, Hashable, Identifiable {
    public enum Verdict: String, Codable, Sendable { case strong, partial, needsWork = "needs_work" }
    public var id: String
    public var label: String
    public var skill: String
    public var score: Int
    public var max: Int
    public var verdict: Verdict
    public var feedback: [String]

    init(_ id: String, _ label: String, skill: String, score: Int, max: Int, feedback: [String]) {
        self.id = id
        self.label = label
        self.skill = skill
        self.score = score
        self.max = max
        self.verdict = Self.verdict(score, max)
        self.feedback = feedback
    }

    static func verdict(_ score: Int, _ max: Int) -> Verdict {
        Double(score) >= Double(max) * 0.85 ? .strong : Double(score) >= Double(max) * 0.4 ? .partial : .needsWork
    }
}

public struct ReasoningResult: Codable, Sendable, Hashable {
    public var questionId: String
    public var selected: String?
    public var correct: Bool
    public var feedback: String
}

enum ExerciseRules {
    /// Scores each reasoning question from the learner's answers.
    static func reasoning(_ questions: [ReasoningQuestion], _ answers: [String: String]) -> [ReasoningResult] {
        questions.map { q in
            let selected = answers[q.id].flatMap { $0.isEmpty ? nil : $0 }
            let option = q.options.first { $0.id == answers[q.id] }
            return ReasoningResult(questionId: q.id, selected: selected, correct: option?.correct ?? false, feedback: option?.feedback ?? "Not answered.")
        }
    }

    /// The criterion with the lowest score ratio (first on ties, as the TS stable sort).
    static func weakest(_ criteria: [CriterionResult]) -> CriterionResult {
        JS.stableSorted(criteria) { (a: CriterionResult, b: CriterionResult) -> Bool in
            let left: Double = Double(a.score) / Double(a.max)
            let right: Double = Double(b.score) / Double(b.max)
            return left < right
        }[0]
    }

    /// An empty ledger with only the system accounts: a scratch space for previews and comparisons.
    static func scratchLedger(_ openedOn: SimDate) -> LedgerState? {
        var ledger = LedgerState()
        for account in SystemAccounts.all(openedOn: openedOn) {
            guard case .success(let next) = Ledger.openAccount(ledger, account) else { return nil }
            ledger = next
        }
        return ledger
    }

    static func challengeAccount(_ challengeId: String, _ suffix: String, _ name: String, _ kind: AccountKind, openedOn: SimDate, terms: AccountTerms? = nil, parent: AccountId? = nil, institution: String = "Sandbox Bank (challenge)") -> Account {
        Account(id: "\(challengeId):\(suffix)", name: name, kind: kind, scope: .challenge, openedOn: openedOn, challengeId: challengeId, institution: institution, terms: terms, parentAccountId: parent)
    }

    /// `trim()` in JavaScript: whitespace and line terminators at both ends.
    static func trimmedLength(_ text: String) -> Int { text.trimmingCharacters(in: .whitespacesAndNewlines).utf16.count }

    /// Reasoning answers checked against the listed questions and options.
    static func answers(_ input: JSONValue?, questions: [String: [String]]) -> DomainResult<[String: String]> {
        guard case .object(let raw)? = input else { return fail(.validation, "Reasoning answers are unreadable", field: "answers") }
        var answers: [String: String] = [:]
        for key in raw.keys.sorted() {
            guard let options = questions[key] else { return fail(.validation, "An answer refers to an unknown question", field: "answers") }
            guard case .string(let option)? = raw[key], options.contains(option) else { return fail(.validation, "An answer is not one of the listed options", field: key) }
            answers[key] = option
        }
        return .success(answers)
    }

    /// A JSON number that is a whole number (`Number.isInteger`).
    static func integer(_ value: JSONValue?) -> Int? {
        if case .int(let v)? = value { return v }
        return nil
    }
}

/// Posts the commands of one exercise attempt into its isolated challenge accounts.
struct ChallengePoster {
    var ledger: LedgerState
    let challengeId: String
    let recordedAt: String
    private var sequence = 0

    init(ledger: LedgerState, challengeId: String, recordedAt: String) {
        self.ledger = ledger
        self.challengeId = challengeId
        self.recordedAt = recordedAt
    }

    mutating func post(_ action: FinancialCommand.Action, _ date: SimDate, description: String?, key: String? = nil) -> DomainResult<TransactionId> {
        sequence += 1
        let source = TransactionSource(.exercise, challengeId: challengeId, attemptId: challengeId)
        let command = FinancialCommand(action, idempotencyKey: key ?? "\(challengeId):\(sequence)", source: source, date: date, description: description)
        switch TransactionProcessor.process(ledger, command, PostingContext(recordedAt: recordedAt, today: date)) {
        case .failure(let error): return .failure(error)
        case .success(let outcome):
            ledger = outcome.ledger
            return .success(outcome.transaction.id)
        }
    }

    func balance(_ id: AccountId) -> AccountBalance? { Ledger.balance(ledger, id) }
    func posted(_ id: AccountId) -> Cents { balance(id)?.posted ?? .zero }
    func available(_ id: AccountId) -> Cents { balance(id)?.available ?? .zero }

    mutating func open(_ accounts: [Account]) -> DomainResult<Void> {
        for account in accounts {
            if ledger.accounts[account.id] != nil { return fail(.invalidState, "This attempt has already been simulated") }
            switch Ledger.openAccount(ledger, account) {
            case .failure(let e): return .failure(e)
            case .success(let next): ledger = next
            }
        }
        return .success(())
    }
}
