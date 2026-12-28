import FinanceDomain

/// The learner's job: employer, take-home pay per paycheck and pay schedule.
///
/// The simulation pays wages through a recurring income rule that the clock posts on each payday
/// (`SimulationClock.advance`). Editing the job changes that rule **from the next payday on**: past
/// paychecks are ledger transactions and are never touched, and the next payday stays where it was,
/// so a change never pays twice or skips a paycheck that was already due.
extension AppDocument {
    public enum PaySchedule: Int, CaseIterable, Sendable, Hashable {
        case weekly = 7
        case everyTwoWeeks = 14
        case everyFourWeeks = 28

        public var label: String {
            switch self {
            case .weekly: return "Weekly"
            case .everyTwoWeeks: return "Every two weeks"
            case .everyFourWeeks: return "Every four weeks"
            }
        }
        public var paychecksPerYear: Int { 364 / rawValue }
    }

    public static let payrollRuleId = "payroll"
    public static let paycheckMax: Cents = 100_000_00

    public struct Employment: Hashable, Sendable {
        public var employer: String
        public var takeHomePerPaycheck: Cents
        public var schedule: PaySchedule?
        public var everyDays: Int
        public var accountId: AccountId
        /// The first payday after today.
        public var nextPayday: SimDate
        /// Take-home pay over a year at this rate (an estimate: paychecks per year × amount).
        public var takeHomePerYear: Cents
    }

    /// First payday strictly after `day` for a rule.
    static func nextPayday(_ rule: RecurringIncomeRule, after day: SimDate) -> SimDate {
        let offset = SimDate.daysBetween(rule.anchorDate, day)
        if offset < 0 { return rule.anchorDate }
        return rule.anchorDate.adding(days: (offset / rule.everyDays + 1) * rule.everyDays)
    }

    public var employment: Employment? {
        guard let rule = recurring.first(where: { $0.id == Self.payrollRuleId }) else { return nil }
        let perYear = 364 / max(1, rule.everyDays)
        return Employment(employer: rule.payer, takeHomePerPaycheck: rule.amount, schedule: PaySchedule(rawValue: rule.everyDays),
                          everyDays: rule.everyDays, accountId: rule.accountId, nextPayday: Self.nextPayday(rule, after: today),
                          takeHomePerYear: Cents(rule.amount.rawValue * perYear))
    }

    public mutating func updateEmployment(employer rawEmployer: String, takeHomePerPaycheck: Cents, schedule: PaySchedule, now: String) -> DomainResult<Employment> {
        guard let index = recurring.firstIndex(where: { $0.id == Self.payrollRuleId }) else {
            return .failure(DomainError(.notFound, "This simulation has no job to edit"))
        }
        let employer = rawEmployer.trimmingCharacters(in: .whitespacesAndNewlines)
        if employer.isEmpty { return .failure(DomainError(.validation, "Enter the employer’s name", field: "employer")) }
        if employer.utf16.count > 60 { return .failure(DomainError(.validation, "Keep the employer’s name to 60 characters or fewer", field: "employer")) }
        if !takeHomePerPaycheck.isSafe || takeHomePerPaycheck <= .zero || takeHomePerPaycheck > Self.paycheckMax {
            return .failure(DomainError(.invalidAmount, "Enter take-home pay between $0.01 and $100,000 per paycheck", field: "amount"))
        }
        let old = recurring[index]
        var rule = old
        rule.payer = employer
        rule.amount = takeHomePerPaycheck
        if schedule.rawValue != old.everyDays {
            // Keep the next payday; the new interval starts from it.
            rule.anchorDate = Self.nextPayday(old, after: today)
            rule.everyDays = schedule.rawValue
        }
        guard rule != old else { return .success(employment!) }
        recurring[index] = rule
        appendAudit(at: now, type: "employment.updated",
                    summary: "Job updated from \(Self.nextPayday(rule, after: today)): \(employer), \(takeHomePerPaycheck.rawValue) cents every \(rule.everyDays) days")
        return .success(employment!)
    }
}
