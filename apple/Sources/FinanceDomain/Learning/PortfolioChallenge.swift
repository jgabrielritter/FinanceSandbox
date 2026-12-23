import Foundation

/// Exercise: Build a Diversified Portfolio. Ported from `src/domain/learning/exercises/`
/// (`portfolioRules.ts`, `portfolioChallenge.ts`, `portfolioMix.ts`, `simulatePortfolio.ts`, `evaluatePortfolio.ts`).
///
/// Allocations are kept in the scenario's instrument order. The TypeScript engine keeps them in the
/// order the learner typed them; the two only differ when two holdings tie exactly (which company
/// is named as the largest, and the order of equal slices), never in a score.
public enum PortfolioChallenge {
    public static let exerciseId = "inv-portfolio-exercise"
    public static let version = 1
    public static let title = "Build a Diversified Portfolio"
    public static let capital = 25_000_00
    public static let instrumentIds = ["SBXT", "SBXL", "SBXI", "SBXB", "SBXM", "LRKS", "MDWB"]
    public static let questions: [String: [String]] = ["diversify": ["a", "b", "c"], "panic": ["a", "b", "c"], "rebalance": ["a", "b", "c"]]
    public static let hintCount = 3
    public static let rationaleMax = 2_000
    public static let draftLineMax = 1_000_000_00
    public static let meaningfulShareBps = 500
    public static let singleStockGuidelineBps = 1_000
    public static let singleStockLimitBps = 2_000
    public static let singleStockGateBps = 5_000

    public static var definition: Definition { LearningCatalog.standard.exercises.portfolio }

    public struct Definition: Decodable, Sendable {
        public struct Instrument: Decodable, Sendable { public var instrumentId: String; public var startPriceCents: Cents; public var monthlyReturnsBps: [Int]; public var monthlyPayoutBps: Int? }
        public struct RiskProfile: Decodable, Sendable {
            public struct Range: Decodable, Sendable { public var min: Int; public var max: Int }
            public var label: String; public var description: String; public var stockShareBps: Range
        }
        public var id: String
        public var version: Int
        public var moduleId: String
        public var title: String
        public var objectives: [String]
        public var persona: Persona
        public var riskProfile: RiskProfile
        public var assumptions: [String]
        public var startDate: SimDate
        public var capital: Cents
        public var instruments: [Instrument]
        public var dropMonth: Int
        public var reasoning: [ReasoningQuestion]
        public var rationaleMinLength: Int
        public var hints: [String]
    }

    public struct Submission: Codable, Sendable, Hashable {
        /// Dollars per instrument id. Anything not allocated stays as brokerage cash.
        public var allocations: [String: Cents]
        /// hold, rebalance or sell_to_cash.
        public var dropResponse: String
        public var answers: [String: String]
        public var rationale: String
        public var hintsUsed: Int

        public init(allocations: [String: Cents], dropResponse: String, answers: [String: String], rationale: String, hintsUsed: Int) {
            self.allocations = allocations; self.dropResponse = dropResponse; self.answers = answers; self.rationale = rationale; self.hintsUsed = hintsUsed
        }

        /// Allocations in the scenario's instrument order.
        public var orderedAllocations: [(id: String, amount: Cents)] { instrumentIds.compactMap { id in allocations[id].map { (id, $0) } } }
        public var totalAllocated: Int { allocations.values.reduce(0) { $0 + $1.rawValue } }
    }

    public static func emptySubmission() -> Submission { Submission(allocations: [:], dropResponse: "hold", answers: [:], rationale: "", hintsUsed: 0) }

