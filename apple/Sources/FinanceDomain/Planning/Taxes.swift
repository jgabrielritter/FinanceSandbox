import Foundation

/// Versioned U.S. tax rulesets and the payroll and capital-gains estimators built on them.
///
/// Every estimate names its ruleset (id, tax year, jurisdiction, source) so a figure is never shown
/// without its assumptions. Rulesets are data: a new tax year is a new entry, and old entries are
/// kept so saved what-if models and scenarios still reproduce. State tax is a single flat
/// illustrative rate chosen by the learner, because real state systems vary too much to model here.
/// These are educational estimates, not tax advice or a tax return.
public enum TaxRules {
    public enum FilingStatus: String, Codable, Sendable, CaseIterable, Hashable {
        case single
        case marriedJointly = "married_jointly"

        public var label: String { self == .single ? "Single" : "Married filing jointly" }
    }

    public struct Schedule: Hashable, Sendable {
        public var standardDeduction: Cents
        /// Ordinary income brackets (upper bounds; nil for the top bracket).
        public var brackets: [TakeHome.Bracket]
        /// Long-term capital gains: 0% up to `ltcgZeroUpTo`, 15% up to `ltcgFifteenUpTo`, then 20% (taxable income).
        public var ltcgZeroUpTo: Cents
        public var ltcgFifteenUpTo: Cents
        /// Additional Medicare tax (0.9%) applies to wages above this.
        public var additionalMedicareThreshold: Cents
    }

    public struct Ruleset: Hashable, Sendable, Identifiable {
        public var id: String
        public var taxYear: Int
        public var jurisdiction: String
        public var source: String
        /// True when the figures are simplified or not confirmed against official tables.
        public var illustrative: Bool
        public var socialSecurityRateBps: BasisPoints
        public var socialSecurityWageBase: Cents
        public var medicareRateBps: BasisPoints
        public var additionalMedicareRateBps: BasisPoints
        public var single: Schedule
        public var marriedJointly: Schedule

        public func schedule(_ status: FilingStatus) -> Schedule { status == .single ? single : marriedJointly }
    }

    private static func brackets(_ bounds: [Int], _ rates: [Int] = [1000, 1200, 2200, 2400, 3200, 3500, 3700]) -> [TakeHome.Bracket] {
        rates.enumerated().map { index, rate in TakeHome.Bracket(upTo: index < bounds.count ? Cents(bounds[index]) : nil, rateBps: rate) }
    }

    /// Tax year 2025, as amended by the 2025 reconciliation act (the figures the existing paycheck exercise uses).
    public static let us2025 = Ruleset(
        id: "us-federal-2025-v1", taxYear: 2025, jurisdiction: "United States (federal)",
        source: "IRS 2025 brackets and standard deduction as amended in July 2025; SSA 2025 wage base ($176,100).",
        illustrative: false, socialSecurityRateBps: 620, socialSecurityWageBase: 17_610_000, medicareRateBps: 145, additionalMedicareRateBps: 90,
        single: Schedule(standardDeduction: 1_575_000,
                         brackets: brackets([1_192_500, 4_847_500, 10_335_000, 19_730_000, 25_052_500, 62_635_000]),
                         ltcgZeroUpTo: 4_835_000, ltcgFifteenUpTo: 53_340_000, additionalMedicareThreshold: 20_000_000),
        marriedJointly: Schedule(standardDeduction: 3_150_000,
                                 brackets: brackets([2_385_000, 9_695_000, 20_670_000, 39_460_000, 50_105_000, 75_160_000]),
                                 ltcgZeroUpTo: 9_670_000, ltcgFifteenUpTo: 60_005_000, additionalMedicareThreshold: 25_000_000)
    )

