/// Credit card statement cycle: a port of `src/domain/credit/statements.ts`.
///
/// A cycle is a calendar month, closing on its last day with payment due a
/// fixed number of days later. Interest uses the average daily balance and is
/// skipped when the previous statement was paid in full by its due date
/// (grace period). Statements are derived from the ledger; nothing is stored.
public enum CardStatements {
    public static let defaultMinimumPaymentBps: BasisPoints = 100
    public static let defaultLateFee: Cents = 3000
    public static let defaultDueDays = 25
    /// Commonly cited guideline: keep utilization under 30%. A rule of thumb, not a scoring formula.
    public static let utilizationGuidelineBps: BasisPoints = 3000

    public struct Policy: Hashable, Sendable {
        public var cardId: AccountId
        public var aprBps: BasisPoints
        public var creditLimit: Cents
        public var minimumFloor: Cents
        public var minimumPaymentBps: BasisPoints
        public var lateFee: Cents
        public var dueDays: Int
        public var openedOn: SimDate
    }

    public static func policy(_ account: Account?) -> Policy? {
        guard let account, account.kind == .creditCard, let t = account.terms?.creditCard else { return nil }
        return Policy(cardId: account.id, aprBps: t.aprBps, creditLimit: t.creditLimit, minimumFloor: t.minimumPayment,
                      minimumPaymentBps: t.minimumPaymentBps ?? defaultMinimumPaymentBps, lateFee: t.lateFee ?? defaultLateFee,
                      dueDays: t.dueDays ?? defaultDueDays, openedOn: account.openedOn)
    }

    public struct Cycle: Hashable, Sendable {
        public var month: MonthKey
        public var start: SimDate
        public var close: SimDate
        public var due: SimDate
    }

    public static func cycle(_ month: MonthKey, dueDays: Int) -> Cycle {
        let close = month.endDate
        return Cycle(month: month, start: month.startDate, close: close, due: close.adding(days: dueDays))
    }

    /// The larger of the floor and (1% of the balance + the cycle's interest and fees), never above the balance.
    public static func minimumPayment(balance: Cents, interest: Cents, fees: Cents, floor: Cents, percentBps: BasisPoints) -> Cents {
        if balance <= .zero { return .zero }
        let percent = Cents(Int(MoneyMath.divideRoundHalfEven(Int128(balance.rawValue) * Int128(percentBps), 10_000)))
        return min(balance, max(floor, percent + interest + fees))
    }

    // MARK: - Reading the card's history

    static func delta(_ t: LedgerTransaction, _ cardId: AccountId) -> Cents {
        Cents(t.entries.reduce(0) { $1.accountId != cardId ? $0 : $0 + ($1.direction == .credit ? $1.amount.rawValue : -$1.amount.rawValue) })
    }

    /// Opening balances count from the day before the card opened.
    static func date(_ t: LedgerTransaction) -> SimDate {
        t.type == .openingBalance ? t.effectiveDate.adding(days: -1) : t.effectiveDate
    }

    static func transactions(_ ledger: LedgerState, _ cardId: AccountId) -> [LedgerTransaction] {
        ledger.transactions.filter { $0.status == .posted && $0.entries.contains { $0.accountId == cardId } }
    }

    /// Balance owed at the end of a date (positive = owed).
    public static func balanceAt(_ ledger: LedgerState, _ cardId: AccountId, _ day: SimDate) -> Cents {
        transactions(ledger, cardId).filter { date($0) <= day }.reduce(.zero) { $0 + delta($1, cardId) }
    }

    static func isPayment(_ ledger: LedgerState, _ t: LedgerTransaction) -> Bool {
        if t.type == .creditCardPayment { return true }
        guard t.type == .reversal, let original = t.reversalOf else { return false }
        return ledger.transactions.first { $0.id == original }?.type == .creditCardPayment
    }

