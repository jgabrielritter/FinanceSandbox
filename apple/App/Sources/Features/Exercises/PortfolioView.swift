import SwiftUI
import Charts
import FinanceDomain
import FinancePersistence

/// "Build a Diversified Portfolio", ported from `src/features/challenges/PortfolioPage.tsx` and
/// `PortfolioResults.tsx`. Prices, trades, the drop response and scores come from `PortfolioChallenge`.
struct PortfolioView: View {
    @Environment(AppModel.self) private var model
    @State private var work: ExerciseWork<PortfolioChallenge.Submission>?

    var body: some View {
        Group {
            if let work { PortfolioScreen(work: work) } else { ProgressView() }
        }
        .navigationTitle(PortfolioChallenge.title)
        .onAppear {
            if work == nil {
                work = ExerciseWork(model: model, exerciseId: PortfolioChallenge.exerciseId, steps: PortfolioScreen.steps, reviseStep: 1,
                                    empty: { PortfolioChallenge.emptySubmission() }, wrap: { .portfolio($0) },
                                    unwrap: { if case .portfolio(let s) = $0 { s } else { nil } })
            }
        }
    }
}

extension ExerciseAttempt {
    var portfolio: (submission: PortfolioChallenge.Submission, evaluation: PortfolioChallenge.Evaluation, outcome: PortfolioChallenge.Outcome)? {
        if case .portfolio(let s, let e, let o) = detail { (s, e, o) } else { nil }
    }
}

enum PortfolioText {
    static let typeLabels: [MarketData.InstrumentType: String] = [.etf: "Exchange-traded fund", .mutualFund: "Mutual fund", .stock: "Stock"]
    static func symbol(_ id: String) -> String { MarketData.instrument(id)?.symbol ?? id }
    static func response(_ r: String) -> String { LearningCatalog.standard.exercises.dropResponseLabels[r] ?? r }
    static func assetClass(_ c: MarketData.AssetClass) -> String { LearningCatalog.standard.assetClassLabels[c.rawValue] ?? c.rawValue }
    static func investments(_ s: PortfolioChallenge.Submission) -> String {
        let list = s.orderedAllocations.filter { $0.amount > .zero }.map { "\(symbol($0.id)) \(MoneyFormat.string($0.amount))" }
        return list.isEmpty ? "None" : list.joined(separator: ", ")
    }
    static func mix(_ s: PortfolioChallenge.Submission) -> String {
        let m = PortfolioChallenge.mix(s)
        return "\(MoneyMath.formatRate(m.stockShareBps, digits: 0)) stocks, \(MoneyMath.formatRate(m.bondShareBps, digits: 0)) bonds, \(MoneyMath.formatRate(m.cashShareBps, digits: 0)) cash"
    }
}

private func pct(_ bps: Int) -> String { MoneyMath.formatRate(bps, digits: 0) }

private struct PortfolioScreen: View {
    static let steps = ["Brief", "Choose investments", "Plan for a drop", "Reasoning", "Review & run"]
    @Environment(AppModel.self) private var model
    @Bindable var work: ExerciseWork<PortfolioChallenge.Submission>
    @State private var submitError: String?
    private let def = PortfolioChallenge.definition

    private var attempts: [ExerciseAttempt] { model.learning.attempts(for: PortfolioChallenge.exerciseId) }
    private var total: Int { work.plan.totalAllocated }
    private var overBudget: Bool { total > def.capital.rawValue }

    var body: some View {
        Form { Group {
            if let viewing = work.viewing, let a = viewing.portfolio {
                PortfolioResults(number: viewing.number, submission: a.submission, evaluation: a.evaluation, outcome: a.outcome)
            } else {
                planSections
            }
            AttemptHistorySection(attempts: attempts, description: "Every attempt is saved with its portfolio, its simulated year and its feedback.",
                                  view: { work.view($0) }, revise: { a in if let s = a.portfolio?.submission { work.revise(a, plan: s) } }, rows: compareRows)
        }.listRowBackground(Palette.surface) }.themedList()
        .modifier(ExerciseChrome(work: work, revisePlan: { $0.portfolio?.submission }))
    }