    /// Tax year 2026 (IRS Rev. Proc. 2025-32; SSA 2026 wage base $184,500).
    public static let us2026 = Ruleset(
        id: "us-federal-2026-v1", taxYear: 2026, jurisdiction: "United States (federal)",
        source: "IRS Rev. Proc. 2025-32 (tax year 2026 brackets, standard deduction and capital-gains thresholds); SSA 2026 wage base ($184,500).",
        illustrative: false, socialSecurityRateBps: 620, socialSecurityWageBase: 18_450_000, medicareRateBps: 145, additionalMedicareRateBps: 90,
        single: Schedule(standardDeduction: 1_610_000,
                         brackets: brackets([1_240_000, 5_040_000, 10_570_000, 20_177_500, 25_622_500, 64_060_000]),
                         ltcgZeroUpTo: 4_945_000, ltcgFifteenUpTo: 54_550_000, additionalMedicareThreshold: 20_000_000),
        marriedJointly: Schedule(standardDeduction: 3_220_000,
                                 brackets: brackets([2_480_000, 10_080_000, 21_140_000, 40_355_000, 51_245_000, 76_870_000]),
                                 ltcgZeroUpTo: 9_890_000, ltcgFifteenUpTo: 61_370_000, additionalMedicareThreshold: 25_000_000)
    )

    public static let all: [Ruleset] = [us2026, us2025]
    public static let current = us2026

    public static func ruleset(id: String) -> Ruleset? { all.first { $0.id == id } }
}

/// A paycheck from gross pay to take-home, with retirement contributions and an employer match.
public enum Payroll {
    public struct Input: Hashable, Sendable, Codable {
        public var grossAnnual: Cents
        public var payFrequency: Frequency
        public var filingStatus: TaxRules.FilingStatus
        public var rulesetId: String
        /// Pre-tax 401(k) contribution as a share of gross pay. Lowers income tax, not Social Security or Medicare.
        public var pretaxRetirementBps: BasisPoints
        /// Roth 401(k) contribution as a share of gross pay. Taken after tax.
        public var rothRetirementBps: BasisPoints
        /// Employer match: `matchRateBps` of each dollar contributed, on contributions up to `matchCapBps` of pay.
        public var matchRateBps: BasisPoints
        public var matchCapBps: BasisPoints
        /// Yearly pre-tax benefits such as health premiums (Section 125). Lower income and payroll taxes.
        public var pretaxBenefitsAnnual: Cents
        /// Yearly after-tax deductions (union dues, a Roth IRA by payroll, etc.).
        public var aftertaxDeductionsAnnual: Cents
        /// A flat illustrative state rate on federal taxable income. 0 for states without income tax.
        public var stateRateBps: BasisPoints

        public init(grossAnnual: Cents, payFrequency: Frequency = .biweekly, filingStatus: TaxRules.FilingStatus = .single,
                    rulesetId: String = TaxRules.current.id, pretaxRetirementBps: BasisPoints = 0, rothRetirementBps: BasisPoints = 0,
                    matchRateBps: BasisPoints = 0, matchCapBps: BasisPoints = 0, pretaxBenefitsAnnual: Cents = .zero,
                    aftertaxDeductionsAnnual: Cents = .zero, stateRateBps: BasisPoints = 400) {
            self.grossAnnual = grossAnnual
            self.payFrequency = payFrequency
            self.filingStatus = filingStatus
            self.rulesetId = rulesetId
            self.pretaxRetirementBps = pretaxRetirementBps
            self.rothRetirementBps = rothRetirementBps
            self.matchRateBps = matchRateBps
            self.matchCapBps = matchCapBps
            self.pretaxBenefitsAnnual = pretaxBenefitsAnnual
            self.aftertaxDeductionsAnnual = aftertaxDeductionsAnnual
            self.stateRateBps = stateRateBps
        }
    }

    public struct Line: Hashable, Sendable, Identifiable {
        public enum Kind: String, Sendable, Hashable {
            case federal, socialSecurity, medicare, additionalMedicare, state, pretaxRetirement, rothRetirement, pretaxBenefits, aftertaxDeductions
        }
        public var id: Kind
        public var label: String
        public var annual: Cents
        public var isTax: Bool
        public var explanation: String
    }

    public struct Estimate: Hashable, Sendable {
        public var grossAnnual: Cents
        public var federalTaxableIncome: Cents
        public var lines: [Line]
        public var totalTaxes: Cents
        public var totalDeductions: Cents
        public var netAnnual: Cents
        public var netPerPaycheck: Cents
        public var netMonthly: Cents
        public var employeeRetirement: Cents
        public var employerMatch: Cents
        public var effectiveTaxRateBps: BasisPoints
        /// The bracket rate on the next dollar of ordinary income.
        public var marginalRateBps: BasisPoints
        public var ruleset: TaxRules.Ruleset
        public var paychecksPerYear: Int
    }

