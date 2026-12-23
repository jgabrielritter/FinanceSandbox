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

/// The simulation clock (`advanceClock` and `postDueCardCharges` in `src/services/operations.ts`).
public enum SimulationClock {
    public static let maxDaysPerAdvance = 92

    public struct Summary: Sendable {
        public var from: SimDate
        public var to: SimDate
        public var settled: [LedgerTransaction] = []
        public var returned: [LedgerTransaction] = []
        public var posted: [LedgerTransaction] = []
        /// Orders that filled, expired or were rejected on the way.
        public var orders: [Investing.OrderEvent] = []
        /// Dividends and money market interest paid into investment cash.
        public var payouts: [Investing.PayoutEvent] = []

        /// The audit line `advanceClock` writes.
        public var auditSummary: String {
            let filled = orders.filter { $0.order.status == .filled }.count
            var text = "Simulation advanced from \(from) to \(to): \(posted.count) automatic postings, \(settled.count) scheduled payments settled, \(returned.count) returned"
            if !orders.isEmpty { text += ", \(filled) orders filled, \(orders.count - filled) closed unfilled" }
            if !payouts.isEmpty { text += ", \(payouts.count) dividend payments" }
            return text
        }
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
    /// card charges, dividends, order fills and month-end savings interest, each with a deterministic key.
    public static func advance(ledger start: LedgerState, investing startInvesting: InvestingState, recurring: [RecurringIncomeRule], from: SimDate, to target: SimDate, now: String) -> DomainResult<(ledger: LedgerState, investing: InvestingState, summary: Summary)> {
        let days = SimDate.daysBetween(from, target)
        if days <= 0 { return fail(.invalidDate, "The simulation can only move forward in time") }
        if days > maxDaysPerAdvance { return fail(.invalidDate, "Advance at most 92 days at a time") }
        var ledger = start
        var investing = startInvesting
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
            // Dividends go to shares held as the day starts, before any of the day's trades.
            let payouts = Investing.payDistributions(ledger, today: today, now: now)
            ledger = payouts.ledger
            summary.payouts += payouts.events
            // Orders fill at the day's close, after the day's cash has arrived.
            let trading = Investing.processOpenOrders(ledger, investing, today: today, now: now)
            ledger = trading.ledger
            investing = trading.investing
            summary.orders += trading.events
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
        return .success((ledger, investing, summary))
    }
}