    @ViewBuilder private var planSections: some View {
        Section {
            Text("A controlled hypothetical scenario. Your portfolio is bought in isolated challenge accounts and run through a year that includes a market drop.").foregroundStyle(Palette.textSecondary)
            if let restored = work.restored {
                RestoredDraftBanner(draft: restored, stepName: Self.steps[min(max(restored.step, 0), Self.steps.count - 1)], onContinue: { work.restored = nil }, onStartOver: { work.startOver() })
            }
            StepPicker(steps: Self.steps, current: work.step, maxReachable: work.maxStep, select: work.go)
            DraftStatusView(error: work.draftError, stored: work.storedDraft, unsaved: work.unsaved)
        }
        switch work.step {
        case 0: brief
        case 1: investments
        case 2: drop
        case 3:
            ReasoningQuestionsView(questions: def.reasoning, answers: work.plan.answers) { q, a in work.update { $0.answers[q] = a } }
            RationaleField(label: "In your own words: why this portfolio?", minimum: def.rationaleMinLength, text: work.plan.rationale) { t in work.update { $0.rationale = t } }
        default: review
        }
        Section { StepNavigation(steps: Self.steps, step: work.step, go: work.go) }
    }

    @ViewBuilder private var brief: some View {
        Section(Self.steps[0]) {
            Text(def.persona.description)
            ForEach(def.objectives, id: \.self) { Label($0, systemImage: "target") }
        }
        Section("Jordan’s situation") {
            LabeledContent("Money to invest") { MoneyText(amount: def.capital) }
            LabeledContent("Risk profile", value: "\(def.riskProfile.label): \(def.riskProfile.description)")
            LabeledContent("Emergency fund", value: "Already in savings: four months of expenses")
            LabeledContent("Time horizon", value: "About 12 years")
        }
        Section {
            DisclosureGroup("Scenario assumptions") { ForEach(def.assumptions, id: \.self) { Text($0).font(.subheadline).foregroundStyle(Palette.textSecondary) } }
            Label("There is more than one good portfolio. You are evaluated on diversification, fit to Jordan’s risk profile, putting the money to work and what you do in the drop, and on explaining your choices. This is a teaching scenario, not investment advice.", systemImage: "info.circle")
        }
    }

    @ViewBuilder private var investments: some View {
        Section {
            Text("Enter how much of the \(MoneyFormat.string(def.capital)) goes into each investment. Anything left over stays as uninvested cash.")
        } header: { Text(Self.steps[1]) }
        ForEach(def.instruments, id: \.instrumentId) { si in
            if let instrument = MarketData.instrument(si.instrumentId) {
                Section {
                    VStack(alignment: .leading, spacing: 4) {
                        Text("\(instrument.symbol) · \(instrument.name)").fontWeight(.medium)
                        Text("\(PortfolioText.typeLabels[instrument.type] ?? "") · \(PortfolioText.assetClass(instrument.assetClass)) · \(instrument.risk.rawValue) risk · \(instrument.expenseRatioBps.map { "\(MoneyMath.formatRate($0, digits: 2)) a year" } ?? "no fund cost")")
                            .font(.subheadline).foregroundStyle(Palette.textSecondary)
                        Text(instrument.holdingsSummary).font(.subheadline).foregroundStyle(Palette.textSecondary)
                    }
                    CentsField(label: "Amount in \(instrument.symbol)", max: PortfolioChallenge.draftLineMax, value: work.plan.allocations[si.instrumentId] ?? .zero) { v in
                        work.update { $0.allocations[si.instrumentId] = v > .zero ? v : nil }
                    }
                }
            }
        }
        if overBudget {
            Section {
                Label("These amounts add up to \(MoneyFormat.string(Cents(total))), which is \(MoneyFormat.string(Cents(total - def.capital.rawValue))) more than Jordan has. Lower one or more amounts.", systemImage: "xmark.octagon")
                    .foregroundStyle(Palette.negative)
            }
        }
        MixSummarySection(mix: PortfolioChallenge.mix(work.plan, capital: def.capital), riskProfile: def.riskProfile)
        ExplainSection(conceptId: "diversification")
        ExplainSection(conceptId: "expense-ratio")
        Section { HintsView(hints: def.hints, used: work.plan.hintsUsed) { work.update { $0.hintsUsed += 1 } } }
    }

