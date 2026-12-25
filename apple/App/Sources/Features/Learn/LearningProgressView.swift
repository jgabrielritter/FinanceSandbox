import SwiftUI
import FinanceDomain
import FinancePersistence

/// "My progress": skills, achievements, lessons and attempts, all derived from recorded activity.
/// Ported from `src/features/progress/ProgressPage.tsx`.
struct LearningProgressView: View {
    @Environment(AppModel.self) private var model
    private let catalog = LearningCatalog.standard
    private static let exerciseNames = [FirstPaycheck.exerciseId: "First paycheck", CardPaydown.exerciseId: "Card paydown", PortfolioChallenge.exerciseId: "Diversified portfolio"]

    var body: some View {
        let learning = model.learning
        let skills = model.skills
        let achievements = model.achievements
        let earned = achievements.filter { $0.earnedAt != nil }
        let best = learning.attempts.map(\.evaluation.score).max()
        let practice = skills.filter { $0.hasEvidence && $0.percent < 80 }
        let recommendations = model.recommendations
        List { Group {
            Section {
                LabeledContent("Lessons completed", value: "\(LearningProgress.completedLessonCount(learning)) of \(catalog.lessons.count)")
                LabeledContent("Exercise attempts", value: "\(learning.attempts.count)")
                LabeledContent("Best exercise score", value: best.map { "\($0)/100" } ?? "—")
                LabeledContent("Achievements", value: "\(earned.count) of \(achievements.count)")
            } footer: {
                Text("Everything here is derived from your lesson activity, exercise attempts and simulator use.")
            }
            Section {
                ForEach(skills) { s in
                    VStack(alignment: .leading, spacing: 4) {
                        HStack {
                            Text(s.label).fontWeight(.medium)
                            Spacer()
                            Text(s.hasEvidence ? "\(s.percent)% · \(s.level.title)" : "No evidence yet").font(.subheadline).foregroundStyle(Palette.textSecondary).monospacedDigit()
                        }
                        ProgressView(value: Double(s.percent), total: 100).tint(s.percent >= 80 ? Palette.positive : Palette.primary)
                            .accessibilityLabel(s.label)
                            .accessibilityValue(s.hasEvidence ? "\(s.percent)%, \(s.level.title)" : "No evidence yet")
                        Text(s.hasEvidence ? "Based on: \(Self.lastDistinct(s.evidence, 2).joined(separator: "; "))" : s.description).font(.caption).foregroundStyle(Palette.textSecondary)
                    }
                }
            } header: {
                Text("Skill mastery")
            } footer: {
                Text("Each skill shows your best evidence. Proficiency starts at 80%.")
            }
            Section("Areas to practice") {
                if practice.isEmpty && recommendations.isEmpty {
                    Text("Nothing pending. Try comparing an alternative plan in the challenge.").foregroundStyle(Palette.textSecondary)
                }
                ForEach(practice) { s in
                    Label("\(s.label) is at \(s.percent)% — below proficiency.", systemImage: "exclamationmark.triangle").foregroundStyle(Palette.warning)
                }
                ForEach(recommendations) { RecommendationRow(recommendation: $0) }
            }
            Section("Division progress") {
                ForEach(model.divisionProgress.filter { showsPlannedContent || $0.status != "planned" }) { d in
                    LabeledContent(d.title, value: d.status == "planned" ? "Planned" : "\(d.lessonsCompleted)/\(d.lessonsTotal) lessons")
                }
            }
            Section {
                ForEach(achievements) { a in
                    Label {
                        VStack(alignment: .leading) {
                            Text(a.title).fontWeight(.medium)
                            Text(a.description).font(.subheadline).foregroundStyle(Palette.textSecondary)
                            Text(a.earnedAt.map { "Earned \(Self.day($0))" } ?? "Not yet earned").font(.caption).foregroundStyle(Palette.textSecondary)
                        }
                    } icon: {
                        Image(systemName: a.earnedAt != nil ? "star.fill" : "lock").foregroundStyle(a.earnedAt != nil ? Palette.stamp : Palette.textSecondary)
                    }
                    .accessibilityElement(children: .combine)
                }
            } header: {
                Text("Achievements")
            } footer: {
                Text("Earned by doing, not by logging in.")
            }
            Section("Lessons") {
                ForEach(catalog.lessons) { lesson in
                    let p = learning.lessons[lesson.id]
                    NavigationLink { LessonView(lessonId: lesson.id) } label: {
                        LabeledContent(lesson.title, value: p?.status == .completed ? "Completed \(p?.completedAt.map(Self.day) ?? "")" : p != nil ? "In progress" : "Not started")
                    }
                }
            }
            Section("Exercise history") {
                if learning.attempts.isEmpty {
                    Text("No attempts yet. Run a challenge to get scored feedback.").foregroundStyle(Palette.textSecondary)
                }
                ForEach(learning.attempts.reversed()) { a in
                    LabeledContent {
                        VStack(alignment: .trailing) {
                            Text("\(a.evaluation.score)/\(a.evaluation.maxScore)").monospacedDigit()
                            Text(a.evaluation.level.title).font(.caption).foregroundStyle(Palette.textSecondary)
                        }
                    } label: {
                        VStack(alignment: .leading) {
                            Text("\(Self.exerciseNames[a.exerciseId] ?? a.exerciseId), attempt \(a.number)")
                            Text(Self.day(a.submittedAt)).font(.caption).foregroundStyle(Palette.textSecondary)
                        }
                    }
                }
            }
        }.listRowBackground(Palette.surface) }
        .themedList()
        .navigationTitle("My progress")
    }

    /// The last `count` distinct notes, in order (`[...new Set(evidence)].slice(-2)`).
    static func lastDistinct(_ notes: [String], _ count: Int) -> [String] {
        var seen = Set<String>(), unique: [String] = []
        for n in notes where seen.insert(n).inserted { unique.append(n) }
        return Array(unique.suffix(count))
    }

    /// A timestamp's calendar day, as the web app shows it.
    static func day(_ iso: String) -> String { SimDate(String(iso.prefix(10)))?.formatted() ?? iso }
}

struct RecommendationRow: View {
    let recommendation: LearningProgress.Recommendation

    var body: some View {
        RouteLink(to: recommendation.to) {
            Label {
                VStack(alignment: .leading) {
                    Text(recommendation.title).fontWeight(.medium)
                    Text(recommendation.description).font(.subheadline).foregroundStyle(Palette.textSecondary)
                }
            } icon: {
                Image(systemName: recommendation.kind == .lesson ? "book" : recommendation.kind == .simulation ? "slider.horizontal.3" : "star")
                    .foregroundStyle(Palette.primary)
            }
        }
    }
}
