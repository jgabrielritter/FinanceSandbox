import SwiftUI
import FinanceDomain
import FinancePersistence
import FinancePresentation

/// Learning paths that tie short lessons to the calculators and scenarios. Shown in Learn.
struct PlanningPathsSection: View {
    @Environment(AppModel.self) private var model

    var body: some View {
        let record = model.pathRecord
        Section {
            ForEach(PlanningPaths.all) { path in
                let progress = PlanningPaths.progress(path, record)
                NavigationLink { PlanningPathView(pathId: path.id) } label: {
                    HStack(spacing: Spacing.m) {
                        IconBadge(symbol: path.symbol)
                        VStack(alignment: .leading, spacing: Spacing.xxs) {
                            Text(path.title).font(AppFont.headline)
                            Text("\(progress.done) of \(progress.total) steps").font(AppFont.caption).foregroundStyle(Palette.textSecondary)
                        }
                        Spacer(minLength: Spacing.s)
                        if progress.isComplete { Image(systemName: "checkmark.circle.fill").foregroundStyle(Palette.positive).accessibilityLabel("Complete") }
                    }
                    .accessibilityElement(children: .combine)
                }
                .accessibilityIdentifier("path.\(path.id)")
            }
        } header: {
            Text("Planning paths")
        } footer: {
            Text("Short lessons, then practice with a calculator and a scenario.")
        }
    }
}

/// One path: its steps in order, each marked done from the records.
struct PlanningPathView: View {
    @Environment(AppModel.self) private var model
    let pathId: String

    var body: some View {
        if let path = PlanningPaths.path(pathId) {
            let record = model.pathRecord
            let progress = PlanningPaths.progress(path, record)
            List {
                Section {
                    Text(path.summary).font(AppFont.body)
                    ProgressView(value: Double(progress.done), total: Double(max(progress.total, 1))) {
                        Text("\(progress.done) of \(progress.total) steps").font(AppFont.caption)
                    }
                    .accessibilityValue("\(progress.done) of \(progress.total)")
                }
                Section("Steps") {
                    ForEach(path.steps, id: \.id) { step in
                        let done = PlanningPaths.isDone(step, record)
                        NavigationLink { destination(step) } label: {
                            Label {
                                VStack(alignment: .leading, spacing: Spacing.xxs) {
                                    Text(title(step)).font(AppFont.body)
                                    Text(kind(step)).font(AppFont.caption).foregroundStyle(Palette.textSecondary)
                                }
                            } icon: {
                                Image(systemName: done ? "checkmark.circle.fill" : "circle")
                                    .foregroundStyle(done ? Palette.positive : Palette.textSecondary)
                            }
                            .accessibilityElement(children: .combine)
                            .accessibilityValue(done ? "Done" : (progress.nextStepId == step.id ? "Next" : "Not started"))
                        }
                        .accessibilityIdentifier("path.step.\(step.id)")
                    }
                }
            }
            .themedList()
            .navigationTitle(path.title)
        } else {
            ContentUnavailableView("Path not found", systemImage: "questionmark.circle")
        }
    }

    private func title(_ step: PlanningPaths.Step) -> String {
        switch step {
        case .lesson(let l): return l.title
        case .tool(let id): return ToolCatalog.tool(id)?.title ?? id
        case .scenario(let id): return ScenarioLibrary.definition(id)?.title ?? id
        }
    }

    private func kind(_ step: PlanningPaths.Step) -> String {
        switch step {
        case .lesson(let l): return "Lesson · \(l.minutes) min"
        case .tool: return "Calculator · use it once"
        case .scenario: return "Scenario · play to the end"
        }
    }

    @ViewBuilder
    private func destination(_ step: PlanningPaths.Step) -> some View {
        switch step {
        case .lesson(let l): PlanningLessonView(lessonId: l.id)
        case .tool(let id): ToolDestination(toolId: id)
        case .scenario(let id): ScenarioDetailView(scenarioId: id)
        }
    }
}

/// A path lesson: the text, key points and one knowledge check. A correct answer completes it.
struct PlanningLessonView: View {
    @Environment(AppModel.self) private var model
    let lessonId: String
    @State private var selected: Int?
    @State private var outcome: Bool?
    @State private var error: DomainError?

    var body: some View {
        if let lesson = PlanningPaths.lesson(lessonId) {
            let completed = model.planning.pathLessons[lessonId] != nil
            List {
                Section {
                    Text("\(lesson.minutes) min read\(completed ? " · Completed" : "")").font(AppFont.caption).foregroundStyle(Palette.textSecondary)
                    ForEach(lesson.paragraphs, id: \.self) { Text($0).font(AppFont.body) }
                }
                Section("Key points") {
                    ForEach(lesson.keyPoints, id: \.self) { Label($0, systemImage: "checkmark").font(AppFont.body) }
                }
                Section("Check your understanding") {
                    Text(lesson.check.question).font(AppFont.headline)
                    ForEach(Array(lesson.check.options.enumerated()), id: \.offset) { index, option in
                        Button {
                            selected = index
                            switch model.answerPathLesson(lessonId, answer: index) {
                            case .success(let correct): outcome = correct; error = nil
                            case .failure(let e): error = e
                            }
                        } label: {
                            HStack {
                                Text(option).foregroundStyle(Palette.textPrimary).multilineTextAlignment(.leading)
                                Spacer(minLength: Spacing.s)
                                if selected == index, let outcome {
                                    Image(systemName: outcome ? "checkmark.circle.fill" : "xmark.circle")
                                        .foregroundStyle(outcome ? Palette.positive : Palette.negative)
                                }
                            }
                            .frame(minHeight: Layout.minTouch)
                        }
                        .accessibilityIdentifier("pathLesson.option.\(index)")
                        .accessibilityValue(selected == index ? (outcome == true ? "Correct" : outcome == false ? "Not quite" : "") : "")
                    }
                    if let outcome {
                        Text(outcome ? "Correct. \(lesson.check.explanation)" : "Not quite. Read the lesson again and try another answer.")
                            .font(AppFont.detail)
                            .foregroundStyle(outcome ? Palette.positive : Palette.textSecondary)
                            .accessibilityIdentifier("pathLesson.feedback")
                    }
                    if let error { PlanningErrorView(error: error) }
                }
            }
            .themedList()
            .navigationTitle(lesson.title)
            .motion(Motion.modal, value: outcome)
            .announce(outcome.map { $0 ? "Correct" : "Not quite" })
        } else {
            ContentUnavailableView("Lesson not found", systemImage: "questionmark.circle")
        }
    }
}
