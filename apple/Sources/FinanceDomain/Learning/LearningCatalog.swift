import Foundation

/// The curriculum, lesson text, knowledge checks, explanations, focus options and exercise
/// definitions. This is content, generated from the TypeScript sources by
/// `src/domain/learning/../testing/learningVectors.test.ts` into `Resources/LearningCatalog.json`,
/// so there is one copy to edit. The rules that use it are ported to Swift in this folder.
public struct LearningCatalog: Decodable, Sendable {
    public var divisions: [Division]
    public var lessons: [Lesson]
    public var content: [String: LessonContent]
    public var explanations: [String: Explanation]
    public var focusOptions: [FocusOption]
    public var skills: [Skill]
    public var masteryLabels: [String: String]
    public var assetClassLabels: [String: String]
    public var exercises: Exercises

    public struct Exercises: Decodable, Sendable {
        public var firstPaycheck: FirstPaycheck.Definition
        public var cardPaydown: CardPaydown.Definition
        public var portfolio: PortfolioChallenge.Definition
        public var dropResponseLabels: [String: String]
    }

    /// The catalogue bundled with the app.
    public static let standard: LearningCatalog = {
        guard let url = Bundle.module.url(forResource: "LearningCatalog", withExtension: "json"),
              let data = try? Data(contentsOf: url),
              let catalog = try? JSONDecoder().decode(LearningCatalog.self, from: data) else {
            preconditionFailure("LearningCatalog.json is missing or unreadable; regenerate it from the TypeScript sources")
        }
        return catalog
    }()

    public func lesson(_ id: String) -> Lesson? { lessons.first { $0.id == id } }
    public var modules: [LearningModule] { divisions.flatMap(\.modules) }
    public func module(_ id: String) -> LearningModule? { modules.first { $0.id == id } }
    public func division(_ id: String) -> Division? { divisions.first { $0.id == id } }
    public func lessons(inModule id: String) -> [Lesson] { (module(id)?.lessonIds ?? []).compactMap { lesson($0) } }
    public func focus(_ id: String?) -> FocusOption? { id.flatMap { id in focusOptions.first { $0.id == id } } }
    public func skill(_ id: String) -> Skill? { skills.first { $0.id == id } }
}

// MARK: - Catalogue types (shapes match src/domain/learning/types.ts)

public struct Division: Decodable, Sendable, Identifiable, Hashable {
    public var id: String
    public var title: String
    public var description: String
    public var environment: String
    public var status: String
    public var plannedPhase: Int
    public var modules: [LearningModule]
}

public struct LearningModule: Decodable, Sendable, Identifiable, Hashable {
    public var id: String
    public var divisionId: String
    public var title: String
    public var summary: String
    public var level: String
    public var status: String
    public var lessonIds: [String]
    public var exerciseId: String?
    public var plannedPhase: Int?
    public var topics: [String]?
    public var isAvailable: Bool { status == "available" }
}

public struct PracticeLink: Decodable, Sendable, Hashable {
    public var label: String
    public var to: String
    public var description: String
}

public struct Lesson: Decodable, Sendable, Identifiable, Hashable {
    public var id: String
    public var moduleId: String
    public var title: String
    public var summary: String
    public var objectives: [String]
    public var prerequisites: [String]
    public var estimatedMinutes: Int
    public var checkSkill: String?
    public var practice: PracticeLink?
}

public struct KnowledgeCheckOption: Codable, Sendable, Identifiable, Hashable {
    public var id: String
    public var label: String
    public var correct: Bool
    public var feedback: String
}

public struct KnowledgeCheck: Decodable, Sendable, Hashable {
    public var question: String
    public var options: [KnowledgeCheckOption]
}

public enum LessonBlock: Decodable, Sendable, Hashable {
    case text(String)
    case definition(term: String, body: String)
    case example(title: String, rows: [[String]], note: String?)
    case callout(tone: String, title: String, body: String)
    case takeHomeDemo(grossAnnual: Cents)
    case payoffDemo(balance: Cents, aprBps: BasisPoints, minimumFloor: Cents, fixedPayment: Cents)
    case explain(conceptId: String)
    case takeaways([String])

    private enum Keys: String, CodingKey { case type, body, term, title, rows, note, tone, grossAnnualCents, balanceCents, aprBps, minimumFloorCents, fixedPaymentCents, conceptId, items }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: Keys.self)
        switch try c.decode(String.self, forKey: .type) {
        case "text": self = .text(try c.decode(String.self, forKey: .body))
        case "definition": self = .definition(term: try c.decode(String.self, forKey: .term), body: try c.decode(String.self, forKey: .body))
        case "example": self = .example(title: try c.decode(String.self, forKey: .title), rows: try c.decode([[String]].self, forKey: .rows), note: try c.decodeIfPresent(String.self, forKey: .note))
        case "callout": self = .callout(tone: try c.decode(String.self, forKey: .tone), title: try c.decode(String.self, forKey: .title), body: try c.decode(String.self, forKey: .body))
        case "take-home-demo": self = .takeHomeDemo(grossAnnual: try c.decode(Cents.self, forKey: .grossAnnualCents))
        case "payoff-demo":
            self = .payoffDemo(balance: try c.decode(Cents.self, forKey: .balanceCents), aprBps: try c.decode(Int.self, forKey: .aprBps),
                               minimumFloor: try c.decode(Cents.self, forKey: .minimumFloorCents), fixedPayment: try c.decode(Cents.self, forKey: .fixedPaymentCents))
        case "explain": self = .explain(conceptId: try c.decode(String.self, forKey: .conceptId))
        case "takeaways": self = .takeaways(try c.decode([String].self, forKey: .items))
        case let other: throw DecodingError.dataCorruptedError(forKey: .type, in: c, debugDescription: "Unknown lesson block \(other)")
        }
    }
}

public struct LessonContent: Decodable, Sendable, Hashable {
    public var blocks: [LessonBlock]
    public var check: KnowledgeCheck?
}

public struct Explanation: Decodable, Sendable, Identifiable, Hashable {
    public struct TryIt: Decodable, Sendable, Hashable {
        public var label: String
        public var to: String
    }
    public var id: String
    public var term: String
    public var what: String
    public var why: String
    public var how: String
    public var risks: String
    public var tryIt: TryIt?
}

public struct FocusOption: Decodable, Sendable, Identifiable, Hashable {
    public struct Start: Decodable, Sendable, Hashable {
        public var title: String
        public var description: String
        public var to: String
        public var lessonId: String?
    }
    public var id: String
    public var label: String
    public var description: String
    public var start: Start
}

public struct Skill: Decodable, Sendable, Identifiable, Hashable {
    public var id: String
    public var label: String
    public var description: String
}

/// A reasoning question in an exercise.
public struct ReasoningQuestion: Decodable, Sendable, Identifiable, Hashable {
    public var id: String
    public var prompt: String
    public var skill: String
    public var options: [KnowledgeCheckOption]
}

public struct Persona: Decodable, Sendable, Hashable {
    public var name: String
    public var description: String
}
