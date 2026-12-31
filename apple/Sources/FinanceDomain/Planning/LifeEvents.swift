import Foundation

/// Life events placed on a what-if model's timeline: losing a job, a pay change, a new recurring
/// cost (a child, a move), a one-time expense, or a windfall. `WhatIf.project` applies them month
/// by month, and `LifeEvents.impact` compares the model with and without them, so the learner sees
/// what each event costs over time.
///
/// Timing: every event starts at the beginning of a year of the projection (year 1 is the first
/// year). Amounts are fixed in dollars (they don't rise with inflation).
public struct LifeEvent: Codable, Hashable, Sendable, Identifiable {
    public enum Kind: Codable, Hashable, Sendable {
        /// No pay (and no retirement contributions) for this many months.
        case jobLoss(months: Int)
        /// Salary and take-home change by this percentage from then on (negative for a cut).
        case payChange(bps: BasisPoints)
        /// Extra spending each month for this many months.
        case recurringCost(monthly: Cents, months: Int)
        /// A single payment out of cash.
        case oneTimeExpense(amount: Cents)
        /// A single amount into cash: an inheritance, a bonus, a gift.
        case windfall(amount: Cents)
    }

    public var id: String
    public var name: String
    /// The year of the projection it starts in, 1-based.
    public var year: Int
    public var kind: Kind

    public init(id: String, name: String, year: Int, kind: Kind) {
        self.id = id
        self.name = name
        self.year = year
        self.kind = kind
    }

    /// Ready-made events with typical illustrative amounts. The learner can change every number.
    public static let templates: [LifeEvent] = [
        LifeEvent(id: "template-job-loss", name: "Lose your job for 6 months", year: 3, kind: .jobLoss(months: 6)),
        LifeEvent(id: "template-raise", name: "A 10% raise", year: 2, kind: .payChange(bps: 1_000)),
        LifeEvent(id: "template-child", name: "Have a child", year: 4, kind: .recurringCost(monthly: 120_000, months: 18 * 12)),
        LifeEvent(id: "template-medical", name: "A $5,000 medical bill", year: 2, kind: .oneTimeExpense(amount: 500_000)),
        LifeEvent(id: "template-car", name: "Replace your car ($15,000 cash)", year: 5, kind: .oneTimeExpense(amount: 1_500_000)),
        LifeEvent(id: "template-move", name: "Move somewhere $400 a month dearer", year: 3, kind: .recurringCost(monthly: 40_000, months: 100 * 12)),
        LifeEvent(id: "template-inheritance", name: "Inherit $20,000", year: 6, kind: .windfall(amount: 2_000_000)),
    ]

    public static let maxEvents = 12

    public var summary: String {
        switch kind {
        case .jobLoss(let m): return "No pay for \(m) month\(m == 1 ? "" : "s") from year \(year)"
        case .payChange(let b): return "Pay \(b >= 0 ? "up" : "down") \(PlanningMath.formatPercent(abs(b))) from year \(year)"
        case .recurringCost(let c, let m): return "\(MoneyMathFormat.dollars(c)) a month for \(m >= 1200 ? "the rest of the projection" : "\(m) months") from year \(year)"
        case .oneTimeExpense(let a): return "\(MoneyMathFormat.dollars(a)) once in year \(year)"
        case .windfall(let a): return "\(MoneyMathFormat.dollars(a)) received in year \(year)"
        }
    }
}

/// Plain-text money for domain summaries (the app formats on screen with its own formatter).
enum MoneyMathFormat {
    static func dollars(_ c: Cents) -> String {
        let negative = c.rawValue < 0
        let v = abs(c.rawValue)
        let whole = v / 100, cents = v % 100
        var digits = String(whole)
        var groups: [String] = []
        while digits.count > 3 { groups.insert(String(digits.suffix(3)), at: 0); digits.removeLast(3) }
        groups.insert(digits, at: 0)
        return (negative ? "-$" : "$") + groups.joined(separator: ",") + (cents == 0 ? "" : String(format: ".%02d", cents))
    }
}

extension PlanningMath {
    static func formatPercent(_ bps: BasisPoints) -> String {
        bps % 100 == 0 ? "\(bps / 100)%" : "\(Double(bps) / 100)%"
    }
}

