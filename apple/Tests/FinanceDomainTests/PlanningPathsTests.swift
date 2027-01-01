import Testing
@testable import FinanceDomain

@Suite("Planning learning paths")
struct PlanningPathsTests {
    @Test func contentIsWellFormed() {
        let lessons = PlanningPaths.allLessons
        #expect(Set(lessons.map(\.id)).count == lessons.count, "lesson ids are unique")
        #expect(Set(PlanningPaths.all.map(\.id)).count == PlanningPaths.all.count)
        for lesson in lessons {
            #expect(lesson.check.options.indices.contains(lesson.check.correctIndex), "\(lesson.id)")
            #expect(lesson.check.options.count >= 2 && !lesson.paragraphs.isEmpty && !lesson.keyPoints.isEmpty)
        }
        for path in PlanningPaths.all {
            for step in path.steps {
                if case .scenario(let id) = step { #expect(ScenarioLibrary.definition(id) != nil, "\(id)") }
            }
            #expect(!path.lessons.isEmpty)
        }
    }

    /// Figures quoted in the lessons match the engine's 2026 rules.
    @Test func quotedTaxFiguresMatchTheRules() {
        let rules = TaxRules.us2026
        let single = rules.schedule(.single)
        #expect(single.standardDeduction == Cents(1_610_000))
        #expect(rules.socialSecurityWageBase == Cents(18_450_000))
        let text = PlanningPaths.lesson("tax-brackets")!.paragraphs.joined()
        #expect(text.contains("$12,400") && text.contains("$50,400") && text.contains("$105,700") && text.contains("$16,100"))
    }

    @Test func progressFollowsTheRecord() {
        let path = PlanningPaths.path("taxes")!
        var record = PlanningPaths.Record(lessonsPassed: [], toolsUsed: [], scenariosCompleted: [])
        #expect(PlanningPaths.progress(path, record).done == 0)
        #expect(PlanningPaths.progress(path, record).nextStepId == "lesson:tax-brackets")
        record.lessonsPassed = ["tax-brackets", "tax-payroll"]
        record.toolsUsed = ["paycheck"]
        #expect(PlanningPaths.progress(path, record).done == 3)
        #expect(PlanningPaths.progress(path, record).nextStepId == "lesson:tax-capital-gains")
        record.lessonsPassed.insert("tax-capital-gains")
        record.scenariosCompleted = ["first-job"]
        #expect(PlanningPaths.progress(path, record).isComplete)
        #expect(PlanningPaths.isCorrect(lessonId: "tax-brackets", answer: 1))
        #expect(!PlanningPaths.isCorrect(lessonId: "tax-brackets", answer: 0))
        #expect(!PlanningPaths.isCorrect(lessonId: "nope", answer: 0))
    }
}