    /// Payments dated after `fromExclusive` through `toInclusive`, net of reversed payments.
    public static func paymentsBetween(_ ledger: LedgerState, _ cardId: AccountId, fromExclusive: SimDate, toInclusive: SimDate) -> Cents {
        var total = Cents.zero
        for t in transactions(ledger, cardId) {
            let d = date(t)
            if d <= fromExclusive || d > toInclusive || !isPayment(ledger, t) { continue }
            total -= delta(t, cardId)
        }
        return total
    }

    static func sumOfType(_ ledger: LedgerState, _ cardId: AccountId, _ type: TransactionType, from: SimDate, to: SimDate) -> Cents {
        transactions(ledger, cardId).filter { $0.type == type && date($0) >= from && date($0) <= to }.reduce(.zero) { $0 + delta($1, cardId) }
    }

    /// Sum of end-of-day balances owed over a range (credit balances count as zero).
    static func dailyBalanceSum(_ ledger: LedgerState, _ cardId: AccountId, from: SimDate, to: SimDate, excludeKey: String?) -> Cents {
        var byDay: [SimDate: Cents] = [:]
        var balance = Cents.zero
        for t in transactions(ledger, cardId) {
            if let excludeKey, t.idempotencyKey == excludeKey { continue }
            let d = date(t)
            if d < from { balance += delta(t, cardId) } else if d <= to { byDay[d, default: .zero] += delta(t, cardId) }
        }
        var sum = Cents.zero
        for i in 0...SimDate.daysBetween(from, to) {
            balance += byDay[from.adding(days: i)] ?? .zero
            sum += max(.zero, balance)
        }
        return sum
    }

    // MARK: - Statements

    public enum Status: String, Sendable, Codable {
        case noBalance = "no_balance", open, paidInFull = "paid_in_full", minimumMet = "minimum_met", missed
    }

    public struct Statement: Codable, Hashable, Sendable {
        public var cardId: AccountId
        public var month: MonthKey
        /// The balance carried in when the card was opened, shown as a statement.
        public var carriedIn: Bool
        public var start: SimDate
        public var close: SimDate
        public var due: SimDate
        public var previousBalance: Cents
        public var purchases: Cents
        public var payments: Cents
        public var interest: Cents
        public var fees: Cents
        public var closingBalance: Cents
        public var minimumDue: Cents
        public var utilizationBps: BasisPoints
        public var paidByDue: Cents
        public var status: Status
        public var graceApplied: Bool
    }

    static func status(closing: Cents, minimum: Cents, paidByDue: Cents, due: SimDate, today: SimDate) -> Status {
        if closing <= .zero { return .noBalance }
        if paidByDue >= closing { return .paidInFull }
        if today <= due { return .open }
        return paidByDue >= minimum ? .minimumMet : .missed
    }

    /// Every statement closed by `today`, oldest first; the first is the carried-in opening balance.
    public static func statements(_ ledger: LedgerState, _ cardId: AccountId, today: SimDate) -> [Statement] {
        guard let p = policy(ledger.accounts[cardId]) else { return [] }
        let openClose = p.openedOn.adding(days: -1)
        let openDue = openClose.adding(days: p.dueDays)
        let openClosing = balanceAt(ledger, cardId, openClose)
        let openMinimum = minimumPayment(balance: openClosing, interest: .zero, fees: .zero, floor: p.minimumFloor, percentBps: p.minimumPaymentBps)
        let openPaid = paymentsBetween(ledger, cardId, fromExclusive: openClose, toInclusive: openDue)
        var result = [Statement(
            cardId: cardId, month: openClose.monthKey, carriedIn: true, start: openClose, close: openClose, due: openDue,
            previousBalance: .zero, purchases: openClosing, payments: .zero, interest: .zero, fees: .zero, closingBalance: openClosing,
            minimumDue: openMinimum, utilizationBps: max(0, MoneyMath.ratioBps(openClosing, p.creditLimit)), paidByDue: openPaid,
            status: status(closing: openClosing, minimum: openMinimum, paidByDue: openPaid, due: openDue, today: today), graceApplied: true
        )]
        var month = p.openedOn.monthKey
        while true {
            let c = cycle(month, dueDays: p.dueDays)
            if c.close >= today { break }
            let previous = result[result.count - 1]
            let start = p.openedOn > c.start ? p.openedOn : c.start
            let closing = balanceAt(ledger, cardId, c.close)
            let interest = sumOfType(ledger, cardId, .interestCharged, from: start, to: c.close)
            let fees = sumOfType(ledger, cardId, .fee, from: start, to: c.close)
            let payments = paymentsBetween(ledger, cardId, fromExclusive: start.adding(days: -1), toInclusive: c.close)
            let minimum = minimumPayment(balance: closing, interest: interest, fees: fees, floor: p.minimumFloor, percentBps: p.minimumPaymentBps)
            let paidByDue = paymentsBetween(ledger, cardId, fromExclusive: c.close, toInclusive: c.due)
            result.append(Statement(
                cardId: cardId, month: month, carriedIn: false, start: start, close: c.close, due: c.due,
                previousBalance: previous.closingBalance,
                purchases: closing - previous.closingBalance - interest - fees + payments,
                payments: payments, interest: interest, fees: fees, closingBalance: closing, minimumDue: minimum,
                utilizationBps: max(0, MoneyMath.ratioBps(closing, p.creditLimit)), paidByDue: paidByDue,
                status: status(closing: closing, minimum: minimum, paidByDue: paidByDue, due: c.due, today: today),
                graceApplied: previous.closingBalance <= .zero || previous.paidByDue >= previous.closingBalance
            ))
            month = month.adding(months: 1)
        }
        return result
    }