    public static func estimate(_ input: Input) -> DomainResult<Estimate> {
        guard let rules = TaxRules.ruleset(id: input.rulesetId) else { return fail(.notFound, "That tax year isn’t available", field: "rulesetId") }
        if let error = PlanningMath.first(
            PlanningMath.checkAmount(input.grossAnnual, "grossAnnual", "Gross pay"),
            PlanningMath.checkAmount(input.pretaxBenefitsAnnual, "pretaxBenefitsAnnual", "Pre-tax benefits"),
            PlanningMath.checkAmount(input.aftertaxDeductionsAnnual, "aftertaxDeductionsAnnual", "After-tax deductions"),
            PlanningMath.checkRate(input.pretaxRetirementBps, "pretaxRetirementBps", "The pre-tax contribution"),
            PlanningMath.checkRate(input.rothRetirementBps, "rothRetirementBps", "The Roth contribution"),
            PlanningMath.checkRate(input.matchRateBps, "matchRateBps", "The match rate"),
            PlanningMath.checkRate(input.matchCapBps, "matchCapBps", "The match limit"),
            PlanningMath.checkRate(input.stateRateBps, "stateRateBps", "The state rate")
        ) { return .failure(error) }
        if input.pretaxRetirementBps + input.rothRetirementBps > 10_000 { return fail(.validation, "Retirement contributions can’t be more than 100% of pay", field: "pretaxRetirementBps") }
        let schedule = rules.schedule(input.filingStatus)
        let gross = input.grossAnnual
        let pretax401k = PlanningMath.percent(gross, input.pretaxRetirementBps)
        let roth = PlanningMath.percent(gross, input.rothRetirementBps)
        let benefits = min(input.pretaxBenefitsAnnual, gross)
        let ficaWages = max(.zero, gross - benefits)
        let taxable = max(.zero, gross - pretax401k - benefits - schedule.standardDeduction)
        let federal = TakeHome.progressiveTax(taxable, brackets: schedule.brackets)
        let ss = PlanningMath.percent(min(ficaWages, rules.socialSecurityWageBase), rules.socialSecurityRateBps)
        let medicare = PlanningMath.percent(ficaWages, rules.medicareRateBps)
        let extraMedicare = PlanningMath.percent(max(.zero, ficaWages - schedule.additionalMedicareThreshold), rules.additionalMedicareRateBps)
        let state = PlanningMath.percent(taxable, input.stateRateBps)
        let matched = PlanningMath.percent(gross, min(input.pretaxRetirementBps + input.rothRetirementBps, input.matchCapBps))
        let match = PlanningMath.percent(matched, input.matchRateBps)
        var lines = [
            Line(id: .federal, label: "Federal income tax (\(rules.taxYear))", annual: federal, isTax: true,
                 explanation: "Progressive: each bracket’s rate applies only to the income inside it, after pre-tax contributions and the \(MoneyFormat.string(schedule.standardDeduction, wholeDollars: true)) standard deduction."),
            Line(id: .socialSecurity, label: "Social Security", annual: ss, isTax: true,
                 explanation: "\(MoneyMath.formatRate(rules.socialSecurityRateBps, digits: 1)) of wages up to \(MoneyFormat.string(rules.socialSecurityWageBase, wholeDollars: true)). 401(k) contributions don’t reduce it."),
            Line(id: .medicare, label: "Medicare", annual: medicare, isTax: true,
                 explanation: "\(MoneyMath.formatRate(rules.medicareRateBps)) of all wages."),
        ]
        if extraMedicare > .zero {
            lines.append(Line(id: .additionalMedicare, label: "Additional Medicare", annual: extraMedicare, isTax: true,
                              explanation: "\(MoneyMath.formatRate(rules.additionalMedicareRateBps, digits: 1)) of wages above \(MoneyFormat.string(schedule.additionalMedicareThreshold, wholeDollars: true))."))
        }
        lines.append(Line(id: .state, label: "State income tax (illustrative)", annual: state, isTax: true,
                          explanation: "A flat \(MoneyMath.formatRate(input.stateRateBps)) of federal taxable income that you chose. Real state taxes differ, and some states have none."))
        if pretax401k > .zero { lines.append(Line(id: .pretaxRetirement, label: "Pre-tax 401(k)", annual: pretax401k, isTax: false, explanation: "Saved for retirement before income tax. Still yours, in your retirement account.")) }
        if roth > .zero { lines.append(Line(id: .rothRetirement, label: "Roth 401(k)", annual: roth, isTax: false, explanation: "Saved for retirement after tax; qualified withdrawals later are tax-free.")) }
        if benefits > .zero { lines.append(Line(id: .pretaxBenefits, label: "Pre-tax benefits", annual: benefits, isTax: false, explanation: "Health premiums and similar benefits taken before income and payroll taxes.")) }
        if input.aftertaxDeductionsAnnual > .zero { lines.append(Line(id: .aftertaxDeductions, label: "After-tax deductions", annual: input.aftertaxDeductionsAnnual, isTax: false, explanation: "Taken from pay after taxes.")) }
        let taxes = lines.filter(\.isTax).reduce(Cents.zero) { $0 + $1.annual }
        let deductions = lines.reduce(Cents.zero) { $0 + $1.annual }
        let net = gross - deductions
        let periods = input.payFrequency.perYear
        let marginal = schedule.brackets.first { bracket in bracket.upTo.map { taxable < $0 } ?? true }?.rateBps ?? 0
        return .success(Estimate(grossAnnual: gross, federalTaxableIncome: taxable, lines: lines, totalTaxes: taxes, totalDeductions: deductions,
                                 netAnnual: net, netPerPaycheck: MoneyMath.applyRatio(net, 1, periods), netMonthly: MoneyMath.applyRatio(net, 1, 12),
                                 employeeRetirement: pretax401k + roth, employerMatch: match,
                                 effectiveTaxRateBps: PlanningMath.bps(taxes, of: gross), marginalRateBps: marginal, ruleset: rules, paychecksPerYear: periods))
    }
}