    public static func validate(_ input: JSONValue?, draft: Bool = false) -> DomainResult<Submission> {
        let lineMax = draft ? draftLineMax : capital
        guard case .object(let o)? = input else { return fail(.validation, "The plan is missing or unreadable") }
        guard case .object(let raw)? = o["allocations"] else { return fail(.validation, "The investments are unreadable", field: "allocations") }
        var allocations: [String: Cents] = [:]
        for key in raw.keys.sorted(by: { (instrumentIds.firstIndex(of: $0) ?? 99, $0) < (instrumentIds.firstIndex(of: $1) ?? 99, $1) }) {
            guard instrumentIds.contains(key) else { return fail(.validation, "An investment is not one of the listed choices", field: "allocations") }
            guard let amount = ExerciseRules.integer(raw[key]), amount >= 0, amount <= lineMax else { return fail(.invalidAmount, "Enter an amount from $0 to \(MoneyFormat.string(Cents(lineMax)))", field: key) }
            if amount > 0 { allocations[key] = Cents(amount) }
        }
        if !draft && allocations.values.reduce(0, { $0 + $1.rawValue }) > capital { return fail(.invalidAmount, "The amounts add up to more than the money available", field: "allocations") }
        guard case .string(let response)? = o["dropResponse"], ["hold", "rebalance", "sell_to_cash"].contains(response) else { return fail(.validation, "Choose what to do if the market drops", field: "dropResponse") }
        let answers: [String: String]
        switch ExerciseRules.answers(o["answers"], questions: questions) {
        case .failure(let e): return .failure(e)
        case .success(let a): answers = a
        }
        guard case .string(let rationale)? = o["rationale"] else { return fail(.validation, "The explanation is unreadable", field: "rationale") }
        if rationale.utf16.count > rationaleMax { return fail(.validation, "Keep the explanation under 2,000 characters", field: "rationale") }
        guard let hints = ExerciseRules.integer(o["hintsUsed"]), (0...hintCount).contains(hints) else { return fail(.validation, "The hint count is invalid", field: "hintsUsed") }
        return .success(Submission(allocations: allocations, dropResponse: response, answers: answers, rationale: rationale, hintsUsed: hints))
    }

    // MARK: Mix

    public struct Mix: Sendable, Hashable {
        public struct Slice: Sendable, Hashable { public var key: String; public var label: String; public var value: Cents; public var weightBps: Int }
        public var allocated: Cents
        public var uninvested: Cents
        public var stockShareBps: Int
        public var bondShareBps: Int
        public var cashShareBps: Int
        public var slices: [Slice]
        public var meaningfulClasses: [MarketData.AssetClass]
        public var largestStock: (instrument: MarketData.Instrument, weightBps: Int)?
        public var weightedExpenseRatioBps: Int

        public static func == (a: Mix, b: Mix) -> Bool {
            a.allocated == b.allocated && a.uninvested == b.uninvested && a.slices == b.slices && a.meaningfulClasses == b.meaningfulClasses
                && a.largestStock?.instrument.id == b.largestStock?.instrument.id && a.largestStock?.weightBps == b.largestStock?.weightBps && a.weightedExpenseRatioBps == b.weightedExpenseRatioBps
        }
        public func hash(into h: inout Hasher) { h.combine(allocated); h.combine(slices) }
    }

    static func isStock(_ c: MarketData.AssetClass) -> Bool { c == .usEquity || c == .internationalEquity }

    public static func mix(_ s: Submission, capital cap: Cents = Cents(capital)) -> Mix {
        var byClass: [(MarketData.AssetClass, Int)] = []
        var allocated = 0, costWeighted = 0
        var largest: (instrument: MarketData.Instrument, weightBps: Int)?
        for (id, amount) in s.orderedAllocations {
            guard let instrument = MarketData.instrument(id), amount.rawValue > 0 else { continue }
            allocated += amount.rawValue
            if let i = byClass.firstIndex(where: { $0.0 == instrument.assetClass }) { byClass[i].1 += amount.rawValue } else { byClass.append((instrument.assetClass, amount.rawValue)) }
            costWeighted += amount.rawValue * (instrument.expenseRatioBps ?? 0)
            if instrument.type == .stock {
                let w = MoneyMath.ratioBps(amount, cap)
                if largest == nil || w > largest!.weightBps { largest = (instrument, w) }
            }
        }
        let uninvested = max(0, cap.rawValue - allocated)
        func share(_ c: Int) -> Int { MoneyMath.ratioBps(Cents(c), cap) }
        func total(_ c: MarketData.AssetClass) -> Int { byClass.first { $0.0 == c }?.1 ?? 0 }
        let labels = LearningCatalog.standard.assetClassLabels
        var slices = byClass.map { Mix.Slice(key: $0.0.rawValue, label: labels[$0.0.rawValue] ?? $0.0.rawValue, value: Cents($0.1), weightBps: share($0.1)) }
        if uninvested > 0 { slices.append(Mix.Slice(key: "uninvested", label: "Uninvested cash", value: Cents(uninvested), weightBps: share(uninvested))) }
        slices = JS.stableSorted(slices) { $0.value > $1.value }
        return Mix(allocated: Cents(allocated), uninvested: Cents(uninvested), stockShareBps: share(total(.usEquity) + total(.internationalEquity)),
                   bondShareBps: share(total(.bonds)), cashShareBps: share(total(.cashEquivalent) + uninvested), slices: slices,
                   meaningfulClasses: byClass.filter { share($0.1) >= meaningfulShareBps }.map(\.0), largestStock: largest,
                   weightedExpenseRatioBps: allocated > 0 ? JS.round(Double(costWeighted) / Double(allocated)) : 0)
    }

