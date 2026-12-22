import Foundation

/// Learning progress projections, ported from `src/domain/learning/progress.ts`. Skill mastery,
/// achievements and recommendations are derived from recorded progress and attempts, so they
/// can never disagree with the learner's history.
public enum LearningProgress {
    public static let firstPaycheckModuleId = "pf-first-paycheck"
    public static let everydayBankingModuleId = "pf-everyday-banking"
    public static let creditCardsModuleId = "pf-credit-cards"
    public static let investingFoundationsModuleId = "inv-foundations"
    public static let portfolioModuleId = "inv-portfolio"

    public struct SkillMastery: Codable, Sendable, Hashable, Identifiable {
        public var skill: String
        public var label: String
        public var description: String
        /// 0–100, from the best evidence available.
        public var percent: Int
        public var level: MasteryLevel
        public var evidence: [String]
        public var hasEvidence: Bool
        public var id: String { skill }
        enum CodingKeys: String, CodingKey { case skill, label, description, percent, level, evidence, hasEvidence }
    }

    static func levelForPercent(_ percent: Int) -> MasteryLevel {
        percent >= 92 ? .mastered : percent >= 80 ? .proficient : percent >= 60 ? .developing : .notYet
    }

    /// Lessons are read in catalogue order (the TypeScript engine reads them in the order they were
    /// started, which for every learner path in the app is the same order); attempts in recorded order.
    public static func skillMastery(_ state: LearningState, hasLedger: Bool, catalog: LearningCatalog = .standard) -> [SkillMastery] {
        var order: [String] = []
        var evidence: [String: (scores: [Int], notes: [String])] = [:]
        func add(_ skill: String, _ percent: Int, _ note: String) {
            if evidence[skill] == nil { order.append(skill); evidence[skill] = ([], []) }
            evidence[skill]!.scores.append(percent)
            evidence[skill]!.notes.append(note)
        }
        for lesson in catalog.lessons {
            guard let progress = state.lessons[lesson.id], let skill = lesson.checkSkill, let correct = progress.checkCorrect else { continue }
            add(skill, correct ? 70 : 30, "Knowledge check: \(lesson.title)")
        }
        for attempt in state.attempts {
            var bySkill: [(skill: String, score: Int, max: Int)] = []
            for c in attempt.evaluation.criteria {
                if let i = bySkill.firstIndex(where: { $0.skill == c.skill }) { bySkill[i].score += c.score; bySkill[i].max += c.max } else { bySkill.append((c.skill, c.score, c.max)) }
            }
            for agg in bySkill where agg.max > 0 { add(agg.skill, JS.round(Double(agg.score) / Double(agg.max) * 100), "Exercise attempt \(attempt.number)") }
            for r in attempt.evaluation.reasoning where r.questionId == "gross-net" {
                add("income-literacy", r.correct ? 100 : 30, "Exercise attempt \(attempt.number): gross vs. net question")
            }
        }
        if hasLedger && state.milestones["first-banking-transaction"] != nil {
            add("banking-operations", (state.milestones["viewed-ledger-entries"].map { !$0.isEmpty } ?? false) ? 85 : 65, "Banking simulator activity")
        }
        return catalog.skills.map { skill in
            let entry = evidence[skill.id]
            let percent = entry?.scores.max() ?? 0
            return SkillMastery(skill: skill.id, label: skill.label, description: skill.description, percent: percent, level: levelForPercent(percent), evidence: entry?.notes ?? [], hasEvidence: entry != nil)
        }
    }

    public struct Achievement: Codable, Sendable, Hashable, Identifiable {
        public var id: String
        public var title: String
        public var description: String
        public var earnedAt: String?
    }

    /// The latest completion time when every lesson in the module is completed.
    static func moduleDone(_ state: LearningState, _ moduleId: String, _ catalog: LearningCatalog) -> String? {
        let ids = catalog.lessons(inModule: moduleId).map(\.id)
        guard ids.allSatisfy({ state.isCompleted($0) }) else { return nil }
        return ids.compactMap { state.lessons[$0]?.completedAt }.max()
    }