/// Federal tax on capital gains, stacked on top of ordinary income.
public enum CapitalGains {
    public struct Result: Hashable, Sendable {
        /// Short-term gains are taxed as ordinary income.
        public var shortTermTax: Cents
        public var longTermTax: Cents
        public var totalTax: Cents
        public var longTermAtZero: Cents
        public var longTermAtFifteen: Cents
        public var longTermAtTwenty: Cents
        public var ruleset: TaxRules.Ruleset
    }

    /// `ordinaryTaxable` is taxable ordinary income after the standard deduction. Net investment income tax is not modelled.
    public static func estimate(ordinaryTaxable: Cents, shortTermGain: Cents, longTermGain: Cents, status: TaxRules.FilingStatus,
                                ruleset: TaxRules.Ruleset = TaxRules.current) -> DomainResult<Result> {
        if let error = PlanningMath.first(
            PlanningMath.checkAmount(ordinaryTaxable, "ordinaryTaxable", "Taxable income"),
            PlanningMath.checkAmount(shortTermGain, "shortTermGain", "Short-term gains"),
            PlanningMath.checkAmount(longTermGain, "longTermGain", "Long-term gains")
        ) { return .failure(error) }
        let schedule = ruleset.schedule(status)
        let base = TakeHome.progressiveTax(ordinaryTaxable, brackets: schedule.brackets)
        let withShort = TakeHome.progressiveTax(ordinaryTaxable + shortTermGain, brackets: schedule.brackets)
        let floor = ordinaryTaxable + shortTermGain
        let top = floor + longTermGain
        func slice(_ from: Cents, _ to: Cents) -> Cents { max(.zero, min(top, to) - max(floor, from)) }
        let zero = slice(.zero, schedule.ltcgZeroUpTo)
        let fifteen = slice(schedule.ltcgZeroUpTo, schedule.ltcgFifteenUpTo)
        let twenty = max(.zero, longTermGain - zero - fifteen)
        let ltTax = PlanningMath.percent(fifteen, 1_500) + PlanningMath.percent(twenty, 2_000)
        let stTax = withShort - base
        return .success(Result(shortTermTax: stTax, longTermTax: ltTax, totalTax: stTax + ltTax,
                               longTermAtZero: zero, longTermAtFifteen: fifteen, longTermAtTwenty: twenty, ruleset: ruleset))
    }
}