    // MARK: Simulation

    public struct Trade: Codable, Sendable, Hashable { public var instrumentId: String; public var side: String; public var quantityUnits: Int; public var priceCents: Cents; public var amount: Cents; public var transactionId: String }
    public struct MonthPoint: Codable, Sendable, Hashable { public var date: SimDate; public var value: Cents; public var stockShareBps: Int }
    public struct Point: Codable, Sendable, Hashable { public var date: SimDate; public var value: Cents }
    public struct Holding: Codable, Sendable, Hashable { public var instrumentId: String; public var quantityUnits: Int; public var value: Cents }
    public struct Ending: Codable, Sendable, Hashable { public var value: Cents; public var gain: Cents; public var cash: Cents; public var holdings: [Holding] }
    public struct Accounts: Codable, Sendable, Hashable { public var cash: String; public var holdings: String }
    public struct Period: Codable, Sendable, Hashable { public var from: SimDate; public var to: SimDate }

    public struct Outcome: Codable, Sendable, Hashable {
        public var challengeId: String
        public var accountIds: Accounts
        public var purchases: [Trade]
        public var uninvested: Cents
        public var months: [MonthPoint]
        public var peak: Point
        public var low: Point
        public var maxDrawdownBps: Int
        public var dropResponse: String
        public var dropTrades: [Trade]
        public var payouts: Cents
        public var ending: Ending
        public var period: Period
    }

    /// The last trading day of a scenario month (1-based).
    public static func monthClose(_ d: Definition, _ month: Int) -> SimDate {
        var date = d.startDate.monthKey.adding(months: month - 1).endDate
        while !MarketData.isTradingDay(date) { date = date.adding(days: -1) }
        return date
    }

    /// Prices per instrument: index 0 is the start price, then each month-end close.
    public static func scenarioPrices(_ d: Definition) -> [String: [Cents]] {
        var table: [String: [Cents]] = [:]
        for i in d.instruments {
            var prices = [i.startPriceCents]
            for bps in i.monthlyReturnsBps { prices.append(Cents(max(1, MoneyMath.applyRatio(prices.last!, 10_000 + bps, 10_000).rawValue))) }
            table[i.instrumentId] = prices
        }
        return table
    }

    static func unitsFor(_ amount: Int, _ price: Cents) -> Int {
        let n = amount * Holdings.shareScale
        return n >= 0 ? n / price.rawValue : -((-n + price.rawValue - 1) / price.rawValue)
    }

