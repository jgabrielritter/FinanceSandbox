import Foundation
import FinanceDomain

/// Experience points and levels, derived from recorded activity every time (never stored, so they
/// can't drift from the records). Rewards learning and practice; never simulated profits.
///
/// Points: 20 per completed lesson (catalogue lessons and planning-path lessons), 50 per passed exercise, 40 per completed scenario plus 10 per
/// objective met (best run of each scenario), 10 per planning tool used, 25 per achievement.
/// Level = 1 + points ÷ 200.
public enum Progression {
    public static let pointsPerLevel = 200

    public struct Summary: Hashable, Sendable {
        public var points: Int
        public var level: Int
        /// Points into the current level, 0..<pointsPerLevel.
        public var pointsIntoLevel: Int
        public var lessonsCompleted: Int
        public var exercisesPassed: Int
        public var scenariosCompleted: Int
        public var toolsUsed: Int
        public var achievementsEarned: Int
        public var achievementsTotal: Int
        /// Distinct simulated-calendar days with learning or planning activity in the last 7 activity days.
        public var activeDays: Int
    }

    public static func summary(_ doc: AppDocument, catalog: LearningCatalog = .standard) -> Summary {
        let learning = doc.learningState
        let lessons = learning.lessons.values.filter { $0.status == .completed }.count
            + doc.planning.pathLessons.keys.filter { PlanningPaths.lesson($0) != nil }.count
        let passedExercises = Set(learning.attempts.filter(\.evaluation.passed).map(\.exerciseId)).count
        var bestByScenario: [String: Int] = [:]
        for (run, definition) in PlanningAchievements.completedRuns(doc) {
            let met = ScenarioEngine.evaluate(run, in: definition).met
            bestByScenario[run.scenarioId] = max(bestByScenario[run.scenarioId] ?? 0, met)
        }
        let learningAchievements = LearningProgress.achievements(learning, catalog: catalog)
        let planning = doc.planning
        let earned = learningAchievements.filter { $0.earnedAt != nil }.count + planning.achievements.count
        let total = learningAchievements.count + PlanningAchievements.all.count
        let points = lessons * 20 + passedExercises * 50 + bestByScenario.count * 40 + bestByScenario.values.reduce(0, +) * 10
            + planning.toolsUsed.count * 10 + earned * 25
        var days = Set<String>()
        for value in learning.lessons.values { if let at = value.completedAt { days.insert(String(at.prefix(10))) } }
        for at in planning.toolsUsed.values { days.insert(String(at.prefix(10))) }
        for at in planning.pathLessons.values { days.insert(String(at.prefix(10))) }
        return Summary(points: points, level: 1 + points / pointsPerLevel, pointsIntoLevel: points % pointsPerLevel,
                       lessonsCompleted: lessons, exercisesPassed: passedExercises, scenariosCompleted: bestByScenario.count,
                       toolsUsed: planning.toolsUsed.count, achievementsEarned: earned, achievementsTotal: total,
                       activeDays: min(7, days.count))
    }
}