    static func interestKey(_ cardId: AccountId, _ month: MonthKey) -> String { "card-interest:\(cardId):\(month)" }

    /// Average-daily-balance interest for a cycle, or zero when the grace period applies.
    public static func cycleInterest(_ ledger: LedgerState, _ p: Policy, _ c: Cycle, previous: Statement) -> Cents {
        let grace = previous.closingBalance <= .zero
            || paymentsBetween(ledger, p.cardId, fromExclusive: previous.close, toInclusive: previous.due) >= previous.closingBalance
        if grace { return .zero }
        let start = p.openedOn > c.start ? p.openedOn : c.start
        let sum = dailyBalanceSum(ledger, p.cardId, from: start, to: c.close, excludeKey: interestKey(p.cardId, c.month))
        // Σ(daily balance × APR ÷ 365) with a single rounding.
        return MoneyMath.simpleInterest(principal: sum, annualRateBps: p.aprBps, days: 1)
    }

    // MARK: - Automatic charges

    public struct Charge: Hashable, Sendable {
        public enum Kind: String, Sendable { case interest, lateFee = "late_fee" }
        public var kind: Kind
        public var cardId: AccountId
        public var month: MonthKey
        public var amount: Cents
        public var date: SimDate
        public var idempotencyKey: String
        public var description: String
    }

    /// The day after the close, or after the previous due date when that is later.
    public static func interestDecisionDay(close: SimDate, previousDue: SimDate) -> SimDate {
        (previousDue > close ? previousDue : close).adding(days: 1)
    }

    static func lateFeeKey(_ cardId: AccountId, _ statement: Statement, _ p: Policy) -> String {
        let shared = statement.carriedIn && statement.month == p.openedOn.monthKey
        return "card-late-fee:\(cardId):\(statement.month)\(shared ? ":opening" : "")"
    }