    public static func simulate(_ initial: LedgerState, _ s: Submission, challengeId: String, recordedAt: String, _ d: Definition = definition) -> DomainResult<(ledger: LedgerState, outcome: Outcome)> {
        let start = d.startDate
        let ids = Accounts(cash: "\(challengeId):brokerage", holdings: "\(challengeId):holdings")
        var p = ChallengePoster(ledger: initial, challengeId: challengeId, recordedAt: recordedAt)
        let accounts = [
            ExerciseRules.challengeAccount(challengeId, "brokerage", "Challenge Brokerage Account", .brokerageCash, openedOn: start, institution: "Sandbox Brokerage (challenge)"),
            ExerciseRules.challengeAccount(challengeId, "holdings", "Challenge Brokerage Account — holdings", .securities, openedOn: start, parent: ids.cash, institution: "Sandbox Brokerage (challenge)"),
        ]
        if case .failure(let e) = p.open(accounts) { return .failure(e) }
        let prices = scenarioPrices(d)
        func priceAt(_ id: String, _ month: Int) -> Cents { prices[id]![month] }
        var unitOrder: [String] = []
        var units: [String: Int] = [:]
        var cash = d.capital.rawValue

        func trade(_ id: String, _ side: String, _ quantity: Int, _ month: Int, _ date: SimDate, _ why: String) -> DomainResult<Trade?> {
            guard quantity > 0 else { return .success(nil) }
            let price = priceAt(id, month)
            let amount = Holdings.extendedValue(quantityUnits: quantity, priceCents: price)
            guard amount.rawValue > 0 else { return .success(nil) }
            let symbol = MarketData.instrument(id)?.symbol ?? id
            let action: FinancialCommand.Action = side == "buy"
                ? .investmentBuy(cashAccountId: ids.cash, securitiesAccountId: ids.holdings, instrumentId: id, quantityUnits: quantity, priceCents: price, fee: .zero)
                : .investmentSell(cashAccountId: ids.cash, securitiesAccountId: ids.holdings, instrumentId: id, quantityUnits: quantity, priceCents: price, fee: .zero)
            switch p.post(action, date, description: "\(side == "buy" ? "Buy" : "Sell") \(symbol) (\(why))") {
            case .failure(let e): return .failure(e)
            case .success(let txn):
                if units[id] == nil { unitOrder.append(id) }
                units[id, default: 0] += side == "buy" ? quantity : -quantity
                cash += side == "buy" ? -amount.rawValue : amount.rawValue
                return .success(Trade(instrumentId: id, side: side, quantityUnits: quantity, priceCents: price, amount: amount, transactionId: txn))
            }
        }

        if case .failure(let e) = p.post(.openingBalance(accountId: ids.cash, amount: d.capital), start, description: "Scenario capital to invest") { return .failure(e) }
        var purchases: [Trade] = []
        for i in d.instruments {
            let amount = s.allocations[i.instrumentId]?.rawValue ?? 0
            guard amount > 0 else { continue }
            switch trade(i.instrumentId, "buy", unitsFor(min(amount, cash), i.startPriceCents), 0, start, "opening purchase") {
            case .failure(let e): return .failure(e)
            case .success(let t): if let t { purchases.append(t) }
            }
        }
        let uninvested = cash

        func valueAt(_ month: Int) -> (value: Int, stockShareBps: Int) {
            var value = cash, stocks = 0
            for id in unitOrder {
                let held = units[id] ?? 0
                guard held > 0 else { continue }
                let v = Holdings.extendedValue(quantityUnits: held, priceCents: priceAt(id, month)).rawValue
                value += v
                if let c = MarketData.instrument(id)?.assetClass, isStock(c) { stocks += v }
            }
            return (value, MoneyMath.ratioBps(Cents(stocks), Cents(value)))
        }

        let v0 = valueAt(0)
        var months = [MonthPoint(date: start, value: Cents(v0.value), stockShareBps: v0.stockShareBps)]
        var dropTrades: [Trade] = []
        var payouts = 0
        let monthCount = d.instruments.map(\.monthlyReturnsBps.count).min() ?? 0
        if monthCount >= 1 {
            for month in 1...monthCount {
                let date = monthClose(d, month)
                for i in d.instruments {
                    let held = units[i.instrumentId] ?? 0
                    guard let payout = i.monthlyPayoutBps, payout != 0, held > 0 else { continue }
                    let amount = MoneyMath.applyRatio(Holdings.extendedValue(quantityUnits: held, priceCents: priceAt(i.instrumentId, month)), payout, 10_000)
                    guard amount.rawValue > 0 else { continue }
                    if case .failure(let e) = p.post(.dividend(cashAccountId: ids.cash, instrumentId: i.instrumentId, amount: amount), date, description: "\(MarketData.instrument(i.instrumentId)?.symbol ?? i.instrumentId) interest dividend") { return .failure(e) }
                    cash += amount.rawValue
                    payouts += amount.rawValue
                }
                if month == d.dropMonth && s.dropResponse != "hold" {
                    let planned = s.dropResponse == "sell_to_cash" ? sellToCash(unitOrder, units) : rebalanceTrades(s, d, unitOrder: unitOrder, units: units, cash: cash, month: month, priceAt: priceAt, totalValue: valueAt(month).value)
                    for t in planned {
                        let quantity = t.allCash ? unitsFor(cash, priceAt(t.instrumentId, month)) : t.quantityUnits
                        switch trade(t.instrumentId, t.side, quantity, month, date, s.dropResponse == "rebalance" ? "rebalancing at the low point" : "selling stocks at the low point") {
                        case .failure(let e): return .failure(e)
                        case .success(let done): if let done { dropTrades.append(done) }
                        }
                    }
                }
                let v = valueAt(month)
                months.append(MonthPoint(date: date, value: Cents(v.value), stockShareBps: v.stockShareBps))
            }
        }

        var peak = months[0], low = months[0], high = months[0]
        var maxDrawdown = 0
        for point in months {
            if point.value > peak.value { peak = point }
            if point.value < low.value { low = point }
            if point.value > high.value { high = point }
            maxDrawdown = max(maxDrawdown, MoneyMath.ratioBps(high.value - point.value, high.value))
        }
        let last = months.last!
        let holdings = JS.stableSorted(unitOrder.compactMap { id -> Holding? in
            let held = units[id] ?? 0
            return held > 0 ? Holding(instrumentId: id, quantityUnits: held, value: Holdings.extendedValue(quantityUnits: held, priceCents: priceAt(id, monthCount))) : nil
        }) { $0.value > $1.value }
        let outcome = Outcome(challengeId: challengeId, accountIds: ids, purchases: purchases, uninvested: Cents(uninvested), months: months,
                              peak: Point(date: peak.date, value: peak.value), low: Point(date: low.date, value: low.value), maxDrawdownBps: maxDrawdown,
                              dropResponse: s.dropResponse, dropTrades: dropTrades, payouts: Cents(payouts),
                              ending: Ending(value: last.value, gain: Cents(last.value.rawValue - d.capital.rawValue), cash: Cents(cash), holdings: holdings),
                              period: Period(from: start, to: last.date))
        return .success((p.ledger, outcome))
    }