public enum LifeEvents {
    public static func validate(_ events: [LifeEvent], years: Int) -> DomainError? {
        if events.count > LifeEvent.maxEvents { return DomainError(.validation, "Use up to \(LifeEvent.maxEvents) life events", field: "events") }
        for e in events {
            if e.name.trimmingCharacters(in: .whitespaces).isEmpty || e.name.utf16.count > 60 { return DomainError(.validation, "Give each event a short name", field: "events") }
            if e.year < 1 || e.year > years { return DomainError(.validation, "“\(e.name)”: choose a year between 1 and \(years)", field: "events") }
            switch e.kind {
            case .jobLoss(let m):
                if m < 1 || m > 120 { return DomainError(.validation, "“\(e.name)”: choose 1 to 120 months", field: "events") }
            case .payChange(let b):
                if b < -9_000 || b > 10_000 { return DomainError(.validation, "“\(e.name)”: choose a change between −90% and +100%", field: "events") }
            case .recurringCost(let c, let m):
                if m < 1 || m > 1_200 { return DomainError(.validation, "“\(e.name)”: choose 1 to 1,200 months", field: "events") }
                if let error = PlanningMath.checkAmount(c, "events", "“\(e.name)”") { return error }
            case .oneTimeExpense(let a), .windfall(let a):
                if let error = PlanningMath.checkAmount(a, "events", "“\(e.name)”") { return error }
            }
        }
        return nil
    }

    /// What the events change in one month of the projection.
    struct MonthEffect {
        var noPay = false
        var extraSpending = Cents.zero
        var cashIn = Cents.zero
        var cashOut = Cents.zero
    }

    /// Pay multiplier changes that start at the beginning of `year`.
    static func payChanges(_ events: [LifeEvent], year: Int) -> [BasisPoints] {
        events.compactMap { e in
            if e.year == year, case .payChange(let b) = e.kind { return b }
            return nil
        }
    }

    static func effect(_ events: [LifeEvent], monthIndex: Int) -> MonthEffect {
        var effect = MonthEffect()
        for e in events {
            let start = (e.year - 1) * 12 + 1
            switch e.kind {
            case .jobLoss(let m): if monthIndex >= start && monthIndex < start + m { effect.noPay = true }
            case .recurringCost(let c, let m): if monthIndex >= start && monthIndex < start + m { effect.extraSpending += c }
            case .oneTimeExpense(let a): if monthIndex == start { effect.cashOut += a }
            case .windfall(let a): if monthIndex == start { effect.cashIn += a }
            case .payChange: break
            }
        }
        return effect
    }

    /// The same model with and without its life events.
    public struct Impact: Hashable, Sendable {
        public var withEvents: WhatIf.Result
        public var withoutEvents: WhatIf.Result
        public var netWorthDifference: Cents { withEvents.finalNetWorth - withoutEvents.finalNetWorth }
        public var retirementDifference: Cents { withEvents.retirementBalance - withoutEvents.retirementBalance }
        public var extraShortfallMonths: Int { withEvents.shortfallMonths - withoutEvents.shortfallMonths }
    }

    public static func impact(_ a: WhatIf.Assumptions) -> DomainResult<Impact> {
        var without = a
        without.events = []
        return WhatIf.project(a).flatMap { with in WhatIf.project(without).map { Impact(withEvents: with, withoutEvents: $0) } }
    }
}

/// Decodes a missing array as empty, so models saved before a field existed still load.
@propertyWrapper
public struct DefaultEmpty<Element: Codable & Hashable & Sendable>: Codable, Hashable, Sendable {
    public var wrappedValue: [Element]
    public init(wrappedValue: [Element] = []) { self.wrappedValue = wrappedValue }
    public init(from decoder: Decoder) throws { wrappedValue = try decoder.singleValueContainer().decode([Element].self) }
    public func encode(to encoder: Encoder) throws {
        var c = encoder.singleValueContainer()
        try c.encode(wrappedValue)
    }
}

extension KeyedDecodingContainer {
    public func decode<E>(_ type: DefaultEmpty<E>.Type, forKey key: Key) throws -> DefaultEmpty<E> {
        try decodeIfPresent(type, forKey: key) ?? DefaultEmpty()
    }
}