    public static func achievements(_ state: LearningState, catalog: LearningCatalog = .standard) -> [Achievement] {
        let paycheck = state.attempts(for: FirstPaycheck.exerciseId)
        let card = state.attempts(for: CardPaydown.exerciseId)
        let portfolio = state.attempts(for: PortfolioChallenge.exerciseId)
        func first(_ list: [ExerciseAttempt], _ test: (ExerciseAttempt.Detail) -> Bool) -> String? {
            list.first { $0.detail.map(test) ?? false }?.submittedAt
        }
        let balanced = first(paycheck) {
            guard case .firstPaycheck(let s, let e, _) = $0 else { return false }
            return e.plan.surplus.rawValue >= 0 && (s.allocations["debt"].map { $0.rawValue >= 0 } ?? false) && e.criteria.first(where: { $0.id == "cash_flow" })?.score == 20
        }
        let resilient = first(paycheck) { if case .firstPaycheck(_, _, let o) = $0 { return o.surpriseCoveredBy == "savings" }; return false }
        let proficient = paycheck.first { $0.evaluation.passed }?.submittedAt
        var improvements: [ExerciseAttempt] = []
        for list in [paycheck, card, portfolio] {
            for (i, attempt) in list.enumerated() where i > 0 {
                let beatsEveryEarlier = list[..<i].allSatisfy { (earlier: ExerciseAttempt) -> Bool in earlier.evaluation.score < attempt.evaluation.score }
                if beatsEveryEarlier { improvements.append(attempt) }
            }
        }
        let improved = JS.stableSorted(improvements) { (a: ExerciseAttempt, b: ExerciseAttempt) -> Bool in a.submittedAt < b.submittedAt }.first?.submittedAt
        let steady = first(portfolio) {
            guard case .portfolio(let s, _, let o) = $0 else { return false }
            return s.dropResponse != "sell_to_cash" && (o.months.first?.stockShareBps ?? 0) > 0
        }
        let interestFree = first(card) { if case .cardPaydown(_, _, let o) = $0 { return o.totals.interest.rawValue == 0 && o.missedPayments == 0 }; return false }
        let m = state.milestones
        let list: [Achievement] = [
            Achievement(id: "first-transaction", title: "First transaction", description: "Completed your first simulated banking transaction.", earnedAt: m["first-banking-transaction"]),
            Achievement(id: "ledger-explorer", title: "Ledger explorer", description: "Inspected the balanced debit and credit entries behind a transaction.", earnedAt: m["viewed-ledger-entries"]),
            Achievement(id: "budget-builder", title: "Budget builder", description: "Planned a month in the budgeting simulator.", earnedAt: m["budget-planned"]),
            Achievement(id: "module-complete", title: "Paycheck fundamentals", description: "Completed every lesson in “Managing Your First Paycheck”.", earnedAt: moduleDone(state, firstPaycheckModuleId, catalog)),
            Achievement(id: "balanced-plan", title: "Balanced plan", description: "Submitted a plan that fits within take-home pay.", earnedAt: balanced),
            Achievement(id: "resilient", title: "Shock absorber", description: "Covered an unexpected expense entirely from emergency savings.", earnedAt: resilient),
            Achievement(id: "proficient", title: "Proficient planner", description: "Demonstrated proficiency in the first-paycheck exercise.", earnedAt: proficient),
            Achievement(id: "reflective", title: "Reflect and improve", description: "Improved on a previous attempt after reviewing feedback.", earnedAt: improved),
            Achievement(id: "credit-module-complete", title: "Statement reader", description: "Completed every lesson in “Credit Cards & Utilization”.", earnedAt: moduleDone(state, creditCardsModuleId, catalog)),
            Achievement(id: "grace-keeper", title: "Grace keeper", description: "Finished the card paydown challenge without paying any interest or fees.", earnedAt: interestFree),
            Achievement(id: "card-proficient", title: "Debt strategist", description: "Demonstrated proficiency in the card paydown exercise.", earnedAt: card.first { $0.evaluation.passed }?.submittedAt),
            Achievement(id: "first-investment", title: "First investment", description: "Placed your first order in the investing simulator.", earnedAt: m["first-investment-order"]),
            Achievement(id: "investing-foundations-complete", title: "Know what you own", description: "Completed every lesson in “What You Own When You Invest”.", earnedAt: moduleDone(state, investingFoundationsModuleId, catalog)),
            Achievement(id: "portfolio-module-complete", title: "Allocation thinker", description: "Completed every lesson in “Build a Diversified Portfolio”.", earnedAt: moduleDone(state, portfolioModuleId, catalog)),
            Achievement(id: "steady-hand", title: "Steady hand", description: "Held or rebalanced through the market drop in the portfolio challenge instead of selling.", earnedAt: steady),
            Achievement(id: "portfolio-proficient", title: "Diversified investor", description: "Demonstrated proficiency in the portfolio challenge.", earnedAt: portfolio.first { $0.evaluation.passed }?.submittedAt),
        ]
        // An empty timestamp counts as not earned, as in the TypeScript engine.
        return list.map { a in var a = a; if a.earnedAt?.isEmpty == true { a.earnedAt = nil }; return a }
    }