    struct PlannedTrade { var instrumentId: String; var side: String; var quantityUnits: Int; var allCash = false }

    static func sellToCash(_ order: [String], _ units: [String: Int]) -> [PlannedTrade] {
        var trades: [PlannedTrade] = []
        for id in order {
            let held = units[id] ?? 0
            if held > 0, let c = MarketData.instrument(id)?.assetClass, isStock(c) { trades.append(PlannedTrade(instrumentId: id, side: "sell", quantityUnits: held)) }
        }
        if !trades.isEmpty { trades.append(PlannedTrade(instrumentId: "SBXM", side: "buy", quantityUnits: 0, allCash: true)) }
        return trades
    }

    static func rebalanceTrades(_ s: Submission, _ d: Definition, unitOrder: [String], units: [String: Int], cash: Int, month: Int, priceAt: (String, Int) -> Cents, totalValue: Int) -> [PlannedTrade] {
        var sells: [PlannedTrade] = []
        var buys: [(id: String, amount: Int)] = []
        var available = cash
        for i in d.instruments {
            let id = i.instrumentId
            let price = priceAt(id, month)
            let target = MoneyMath.applyRatio(Cents(totalValue), s.allocations[id]?.rawValue ?? 0, d.capital.rawValue).rawValue
            let current = Holdings.extendedValue(quantityUnits: units[id] ?? 0, priceCents: price).rawValue
            if current > target {
                let quantity = min(units[id] ?? 0, unitsFor(current - target, price))
                if quantity > 0 {
                    sells.append(PlannedTrade(instrumentId: id, side: "sell", quantityUnits: quantity))
                    available += Holdings.extendedValue(quantityUnits: quantity, priceCents: price).rawValue
                }
            } else if target > current {
                buys.append((id, target - current))
            }
        }
        let keepCash = MoneyMath.applyRatio(Cents(totalValue), max(0, d.capital.rawValue - s.totalAllocated), d.capital.rawValue).rawValue
        let spendable = max(0, available - keepCash)
        let wanted = buys.reduce(0) { $0 + $1.amount }
        var planned = sells
        for b in buys {
            let amount = wanted > spendable ? MoneyMath.applyRatio(Cents(b.amount), spendable, wanted).rawValue : b.amount
            let quantity = unitsFor(amount, priceAt(b.id, month))
            if quantity > 0 { planned.append(PlannedTrade(instrumentId: b.id, side: "buy", quantityUnits: quantity)) }
        }
        return planned
    }