    @ViewBuilder private var drop: some View {
        let dropDate = PortfolioChallenge.monthClose(def, def.dropMonth)
        // The plan's value at the low point, on a scratch ledger (nothing is recorded). Only the drop is shown, not what follows.
        let lowPoint: PortfolioChallenge.MonthPoint? = overBudget ? nil : {
            var s = PortfolioChallenge.emptySubmission()
            s.allocations = work.plan.allocations
            guard let months = PortfolioChallenge.preview(s)?.months, def.dropMonth < months.count else { return nil }
            return months[def.dropMonth]
        }()
        Section {
            Text("Between February and May, stocks fall about 24% from their high. Decide now what Jordan will do at the low point; it will be carried out at the \(dropDate.formatted()) close.")
            if let lowPoint {
                let diff = lowPoint.value.rawValue - def.capital.rawValue
                Text("With your mix, the portfolio would be worth \(MoneyFormat.string(lowPoint.value)) on \(lowPoint.date.formatted()), \(MoneyFormat.string(Cents(abs(diff)))) \(diff < 0 ? "below" : "above") the \(MoneyFormat.string(def.capital)) invested, with \(pct(lowPoint.stockShareBps)) in stocks.")
            }
        } header: { Text(Self.steps[2]) }
        ChoiceList(legend: "At the low point, Jordan will…", options: [
            .init("hold", PortfolioText.response("hold"), "Make no trades and let the portfolio ride."),
            .init("rebalance", PortfolioText.response("rebalance"), "Sell what has held up and buy what has fallen, back to each investment’s starting share."),
            .init("sell_to_cash", PortfolioText.response("sell_to_cash"), "Sell every stock fund and company and move the money into SBXM, which barely moves."),
        ], selection: work.plan.dropResponse) { v in work.update { $0.dropResponse = v } }
        ExplainSection(conceptId: "asset-allocation")
    }

    @ViewBuilder private var review: some View {
        let s = work.plan
        let mix = PortfolioChallenge.mix(s, capital: def.capital)
        let unanswered = def.reasoning.filter { (s.answers[$0.id] ?? "").isEmpty }
        let rationaleShort = s.rationale.trimmingCharacters(in: .whitespacesAndNewlines).count < def.rationaleMinLength
        Section(Self.steps[4]) {
            LabeledContent("Investments", value: PortfolioText.investments(s))
            LabeledContent("Mix", value: "\(pct(mix.stockShareBps)) stocks, \(pct(mix.bondShareBps)) bonds, \(pct(mix.cashShareBps)) cash")
            LabeledContent("Uninvested cash") { MoneyText(amount: mix.uninvested) }
            LabeledContent("At the low point", value: PortfolioText.response(s.dropResponse))
            LabeledContent("Reasoning questions answered", value: "\(def.reasoning.count - unanswered.count) of \(def.reasoning.count)")
        }
        Section {
            if overBudget {
                Label("Go back to “Choose investments” and lower the amounts to \(MoneyFormat.string(def.capital)) in total.", systemImage: "xmark.octagon").foregroundStyle(Palette.negative)
            } else if !unanswered.isEmpty || rationaleShort {
                VStack(alignment: .leading, spacing: 4) {
                    Text("Before you run the year").font(.headline)
                    if !unanswered.isEmpty { Text("• \(unanswered.count) reasoning question\(unanswered.count == 1 ? "" : "s") unanswered.") }
                    if rationaleShort { Text("• Your explanation is shorter than \(def.rationaleMinLength) characters.") }
                    Text("You can still run it. The feedback will show the consequences.").foregroundStyle(Palette.textSecondary)
                }
            } else {
                Label("Your plan is complete. Run the year to see what happens.", systemImage: "checkmark.circle").foregroundStyle(Palette.positive)
            }
            if let submitError { Label("The year could not be simulated: \(submitError)", systemImage: "xmark.octagon").foregroundStyle(Palette.negative) }
            Button("Run the year", systemImage: "play.fill") {
                switch work.submit({ model.submitPortfolio($0, startedAt: $1) }) {
                case .success: submitError = nil
                case .failure(let error): submitError = error.message
                }
            }
            .buttonStyle(.borderedProminent)
            .disabled(overBudget)
        }
    }