    /// Charges the issuer posts when the simulation reaches `today`. Idempotency keys make re-running safe.
    public static func dueCharges(_ ledger: LedgerState, _ cardId: AccountId, today: SimDate) -> [Charge] {
        guard let p = policy(ledger.accounts[cardId]), ledger.accounts[cardId]?.status == .open else { return [] }
        var charges: [Charge] = []
        let yesterday = today.adding(days: -1)
        let all = statements(ledger, cardId, today: today)
        if all.count > 1 {
            for n in 1..<all.count {
                let statement = all[n]
                let previous = all[n - 1]
                if interestDecisionDay(close: statement.close, previousDue: previous.due) != today { continue }
                let amount = cycleInterest(ledger, p, cycle(statement.month, dueDays: p.dueDays), previous: previous)
                if amount <= .zero { continue }
                charges.append(Charge(
                    kind: .interest, cardId: cardId, month: statement.month, amount: amount,
                    date: yesterday == statement.close ? statement.close : today,
                    idempotencyKey: interestKey(cardId, statement.month),
                    description: "Interest charged (\(MoneyMath.formatRate(p.aprBps, digits: 2)) APR on the average daily balance)"
                ))
            }
        }
        if let dueYesterday = all.first(where: { $0.due == yesterday }) {
            let fee = min(p.lateFee, dueYesterday.minimumDue)
            if dueYesterday.closingBalance > .zero && dueYesterday.paidByDue < dueYesterday.minimumDue && fee > .zero {
                charges.append(Charge(
                    kind: .lateFee, cardId: cardId, month: dueYesterday.month, amount: fee, date: today,
                    idempotencyKey: lateFeeKey(cardId, dueYesterday, p),
                    description: "Late fee: minimum payment for the \(dueYesterday.carriedIn ? "opening" : dueYesterday.month.description) statement not received by the due date"
                ))
            }
        }
        return charges
    }

    /// Days on which `dueCharges` can return something, through `through`, oldest first.
    public static func chargeDays(_ ledger: LedgerState, _ cardId: AccountId, through: SimDate) -> [SimDate] {
        guard let p = policy(ledger.accounts[cardId]) else { return [] }
        var days: Set<SimDate> = [p.openedOn.adding(days: -1).adding(days: p.dueDays + 1)]
        var month = p.openedOn.monthKey
        while true {
            let c = cycle(month, dueDays: p.dueDays)
            if c.close >= through { break }
            days.insert(c.close.adding(days: 1))
            days.insert(c.due.adding(days: 1))
            month = month.adding(months: 1)
        }
        return days.filter { $0 <= through }.sorted()
    }

    // MARK: - Utilization and payoff

    public static func utilizationBps(balance: Cents, limit: Cents) -> BasisPoints {
        limit > .zero ? max(0, MoneyMath.ratioBps(max(.zero, balance), limit)) : 0
    }

    public struct PayoffProjection: Hashable, Sendable {
        /// Months to reach zero, or nil when the payment never covers the interest.
        public var months: Int?
        public var totalInterest: Cents
        public var totalPaid: Cents
        public var firstPayment: Cents
    }

    public enum PayoffPayment: Sendable {
        case minimum(floor: Cents, percentBps: BasisPoints)
        case fixed(Cents)
    }

    /// Projects payoff with no new purchases; interest accrues monthly at APR ÷ 12. Capped at 50 years.
    public static func projectPayoff(balance: Cents, aprBps: BasisPoints, payment: PayoffPayment) -> PayoffProjection {
        var owed = balance
        var totalInterest = Cents.zero
        var totalPaid = Cents.zero
        var firstPayment = Cents.zero
        var month = 1
        while month <= 600 && owed > .zero {
            let interest = Cents(Int(MoneyMath.divideRoundHalfEven(Int128(owed.rawValue) * Int128(aprBps), 120_000)))
            let due = owed + interest
            let planned: Cents
            switch payment {
            case let .minimum(floor, percentBps): planned = minimumPayment(balance: due, interest: interest, fees: .zero, floor: floor, percentBps: percentBps)
            case let .fixed(amount): planned = amount
            }
            let paid = min(due, planned)
            if paid <= interest && paid < due {
                return PayoffProjection(months: nil, totalInterest: .zero, totalPaid: .zero, firstPayment: month == 1 ? paid : firstPayment)
            }
            if month == 1 { firstPayment = paid }
            totalInterest += interest
            totalPaid += paid
            owed = due - paid
            if owed == .zero { return PayoffProjection(months: month, totalInterest: totalInterest, totalPaid: totalPaid, firstPayment: firstPayment) }
            month += 1
        }
        return PayoffProjection(months: owed > .zero ? nil : 0, totalInterest: totalInterest, totalPaid: totalPaid, firstPayment: firstPayment)
    }
}