    public struct Comparison: Codable, Sendable, Hashable {
        public var hold: Cents
        public var rebalance: Cents
        public var sellToCash: Cents
        enum CodingKeys: String, CodingKey { case hold, rebalance, sellToCash = "sell_to_cash" }
    }

    /// The same opening portfolio's year-end value under each drop response, on scratch ledgers.
    public static func compareDropResponses(_ s: Submission, _ d: Definition = definition) -> Comparison? {
        var values: [String: Cents] = [:]
        for response in ["hold", "rebalance", "sell_to_cash"] {
            guard let ledger = ExerciseRules.scratchLedger(d.startDate) else { return nil }
            var copy = s
            copy.dropResponse = response
            guard case .success(let r) = simulate(ledger, copy, challengeId: "compare-\(response)", recordedAt: "\(d.startDate)T00:00:00.000Z", d) else { return nil }
            values[response] = r.outcome.ending.value
        }
        return Comparison(hold: values["hold"]!, rebalance: values["rebalance"]!, sellToCash: values["sell_to_cash"]!)
    }

    public static func preview(_ s: Submission, _ d: Definition = definition) -> Outcome? {
        guard let ledger = ExerciseRules.scratchLedger(d.startDate),
              case .success(let r) = simulate(ledger, s, challengeId: "preview", recordedAt: "\(d.startDate)T00:00:00.000Z", d) else { return nil }
        return r.outcome
    }

    // MARK: Evaluation

    public struct Evaluation: Codable, Sendable, Hashable {
        public var exerciseId: String
        public var exerciseVersion: Int
        public var score: Int
        public var maxScore: Int
        public var level: MasteryLevel
        public var passed: Bool
        public var headline: String
        public var criteria: [CriterionResult]
        public var reasoning: [ReasoningResult]
        public var comparison: Comparison?
        public var consequences: [String]
        public var nextSteps: [String]

        public func encode(to encoder: Encoder) throws {
            var c = encoder.container(keyedBy: CodingKeys.self)
            try c.encode(exerciseId, forKey: .exerciseId); try c.encode(exerciseVersion, forKey: .exerciseVersion); try c.encode(score, forKey: .score)
            try c.encode(maxScore, forKey: .maxScore); try c.encode(level, forKey: .level); try c.encode(passed, forKey: .passed); try c.encode(headline, forKey: .headline)
            try c.encode(criteria, forKey: .criteria); try c.encode(reasoning, forKey: .reasoning)
            try c.encode(comparison, forKey: .comparison) // null when unavailable, as in TS
            try c.encode(consequences, forKey: .consequences); try c.encode(nextSteps, forKey: .nextSteps)
        }
    }

