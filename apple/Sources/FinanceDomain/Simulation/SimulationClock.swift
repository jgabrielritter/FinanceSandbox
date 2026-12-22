import Foundation

/// A scenario rule that posts automatically as the clock advances (payroll).
public struct RecurringIncomeRule: Codable, Hashable, Sendable, Identifiable {
    public var id: String
    public var description: String
    public var payer: String
    public var accountId: AccountId
    public var amount: Cents
    public var anchorDate: SimDate
    public var everyDays: Int
}

/// Daily investing work the clock must do (dividends, then order fills).
/// The investing engine has not been migrated yet; until it is, the clock
/// refuses to run over a ledger that holds investments rather than skip them.
public protocol InvestingDayProcessor: Sendable {
    /// Returns the ledger after the day's payouts and fills, or an error.
    func runDay(_ ledger: LedgerState, today: SimDate, now: String) -> DomainResult<(ledger: LedgerState, notes: [String])>
    /// True when the simulation has investing activity this processor must handle.
    func hasActivity(_ ledger: LedgerState) -> Bool
}

/// The stand-in used until `src/domain/markets` and `src/services/investing.ts` are ported.
public struct UnmigratedInvesting: InvestingDayProcessor {
    public var openOrderCount: Int

    public init(openOrderCount: Int) { self.openOrderCount = openOrderCount }

    public func hasActivity(_ ledger: LedgerState) -> Bool {
        openOrderCount > 0 || !Holdings.positions(ledger).isEmpty
    }

    public func runDay(_ ledger: LedgerState, today: SimDate, now: String) -> DomainResult<(ledger: LedgerState, notes: [String])> {
        .success((ledger, []))
    }
}

/// The simulation clock (`advanceClock` and `postDueCardCharges` in `src/services/operations.ts`).
public enum SimulationClock {
    public static let maxDaysPerAdvance = 92

    public struct Summary: Sendable {
        public var from: SimDate
        public var to: SimDate
        public var settled: [LedgerTransaction] = []
        public var returned: [LedgerTransaction] = []
        public var posted: [LedgerTransaction] = []
    }

    /// Posts the issuer charges due today for every open profile card. Duplicates and failures are skipped.
    public static func postDueCardCharges(_ ledger: LedgerState, today: SimDate, now: String) -> (ledger: LedgerState, posted: [LedgerTransaction]) {
        var next = ledger
        var posted: [LedgerTransaction] = []
        // JavaScript object order: the order accounts were added. Saved ledgers keep that order in the
        // document; Swift dictionaries do not, so cards are visited in id order. Charges for different
        // cards never interact, so the order changes only the transaction sequence numbers.
        let cards = ledger.accounts.values.filter { $0.scope == .profile && $0.kind == .creditCard }.sorted { $0.id < $1.id }
        for card in cards {
            for charge in CardStatements.dueCharges(next, card.id, today: today) {
                let action: FinancialCommand.Action = charge.kind == .interest
                    ? .interestCharged(accountId: card.id, amount: charge.amount)
                    : .fee(accountId: card.id, amount: charge.amount, reason: "Late payment")
                let command = FinancialCommand(action, idempotencyKey: charge.idempotencyKey, source: TransactionSource(.system), date: charge.date, description: charge.description)
                if case .success(let outcome) = TransactionProcessor.process(next, command, PostingContext(recordedAt: now, today: today)), !outcome.duplicate {
                    next = outcome.ledger
                    posted.append(outcome.transaction)
                }
            }
        }
        return (next, posted)
    }

    /// Moves the clock forward a day at a time: recurring income, due scheduled payments,
    /// card charges, investing, and month-end savings interest, each with a deterministic key.
    public static func advance(ledger start: LedgerState, recurring: [RecurringIncomeRule], from: SimDate, to target: SimDate, now: String, investing: InvestingDayProcessor) -> DomainResult<(ledger: LedgerState, summary: Summary)> {
        let days = SimDate.daysBetween(from, target)
        if days <= 0 { return fail(.invalidDate, "The simulation can only move forward in time") }
        if days > maxDaysPerAdvance { return fail(.invalidDate, "Advance at most 92 days at a time") }
        if investing is UnmigratedInvesting && investing.hasActivity(start) {
            return fail(.notYetMigrated, "This simulation has investments or open orders. Moving the clock with them is not in the native app yet; use the current app for now.")
        }
        var ledger = start
        var summary = Summary(from: from, to: target)
        func post(_ command: FinancialCommand, _ today: SimDate) {
            if case .success(let outcome) = TransactionProcessor.process(ledger, command, PostingContext(recordedAt: now, today: today)), !outcome.duplicate {
                ledger = outcome.ledger
                summary.posted.append(outcome.transaction)
            }
        }
        for i in 1...days {
            let today = from.adding(days: i)
            for rule in recurring {
                let offset = SimDate.daysBetween(rule.anchorDate, today)
                if offset >= 0 && offset % rule.everyDays == 0 {
                    post(FinancialCommand(.income(accountId: rule.accountId, amount: rule.amount, payer: rule.payer), idempotencyKey: "recurring:\(rule.id):\(today)", source: TransactionSource(.system), date: today, description: rule.description), today)
                }
            }
            let settlement = TransactionProcessor.settleDuePending(ledger, PostingContext(recordedAt: now, today: today))
            ledger = settlement.ledger
            summary.settled += settlement.settled
            summary.returned += settlement.returned
            let charges = postDueCardCharges(ledger, today: today, now: now)
            ledger = charges.ledger
            summary.posted += charges.posted
            switch investing.runDay(ledger, today: today, now: now) {
            case .failure(let error): return .failure(error)
            case .success(let result): ledger = result.ledger
            }
            if today == today.monthKey.endDate {
                let balances = Ledger.balances(ledger)
                for account in ledger.accounts.values.sorted(by: { $0.id < $1.id }) {
                    guard account.scope == .profile, let terms = account.terms?.deposit, terms.apyBps > 0 else { continue }
                    let amount = MoneyMath.simpleInterest(principal: max(.zero, balances[account.id]?.posted ?? .zero), annualRateBps: terms.apyBps, days: today.monthKey.daysInMonth)
                    if amount > .zero {
                        post(FinancialCommand(.interestEarned(accountId: account.id, amount: amount), idempotencyKey: "interest:\(account.id):\(today.monthKey)", source: TransactionSource(.system), date: today, description: "Monthly interest (\(MoneyMath.formatFixed(Double(terms.apyBps) / 100, digits: 2))% APY, simplified)"), today)
                    }
                }
            }
        }
        return .success((ledger, summary))
    }
}