    public struct Recommendation: Codable, Sendable, Hashable, Identifiable {
        public enum Kind: String, Codable, Sendable { case lesson, exercise, simulation, review }
        public var id: String
        public var title: String
        public var description: String
        /// The web app's route; the native app maps it to a screen (`LearningRoute`).
        public var to: String
        public var kind: Kind
    }

    public struct RecommendationContext: Sendable, Hashable {
        public var hasBudgetThisMonth: Bool
        public var focus: String?
        public init(hasBudgetThisMonth: Bool, focus: String? = nil) { self.hasBudgetThisMonth = hasBudgetThisMonth; self.focus = focus }
    }

    public static func recommendations(_ state: LearningState, _ context: RecommendationContext, catalog: LearningCatalog = .standard) -> [Recommendation] {
        var recs: [Recommendation] = []
        func draftRec(_ exerciseId: String, _ id: String, _ title: String, _ to: String) -> ExerciseDraft? {
            guard let d = state.drafts[exerciseId] else { return nil }
            recs.append(Recommendation(id: id, title: "Finish your plan: \(title)",
                                       description: d.basedOnAttempt.map { "You were revising attempt \($0). Your unsubmitted plan is saved." } ?? "Your unsubmitted plan is saved. Pick up where you left off.",
                                       to: to, kind: .exercise))
            return d
        }
        // Unfinished work comes first: the learner already chose to do it.
        let draft = draftRec(FirstPaycheck.exerciseId, "draft-first-paycheck", "Managing Your First Paycheck", "/challenges/first-paycheck")
        let cardDraft = draftRec(CardPaydown.exerciseId, "draft-card-paydown", "Pay Down a Credit Card", "/challenges/card-paydown")
        let portfolioDraft = draftRec(PortfolioChallenge.exerciseId, "draft-portfolio", "Build a Diversified Portfolio", "/challenges/portfolio")
        // The learner's chosen focus leads, until its starting lesson is done.
        if let focus = context.focus.flatMap({ catalog.focus($0) }), let lessonId = focus.start.lessonId, !lessonId.isEmpty, !state.isCompleted(lessonId) {
            recs.append(Recommendation(id: "lesson-\(lessonId)", title: focus.start.title, description: "Your focus: \(focus.label.lowercased()). \(focus.start.description)", to: focus.start.to, kind: .lesson))
        }
        let nextLesson = catalog.lessons(inModule: firstPaycheckModuleId).first { !state.isCompleted($0.id) }
        if let next = nextLesson, !recs.contains(where: { $0.id == "lesson-\(next.id)" }) {
            recs.append(Recommendation(id: "lesson-\(next.id)", title: next.title, description: next.summary, to: "/learn/lesson/\(next.id)", kind: .lesson))
        }
        let attempts = state.attempts(for: FirstPaycheck.exerciseId)
        let best = attempts.reduce(nil as ExerciseAttempt?) { b, a in b == nil || a.evaluation.score > b!.evaluation.score ? a : b }
        if draft != nil {
            // Already recommended above.
        } else if attempts.isEmpty {
            recs.append(Recommendation(id: "exercise-first-paycheck", title: "Challenge: Managing Your First Paycheck",
                                       description: nextLesson != nil ? "Available any time — the lessons will make it easier." : "Put the lessons into practice with a $65,000 salary scenario.",
                                       to: "/challenges/first-paycheck", kind: .exercise))
        } else if let best, !best.evaluation.passed {
            let weakest = ExerciseRules.weakest(best.evaluation.criteria)
            recs.append(Recommendation(id: "retry-first-paycheck", title: "Retry: Managing Your First Paycheck", description: "Best score \(best.evaluation.score)/100. Focus on \(weakest.label.lowercased()).", to: "/challenges/first-paycheck", kind: .exercise))
        } else if best != nil {
            recs.append(Recommendation(id: "review-first-paycheck", title: "Compare an alternative plan", description: "Try a different housing or transportation choice and compare outcomes side by side.", to: "/challenges/first-paycheck", kind: .review))
        }
        // The card exercise follows its lessons, or comes early for learners focused on debt.
        let creditDone = catalog.lessons(inModule: creditCardsModuleId).allSatisfy { state.isCompleted($0.id) }
        if cardDraft == nil && state.attempts(for: CardPaydown.exerciseId).isEmpty && (creditDone || (context.focus == "debt" && state.isCompleted("pf-card-interest"))) {
            recs.append(Recommendation(id: "exercise-card-paydown", title: "Challenge: Pay Down a Credit Card", description: "Plan three months of payments on a $1,800 balance and see the interest, fees and utilization that follow.", to: "/challenges/card-paydown", kind: .exercise))
        }
        // The portfolio challenge follows its lessons.
        let portfolioDone = catalog.lessons(inModule: portfolioModuleId).allSatisfy { state.isCompleted($0.id) }
        if portfolioDraft == nil && state.attempts(for: PortfolioChallenge.exerciseId).isEmpty && portfolioDone {
            recs.append(Recommendation(id: "exercise-portfolio", title: "Challenge: Build a Diversified Portfolio", description: "Invest $25,000 for a moderate risk profile, then decide what to do when the market drops.", to: "/challenges/portfolio", kind: .exercise))
        }
        if !state.isCompleted("pf-accounts-ledger") && !recs.contains(where: { $0.id == "lesson-pf-accounts-ledger" }) {
            recs.append(Recommendation(id: "lesson-pf-accounts-ledger", title: "Your accounts and the ledger", description: "Learn how posted and available balances work.", to: "/learn/lesson/pf-accounts-ledger", kind: .lesson))
        }
        if !context.hasBudgetThisMonth {
            recs.append(Recommendation(id: "plan-budget", title: "Plan this month’s budget", description: "Set planned amounts and compare them with actual simulated spending.", to: "/simulations/budget", kind: .simulation))
        }
        if (state.milestones["first-banking-transaction"] ?? "").isEmpty {
            recs.append(Recommendation(id: "banking", title: "Move money in the banking simulator", description: "Transfer to savings or pay a bill, then inspect the ledger entries.", to: "/simulations/banking", kind: .simulation))
        }
        return Array(recs.prefix(4))
    }

    public struct DivisionProgress: Codable, Sendable, Hashable, Identifiable {
        public var divisionId: String
        public var title: String
        public var status: String
        public var lessonsCompleted: Int
        public var lessonsTotal: Int
        public var id: String { divisionId }
        enum CodingKeys: String, CodingKey { case divisionId, title, status, lessonsCompleted, lessonsTotal }
    }

    public static func divisions(_ state: LearningState, catalog: LearningCatalog = .standard) -> [DivisionProgress] {
        catalog.divisions.map { d in
            let ids = d.modules.flatMap(\.lessonIds)
            return DivisionProgress(divisionId: d.id, title: d.title, status: d.status, lessonsCompleted: ids.filter { state.isCompleted($0) }.count, lessonsTotal: ids.count)
        }
    }

    public static func completedLessonCount(_ state: LearningState, catalog: LearningCatalog = .standard) -> Int {
        catalog.lessons.filter { state.isCompleted($0.id) }.count
    }
}