    private var compareRows: [(String, (ExerciseAttempt) -> String)] {
        func p(_ a: ExerciseAttempt) -> (submission: PortfolioChallenge.Submission, evaluation: PortfolioChallenge.Evaluation, outcome: PortfolioChallenge.Outcome)? { a.portfolio }
        return [
            ("Score", { "\($0.evaluation.score)/\($0.evaluation.maxScore) (\($0.evaluation.level.title))" }),
            ("Mix", { p($0).map { PortfolioText.mix($0.submission) } ?? "—" }),
            ("Investments", { p($0).map { PortfolioText.investments($0.submission) } ?? "—" }),
            ("At the low point", { p($0).map { PortfolioText.response($0.submission.dropResponse) } ?? "—" }),
            ("Deepest fall", { p($0).map { MoneyMath.formatRate($0.outcome.maxDrawdownBps, digits: 1) } ?? "—" }),
            ("Ending value", { p($0).map { MoneyFormat.string($0.outcome.ending.value) } ?? "—" }),
        ]
    }
}

private struct MixSummarySection: View {
    let mix: PortfolioChallenge.Mix
    let riskProfile: PortfolioChallenge.Definition.RiskProfile

    var body: some View {
        let band = riskProfile.stockShareBps
        let inBand = mix.stockShareBps >= band.min && mix.stockShareBps <= band.max
        Section {
            LabeledContent("Invested", value: "\(MoneyFormat.string(mix.allocated)) · \(MoneyFormat.string(mix.uninvested)) left")
            share("Stocks", mix.stockShareBps, "Jordan’s profile: about \(pct(band.min)) to \(pct(band.max))", inBand ? Palette.positive : Palette.warning)
            share("Bonds", mix.bondShareBps, "Usually steadier than stocks", Palette.primary)
            share("Cash and money market", mix.cashShareBps, "Barely moves; earns a little interest", Palette.primary)
            LabeledContent("Asset classes with 5% or more", value: mix.meaningfulClasses.isEmpty ? "None yet" : mix.meaningfulClasses.map(PortfolioText.assetClass).joined(separator: ", "))
            LabeledContent("Largest single company", value: mix.largestStock.map { "\($0.instrument.symbol): \(pct($0.weightBps))" } ?? "None")
            LabeledContent("Yearly fund costs", value: mix.allocated > .zero ? "\(MoneyMath.formatRate(mix.weightedExpenseRatioBps, digits: 2)) of the invested money" : "—")
        } header: {
            Text("Your mix")
        }
    }

    private func share(_ label: String, _ bps: Int, _ hint: String, _ tint: Color) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            HStack { Text(label); Spacer(); Text(pct(bps)).monospacedDigit() }
            ProgressView(value: Double(bps), total: 10_000).tint(tint).accessibilityLabel("\(label) share").accessibilityValue(pct(bps))
            Text(hint).font(.caption).foregroundStyle(Palette.textSecondary)
        }
    }
}

struct PortfolioResults: View {
    let number: Int
    let submission: PortfolioChallenge.Submission
    let evaluation: PortfolioChallenge.Evaluation
    let outcome: PortfolioChallenge.Outcome
    private let def = PortfolioChallenge.definition