    public static func evaluate(_ s: Submission, _ o: Outcome, _ d: Definition = definition, comparison provided: Comparison?? = nil) -> Evaluation {
        let comparison: Comparison? = provided ?? compareDropResponses(s, d)
        let money = { (c: Int) in MoneyFormat.string(Cents(c)) }
        let pct = { (bps: Int) in MoneyMath.formatRate(bps, digits: 0) }
        let labels = LearningCatalog.standard.assetClassLabels
        let dropLabels = LearningCatalog.standard.exercises.dropResponseLabels
        let mix = mix(s, capital: d.capital)
        let minShare = d.riskProfile.stockShareBps.min, maxShare = d.riskProfile.stockShareBps.max
        var criteria: [CriterionResult] = []

        do {
            var feedback: [String] = []
            let classes = mix.meaningfulClasses.count
            let largest = mix.largestStock?.weightBps ?? 0
            let score = (classes >= 3 ? 10 : classes == 2 ? 5 : 0) + (largest <= singleStockGuidelineBps ? 10 : largest <= singleStockLimitBps ? 5 : 0)
            if classes == 0 { feedback.append("Nothing was invested, so there is nothing to diversify.") }
            else { feedback.append("The portfolio spans \(classes) asset class\(classes == 1 ? "" : "es") with at least \(pct(500)) each: \(mix.meaningfulClasses.map { labels[$0.rawValue] ?? $0.rawValue }.joined(separator: ", ")).") }
            if classes > 0 && classes < 3 { feedback.append("Adding international stocks or bonds spreads the risk: different asset classes tend to rise and fall at different times.") }
            if let l = mix.largestStock, largest > singleStockGuidelineBps {
                feedback.append("\(l.instrument.symbol) alone is \(pct(largest)) of the money. This exercise uses \(pct(singleStockGuidelineBps)) as a guideline for any single company: one company’s bad news can hurt badly, and index funds already hold thousands of companies.")
            } else if let l = mix.largestStock {
                feedback.append("The largest single company, \(l.instrument.symbol), is \(pct(largest)) of the money: within the \(pct(singleStockGuidelineBps)) guideline.")
            }
            criteria.append(CriterionResult("diversification", "Diversification", skill: "portfolio-construction", score: score, max: 20, feedback: feedback))
        }
        do {
            var feedback: [String] = []
            let share = mix.stockShareBps
            let off = share < minShare ? minShare - share : share > maxShare ? share - maxShare : 0
            let score = off == 0 ? 20 : off <= 1_000 ? 12 : off <= 2_000 ? 5 : 0
            feedback.append("\(pct(share)) in stocks, \(pct(mix.bondShareBps)) in bonds and \(pct(mix.cashShareBps)) in cash or the money market fund. Jordan’s \(d.riskProfile.label.lowercased()) profile fits about \(pct(minShare)) to \(pct(maxShare)) in stocks.")
            if share > maxShare { feedback.append("More stocks meant a deeper fall: the portfolio dropped as much as \(MoneyMath.formatRate(o.maxDrawdownBps, digits: 1)) from its high, more than Jordan said they were comfortable with.") }
            if share < minShare { feedback.append("Fewer stocks means a smoother ride but less expected growth over Jordan’s 12 years. Too little risk is a risk too.") }
            if off == 0 { feedback.append("The worst fall from a high was \(MoneyMath.formatRate(o.maxDrawdownBps, digits: 1)), within what Jordan said they could sit through.") }
            criteria.append(CriterionResult("risk_fit", "Fit to the risk profile", skill: "portfolio-construction", score: score, max: 20, feedback: feedback))
        }
        do {
            var feedback: [String] = []
            let idle = JS.round(Double(mix.uninvested.rawValue * 10_000) / Double(d.capital.rawValue))
            let score = idle <= 500 ? 10 : idle <= 2_000 ? 5 : 0
            feedback.append(mix.uninvested.rawValue > 0 ? "\(money(mix.uninvested.rawValue)) (\(pct(idle))) was left as uninvested cash, earning nothing." : "Every dollar was invested.")
            if idle > 500 { feedback.append("Jordan’s emergency fund is already in savings, so this money can be invested. If you want something steady, the money market fund at least pays interest.") }
            if mix.allocated.rawValue > 0 {
                feedback.append("Yearly fund costs: about \(MoneyMath.formatRate(mix.weightedExpenseRatioBps, digits: 2)) of the invested money, or \(money(JS.round(Double(mix.allocated.rawValue * mix.weightedExpenseRatioBps) / 10_000))) a year. Low-cost index funds keep this small.")
            }
            criteria.append(CriterionResult("invested", "Money put to work", skill: "investing-fundamentals", score: score, max: 10, feedback: feedback))
        }
        let hadStocks = mix.stockShareBps > 0
        do {
            var feedback: [String] = []
            let response = s.dropResponse
            let score = !hadStocks ? 25 : response == "rebalance" ? 25 : response == "hold" ? 20 : 0
            if d.dropMonth < o.months.count {
                let lowPoint = o.months[d.dropMonth]
                feedback.append("At the low point on \(lowPoint.date.formatted()) the portfolio was worth \(money(lowPoint.value.rawValue)), with \(pct(lowPoint.stockShareBps)) in stocks.")
            }
            if !hadStocks { feedback.append("With no stocks, the drop did not touch this portfolio, so there was nothing to decide.") }
            else if response == "sell_to_cash" { feedback.append("Selling at the low point turned a temporary fall into a permanent loss, and the money missed the recovery that followed.") }
            else if response == "hold" { feedback.append("Holding kept the plan intact and the portfolio recovered with the market. Rebalancing would also have bought stocks while they were cheap.") }
            else { feedback.append("Rebalancing sold what had held up and bought stocks while they were down, restoring the risk level Jordan chose.") }
            if let c = comparison, hadStocks {
                feedback.append("By December 31 the same opening portfolio was worth \(money(c.rebalance.rawValue)) if rebalanced, \(money(c.hold.rawValue)) if held, and \(money(c.sellToCash.rawValue)) if the stocks were sold at the low point.")
            }
            feedback.append("This scenario recovers within the year. Real recoveries can take much longer, which is why the time horizon matters.")
            criteria.append(CriterionResult("drop_response", "Response to the drop", skill: "portfolio-construction", score: score, max: 25, feedback: feedback))
        }
        let reasoning = ExerciseRules.reasoning(d.reasoning, s.answers)
        do {
            var feedback: [String] = []
            let correct = reasoning.filter(\.correct).count
            var score = correct * 5
            feedback.append("\(correct) of \(reasoning.count) questions answered correctly.")
            if ExerciseRules.trimmedLength(s.rationale) >= d.rationaleMinLength {
                score += 10
                feedback.append("You explained your plan in your own words. Your explanation is saved with this attempt for review; it is not graded automatically.")
            } else {
                feedback.append("Write at least \(d.rationaleMinLength) characters explaining your plan.")
            }
            criteria.append(CriterionResult("reasoning", "Reasoning", skill: "financial-reasoning", score: score, max: 25, feedback: feedback))
        }

        let score = criteria.reduce(0) { $0 + $1.score }
        let maxScore = criteria.reduce(0) { $0 + $1.max }
        let panicSold = hadStocks && s.dropResponse == "sell_to_cash"
        let concentrated = (mix.largestStock?.weightBps ?? 0) > singleStockGateBps
        var level = MasteryLevel.forScore(score)
        if (panicSold || concentrated) && (level == .mastered || level == .proficient) { level = .developing }
        let passed = level == .proficient || level == .mastered

        var consequences = [
            "Invested \(money(mix.allocated.rawValue)) of \(money(d.capital.rawValue)) on \(d.startDate.formatted()).",
            "Lowest month-end value: \(money(o.low.value.rawValue)) on \(o.low.date.formatted()). Highest: \(money(o.peak.value.rawValue)) on \(o.peak.date.formatted()).",
        ]
        if !o.dropTrades.isEmpty { consequences.append("\(o.dropTrades.count) trade\(o.dropTrades.count == 1 ? " was" : "s were") made at the low point: \((dropLabels[s.dropResponse] ?? s.dropResponse).lowercased()).") }
        if o.payouts.rawValue > 0 { consequences.append("The money market fund paid \(money(o.payouts.rawValue)) of interest in cash.") }
        let gain = o.ending.gain.rawValue
        consequences.append("Ending value on \(o.period.to.formatted()): \(money(o.ending.value.rawValue)), \(gain >= 0 ? "a gain" : "a loss") of \(money(abs(gain))) for the year (simulated).")

        let weakest = ExerciseRules.weakest(criteria)
        let nextSteps = [
            passed ? "Try a different mix, such as more bonds or more international stocks, and compare how deep the fall went." : "Focus on “\(weakest.label)” first, then retry. Your previous attempts stay saved for comparison.",
            "Use the same ideas in the investing simulator: the Allocation panel shows your own account’s mix.",
        ]
        let headline = passed
            ? (level == .mastered ? "Excellent: a diversified mix that fits Jordan, and a calm plan for the drop." : "Solid portfolio. You have shown the core habits of a diversified investor.")
            : (panicSold ? "Not there yet: selling at the low point locked in the loss." : concentrated ? "Not there yet: too much rides on a single company." : "Good start. A few changes would make this portfolio fit Jordan better.")
        return Evaluation(exerciseId: d.id, exerciseVersion: d.version, score: score, maxScore: maxScore, level: level, passed: passed, headline: headline,
                          criteria: criteria, reasoning: reasoning, comparison: comparison, consequences: consequences, nextSteps: nextSteps)
    }
}