    var body: some View {
        Section {
            ResultSummaryView(number: number, headline: evaluation.headline, level: evaluation.level, score: evaluation.score, maxScore: evaluation.maxScore, passed: evaluation.passed,
                              rule: "Proficiency starts at 80 points; selling stocks at the low point, or putting more than half the money in one company, caps the level at Developing.")
        }
        CriteriaSection(criteria: evaluation.criteria)
        Section {
            Chart {
                ForEach(outcome.months, id: \.date) { m in
                    LineMark(x: .value("Date", m.date.formatted(.short)), y: .value("Portfolio value", Double(m.value.rawValue) / 100))
                        .foregroundStyle(by: .value("Series", "Portfolio value"))
                }
                RuleMark(y: .value("Money invested", Double(def.capital.rawValue) / 100))
                    .foregroundStyle(by: .value("Series", "Money invested"))
                    .lineStyle(StrokeStyle(lineWidth: 1, dash: [4, 4]))
            }
            .chartForegroundStyleScale(["Portfolio value": Palette.series[0], "Money invested": Palette.series[1]])
            .frame(minHeight: 200)
            .accessibilityLabel("Portfolio value at each month-end close, simulated")
            .accessibilityValue("From \(MoneyFormat.string(def.capital)) on \(outcome.period.from.formatted()) to \(MoneyFormat.string(outcome.ending.value)) on \(outcome.period.to.formatted()). Lowest: \(MoneyFormat.string(outcome.low.value)) on \(outcome.low.date.formatted()).")
            ForEach(outcome.months, id: \.date) { m in
                LabeledContent(m.date.formatted()) { MoneyText(amount: m.value) }
            }
        } header: {
            Text("The year, month by month")
        } footer: {
            Text("Month-end values from this attempt’s challenge accounts, using the scenario’s scripted prices.\(def.dropMonth < outcome.months.count ? " The drop response was carried out at the \(outcome.months[def.dropMonth].date.formatted()) close." : "")")
        }
        if let comparison = evaluation.comparison, (outcome.months.first?.stockShareBps ?? 0) > 0 {
            Section {
                ForEach(["rebalance", "hold", "sell_to_cash"], id: \.self) { response in
                    let value = response == "rebalance" ? comparison.rebalance : response == "hold" ? comparison.hold : comparison.sellToCash
                    let gain = value.rawValue - def.capital.rawValue
                    LabeledContent {
                        VStack(alignment: .trailing) {
                            MoneyText(amount: value)
                            Text("\(gain >= 0 ? "+" : "−")\(MoneyFormat.string(Cents(abs(gain))))").font(.caption).monospacedDigit().foregroundStyle(gain >= 0 ? Palette.positive : Palette.negative)
                        }
                    } label: {
                        Text(PortfolioText.response(response) + (response == submission.dropResponse ? " (your choice)" : ""))
                    }
                }
            } header: {
                Text("What each response to the drop would have done")
            } footer: {
                Text("The same opening portfolio, run three ways on scratch ledgers that are thrown away. Values on \(outcome.period.to.formatted(.short)).")
            }
        }
        Section {
            if outcome.purchases.isEmpty { Text("Nothing was bought.").foregroundStyle(Palette.textSecondary) }
            ForEach(outcome.purchases, id: \.transactionId) { TradeRow(trade: $0) }
        } header: {
            Text("Opening purchases")
        } footer: {
            Text("Bought on \(def.startDate.formatted()). \(outcome.uninvested > .zero ? "\(MoneyFormat.string(outcome.uninvested)) stayed as cash." : "Every dollar was invested.")")
        }
        Section {
            if outcome.dropTrades.isEmpty { Text("No trades: the portfolio was left as it was.").foregroundStyle(Palette.textSecondary) }
            ForEach(outcome.dropTrades, id: \.transactionId) { TradeRow(trade: $0) }
        } header: {
            Text("Trades at the low point")
        } footer: {
            Text(PortfolioText.response(submission.dropResponse))
        }
        OutcomeSections(consequences: evaluation.consequences, nextSteps: evaluation.nextSteps)
        ReasoningResultsSection(reasoning: evaluation.reasoning, questions: def.reasoning)
    }
}

private struct TradeRow: View {
    let trade: PortfolioChallenge.Trade

    var body: some View {
        HStack {
            VStack(alignment: .leading) {
                Text("\(trade.side == "buy" ? "Buy" : "Sell") \(PortfolioText.symbol(trade.instrumentId))").fontWeight(.medium)
                Text("\(Holdings.formatShares(trade.quantityUnits)) shares at \(MoneyFormat.string(trade.priceCents))").font(.subheadline).foregroundStyle(Palette.textSecondary).monospacedDigit()
            }
            Spacer()
            MoneyText(amount: trade.amount)
        }
        .accessibilityElement(children: .combine)
    }
}
