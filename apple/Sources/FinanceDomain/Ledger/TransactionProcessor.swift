import Foundation

/// A learner-level financial action, as in `FinancialCommand` in `src/domain/ledger/processor.ts`.
public struct FinancialCommand: Sendable, Hashable {
    public enum Action: Sendable, Hashable {
        case openingBalance(accountId: AccountId, amount: Cents)
        case deposit(accountId: AccountId, amount: Cents, fromAccountId: AccountId? = nil)
        case withdrawal(accountId: AccountId, toAccountId: AccountId, amount: Cents)
        case transfer(fromAccountId: AccountId, toAccountId: AccountId, amount: Cents)
        case income(accountId: AccountId, amount: Cents, incomeAccountId: AccountId? = nil, payer: String? = nil)
        case expense(fromAccountId: AccountId, amount: Cents, categoryAccountId: AccountId, payee: String)
        case billPayment(fromAccountId: AccountId, amount: Cents, categoryAccountId: AccountId, payee: String, scheduledDate: SimDate? = nil)
        case creditCardPayment(fromAccountId: AccountId, cardAccountId: AccountId, amount: Cents)
        case loanPayment(fromAccountId: AccountId, loanAccountId: AccountId, amount: Cents)
        case interestEarned(accountId: AccountId, amount: Cents)
        case interestCharged(accountId: AccountId, amount: Cents)
        case fee(accountId: AccountId, amount: Cents, reason: String)
        case dividend(cashAccountId: AccountId, instrumentId: String, amount: Cents)
        case investmentBuy(cashAccountId: AccountId, securitiesAccountId: AccountId, instrumentId: String, quantityUnits: Int, priceCents: Cents, fee: Cents)
        case investmentSell(cashAccountId: AccountId, securitiesAccountId: AccountId, instrumentId: String, quantityUnits: Int, priceCents: Cents, fee: Cents)
    }

    public var action: Action
    public var idempotencyKey: String
    public var source: TransactionSource
    /// Simulation date; defaults to today.
    public var date: SimDate?
    public var description: String?

    public init(_ action: Action, idempotencyKey: String, source: TransactionSource, date: SimDate? = nil, description: String? = nil) {
        self.action = action
        self.idempotencyKey = idempotencyKey
        self.source = source
        self.date = date
        self.description = description
    }

    public var kind: TransactionType {
        switch action {
        case .openingBalance: return .openingBalance
        case .deposit: return .deposit
        case .withdrawal: return .withdrawal
        case .transfer: return .transfer
        case .income: return .income
        case .expense: return .expense
        case .billPayment: return .billPayment
        case .creditCardPayment: return .creditCardPayment
        case .loanPayment: return .loanPayment
        case .interestEarned: return .interestEarned
        case .interestCharged: return .interestCharged
        case .fee: return .fee
        case .dividend: return .dividend
        case .investmentBuy: return .investmentBuy
        case .investmentSell: return .investmentSell
        }
    }

    var amount: Cents? {
        switch action {
        case .openingBalance(_, let a), .deposit(_, let a, _), .withdrawal(_, _, let a), .transfer(_, _, let a),
             .income(_, let a, _, _), .expense(_, let a, _, _), .billPayment(_, let a, _, _, _), .creditCardPayment(_, _, let a),
             .loanPayment(_, _, let a), .interestEarned(_, let a), .interestCharged(_, let a), .fee(_, let a, _), .dividend(_, _, let a):
            return a
        case .investmentBuy, .investmentSell:
            return nil
        }
    }

    /// The command as the TypeScript engine sees it: same keys, optional keys left out when absent.
    public var fingerprintValue: JSONValue {
        var o: [String: JSONValue] = [
            "kind": .string(kind.rawValue),
            "idempotencyKey": .string(idempotencyKey),
            "source": (try? JSONValue.from(source)) ?? .null,
        ]
        if let date { o["date"] = .string(date.description) }
        if let description { o["description"] = .string(description) }
        func put(_ key: String, _ value: String?) { if let value { o[key] = .string(value) } }
        func put(_ key: String, _ value: Cents) { o[key] = .int(value.rawValue) }
        switch action {
        case let .openingBalance(accountId, amount): put("accountId", accountId); put("amount", amount)
        case let .deposit(accountId, amount, from): put("accountId", accountId); put("amount", amount); put("fromAccountId", from)
        case let .withdrawal(accountId, to, amount): put("accountId", accountId); put("toAccountId", to); put("amount", amount)
        case let .transfer(from, to, amount): put("fromAccountId", from); put("toAccountId", to); put("amount", amount)
        case let .income(accountId, amount, incomeId, payer): put("accountId", accountId); put("amount", amount); put("incomeAccountId", incomeId); put("payer", payer)
        case let .expense(from, amount, category, payee): put("fromAccountId", from); put("amount", amount); put("categoryAccountId", category); put("payee", payee)
        case let .billPayment(from, amount, category, payee, scheduled):
            put("fromAccountId", from); put("amount", amount); put("categoryAccountId", category); put("payee", payee); put("scheduledDate", scheduled?.description)
        case let .creditCardPayment(from, card, amount): put("fromAccountId", from); put("cardAccountId", card); put("amount", amount)
        case let .loanPayment(from, loan, amount): put("fromAccountId", from); put("loanAccountId", loan); put("amount", amount)
        case let .interestEarned(accountId, amount): put("accountId", accountId); put("amount", amount)
        case let .interestCharged(accountId, amount): put("accountId", accountId); put("amount", amount)
        case let .fee(accountId, amount, reason): put("accountId", accountId); put("amount", amount); put("reason", reason)
        case let .dividend(cash, instrument, amount): put("cashAccountId", cash); put("instrumentId", instrument); put("amount", amount)
        case let .investmentBuy(cash, securities, instrument, quantity, price, fee), let .investmentSell(cash, securities, instrument, quantity, price, fee):
            put("cashAccountId", cash); put("securitiesAccountId", securities); put("instrumentId", instrument)
            o["quantityUnits"] = .int(quantity); put("priceCents", price); put("fee", fee)
        }
        return .object(o)
    }
}

/// Turns commands into balanced drafts, applies the domain rules, then records them atomically.
/// A port of `src/domain/ledger/processor.ts`.
public enum TransactionProcessor {
    static let defaultDescriptions: [TransactionType: String] = [
        .openingBalance: "Opening balance", .deposit: "Deposit of virtual funds", .withdrawal: "Cash withdrawal",
        .transfer: "Transfer between accounts", .income: "Income", .expense: "Purchase", .billPayment: "Bill payment",
        .creditCardPayment: "Credit card payment", .loanPayment: "Loan payment", .interestEarned: "Interest earned",
        .interestCharged: "Interest charged", .fee: "Fee", .dividend: "Dividend", .investmentBuy: "Investment purchase",
        .investmentSell: "Investment sale",
    ]

    private static func requireAccount(_ ledger: LedgerState, _ id: AccountId, _ allowed: Set<AccountKind>, field: String, role: String) -> DomainResult<Account> {
        guard let account = ledger.accounts[id] else { return fail(.accountNotFound, "Choose a valid \(role)", field: field) }
        if account.status != .open { return fail(.accountClosed, "\(account.name) is closed", field: field) }
        if !allowed.contains(account.kind) { return fail(.accountKindNotAllowed, "\(account.name) can't be used as the \(role)", field: field) }
        return .success(account)
    }

    private static func requireExpenseCategory(_ ledger: LedgerState, _ id: AccountId) -> DomainResult<Account> {
        guard let account = ledger.accounts[id], account.accountClass == .expense, SystemAccounts.isSpendingCategory(id) else {
            return fail(.accountNotFound, "Choose a spending category", field: "category")
        }
        return .success(account)
    }

    private static func trimmed(_ text: String?) -> String? {
        guard let value = text?.trimmingCharacters(in: .whitespacesAndNewlines), !value.isEmpty else { return nil }
        return value
    }

    /// Accrued, unpaid loan interest from its interest-paid-through date (actual/365).
    public static func accruedLoanInterest(_ ledger: LedgerState, loanAccountId: AccountId, asOf: SimDate) -> Cents {
        guard let terms = ledger.accounts[loanAccountId]?.terms?.loan else { return .zero }
        let days = max(0, SimDate.daysBetween(terms.interestPaidThrough, asOf))
        let principal = Ledger.balance(ledger, loanAccountId)?.posted ?? .zero
        return MoneyMath.simpleInterest(principal: max(.zero, principal), annualRateBps: terms.aprBps, days: days)
    }

    struct BuildOutcome {
        var draft: TransactionDraft
        /// Account terms to apply only if the draft posts.
        var accountPatch: (accountId: AccountId, terms: LoanTerms)?
    }

    // swiftlint:disable:next cyclomatic_complexity function_body_length
    static func buildDraft(_ ledger: LedgerState, _ command: FinancialCommand, today: SimDate) -> DomainResult<BuildOutcome> {
        let date = command.date ?? today
        let fallback = trimmed(command.description) ?? defaultDescriptions[command.kind]!
        func draft(_ entries: [LedgerEntry], description: String? = nil, details: TransactionDetails? = nil, effectiveDate: SimDate? = nil, status: TransactionStatus? = nil) -> TransactionDraft {
            TransactionDraft(type: command.kind, description: description ?? fallback, effectiveDate: effectiveDate ?? date, idempotencyKey: command.idempotencyKey, entries: entries, source: command.source, details: details, status: status)
        }
        if let amount = command.amount, !amount.isSafe || amount.rawValue <= 0 {
            return fail(.invalidAmount, "Enter an amount greater than $0.00", field: "amount")
        }
        let cash = AccountRules.cashKinds

        switch command.action {
        case let .openingBalance(accountId, amount):
            guard let account = ledger.accounts[accountId], account.scope != .system else { return fail(.accountNotFound, "Choose a valid account") }
            let entries: [LedgerEntry] = account.accountClass == .liability
                ? [.debit(SystemAccounts.opening, amount), .credit(account.id, amount)]
                : [.debit(account.id, amount), .credit(SystemAccounts.opening, amount)]
            return .success(BuildOutcome(draft: draft(entries)))

        case let .deposit(accountId, amount, fromAccountId):
            let to = requireAccount(ledger, accountId, cash, field: "accountId", role: "deposit account")
            guard case .success(let toAccount) = to else { return .failure(to.failureValue!) }
            let from = fromAccountId ?? SystemAccounts.funding
            guard let fromAccount = ledger.accounts[from], fromAccount.accountClass == .equity || fromAccount.accountClass == .income else {
                return fail(.accountKindNotAllowed, "Deposits must come from virtual funding or an income source")
            }
            return .success(BuildOutcome(draft: draft([.debit(toAccount.id, amount), .credit(from, amount)])))

        case let .withdrawal(accountId, toAccountId, amount):
            let fromResult = requireAccount(ledger, accountId, [.checking, .savings], field: "accountId", role: "withdrawal account")
            guard case .success(let from) = fromResult else { return .failure(fromResult.failureValue!) }
            let toResult = requireAccount(ledger, toAccountId, [.cash], field: "toAccountId", role: "cash-on-hand account")
            guard case .success(let to) = toResult else { return .failure(toResult.failureValue!) }
            return .success(BuildOutcome(draft: draft([.debit(to.id, amount), .credit(from.id, amount)])))

        case let .transfer(fromAccountId, toAccountId, amount):
            let fromResult = requireAccount(ledger, fromAccountId, AccountRules.transferableKinds, field: "fromAccountId", role: "source account")
            guard case .success(let from) = fromResult else { return .failure(fromResult.failureValue!) }
            let toResult = requireAccount(ledger, toAccountId, AccountRules.transferableKinds.union([.retirementCash]), field: "toAccountId", role: "destination account")
            guard case .success(let to) = toResult else { return .failure(toResult.failureValue!) }
            if from.id == to.id { return fail(.validation, "Choose two different accounts", field: "toAccountId") }
            return .success(BuildOutcome(draft: draft([.debit(to.id, amount), .credit(from.id, amount)], description: trimmed(command.description) ?? "Transfer to \(to.name)")))

        case let .income(accountId, amount, incomeAccountId, payer):
            let toResult = requireAccount(ledger, accountId, cash, field: "accountId", role: "receiving account")
            guard case .success(let to) = toResult else { return .failure(toResult.failureValue!) }
            let incomeId = incomeAccountId ?? SystemAccounts.salary
            if ledger.accounts[incomeId]?.accountClass != .income { return fail(.accountKindNotAllowed, "Choose an income source") }
            let details = (payer?.isEmpty ?? true) ? nil : TransactionDetails(payee: payer)
            return .success(BuildOutcome(draft: draft([.debit(to.id, amount), .credit(incomeId, amount)], details: details)))

        case let .expense(fromAccountId, amount, categoryAccountId, payee):
            let fromResult = requireAccount(ledger, fromAccountId, cash.union([.creditCard]), field: "fromAccountId", role: "payment account")
            guard case .success(let from) = fromResult else { return .failure(fromResult.failureValue!) }
            let categoryResult = requireExpenseCategory(ledger, categoryAccountId)
            guard case .success(let category) = categoryResult else { return .failure(categoryResult.failureValue!) }
            guard let cleanPayee = trimmed(payee) else { return fail(.validation, "Enter who you paid", field: "payee") }
            return .success(BuildOutcome(draft: draft(
                [.debit(category.id, amount), .credit(from.id, amount)],
                description: trimmed(command.description) ?? cleanPayee,
                details: TransactionDetails(payee: cleanPayee, categoryAccountId: category.id)
            )))

        case let .billPayment(fromAccountId, amount, categoryAccountId, payee, scheduledDate):
            let fromResult = requireAccount(ledger, fromAccountId, [.checking, .savings], field: "fromAccountId", role: "payment account")
            guard case .success(let from) = fromResult else { return .failure(fromResult.failureValue!) }
            let categoryResult = requireExpenseCategory(ledger, categoryAccountId)
            guard case .success(let category) = categoryResult else { return .failure(categoryResult.failureValue!) }
            guard let cleanPayee = trimmed(payee) else { return fail(.validation, "Choose a payee", field: "payee") }
            let effective = scheduledDate ?? date
            if effective < today { return fail(.invalidDate, "Bill payments cannot be scheduled in the past", field: "scheduledDate") }
            return .success(BuildOutcome(draft: draft(
                [.debit(category.id, amount), .credit(from.id, amount)],
                description: trimmed(command.description) ?? "Bill payment — \(cleanPayee)",
                details: TransactionDetails(payee: cleanPayee, categoryAccountId: category.id),
                effectiveDate: effective,
                status: effective > today ? .pending : .posted
            )))

        case let .creditCardPayment(fromAccountId, cardAccountId, amount):
            let fromResult = requireAccount(ledger, fromAccountId, [.checking, .savings], field: "fromAccountId", role: "payment account")
            guard case .success(let from) = fromResult else { return .failure(fromResult.failureValue!) }
            let cardResult = requireAccount(ledger, cardAccountId, [.creditCard], field: "cardAccountId", role: "credit card")
            guard case .success(let card) = cardResult else { return .failure(cardResult.failureValue!) }
            let owed = Ledger.balance(ledger, card.id)?.posted ?? .zero
            if amount > owed { return fail(.overpayment, "The card balance is only \(MoneyFormat.string(owed))", field: "amount") }
            return .success(BuildOutcome(draft: draft(
                [.debit(card.id, amount), .credit(from.id, amount)],
                description: trimmed(command.description) ?? "Payment to \(card.name)",
                details: TransactionDetails(debtAccountId: card.id)
            )))

        case let .loanPayment(fromAccountId, loanAccountId, amount):
            let fromResult = requireAccount(ledger, fromAccountId, [.checking, .savings], field: "fromAccountId", role: "payment account")
            guard case .success(let from) = fromResult else { return .failure(fromResult.failureValue!) }
            let loanResult = requireAccount(ledger, loanAccountId, [.loan], field: "loanAccountId", role: "loan")
            guard case .success(let loan) = loanResult else { return .failure(loanResult.failureValue!) }
            guard var terms = loan.terms?.loan else { return fail(.invalidState, "Loan terms are missing") }
            if date < terms.interestPaidThrough { return fail(.invalidDate, "Payment date is before the last interest date", field: "date") }
            let days = SimDate.daysBetween(terms.interestPaidThrough, date)
            let principalOwed = Ledger.balance(ledger, loan.id)?.posted ?? .zero
            let interest = MoneyMath.simpleInterest(principal: principalOwed, annualRateBps: terms.aprBps, days: days)
            if amount < interest {
                return fail(.validation, "Payment must cover at least the \(MoneyFormat.string(interest)) of accrued interest", field: "amount")
            }
            let principal = amount - interest
            if principal > principalOwed {
                return fail(.overpayment, "The payoff amount today is \(MoneyFormat.string(principalOwed + interest))", field: "amount")
            }
            var entries: [LedgerEntry] = []
            if principal > .zero { entries.append(.debit(loan.id, principal, memo: "Principal")) }
            if interest > .zero { entries.append(.debit(SystemAccounts.interestExpense, interest, memo: "Interest")) }
            entries.append(.credit(from.id, amount))
            terms.interestPaidThrough = date
            return .success(BuildOutcome(
                draft: draft(entries, description: trimmed(command.description) ?? "Payment to \(loan.name)", details: TransactionDetails(debtAccountId: loan.id, principal: principal, interest: interest, interestDays: days)),
                accountPatch: (loan.id, terms)
            ))

        case let .interestEarned(accountId, amount):
            let result = requireAccount(ledger, accountId, cash, field: "accountId", role: "interest-bearing account")
            guard case .success(let account) = result else { return .failure(result.failureValue!) }
            return .success(BuildOutcome(draft: draft([.debit(account.id, amount), .credit(SystemAccounts.interestIncome, amount)])))

        case let .interestCharged(accountId, amount):
            let result = requireAccount(ledger, accountId, [.creditCard, .loan], field: "accountId", role: "debt account")
            guard case .success(let account) = result else { return .failure(result.failureValue!) }
            return .success(BuildOutcome(draft: draft([.debit(SystemAccounts.interestExpense, amount), .credit(account.id, amount)])))

        case let .fee(accountId, amount, reason):
            let result = requireAccount(ledger, accountId, cash.union([.creditCard]), field: "accountId", role: "account")
            guard case .success(let account) = result else { return .failure(result.failureValue!) }
            return .success(BuildOutcome(draft: draft([.debit(SystemAccounts.fees, amount), .credit(account.id, amount)], details: TransactionDetails(reason: reason))))

        case let .dividend(cashAccountId, instrumentId, amount):
            let result = requireAccount(ledger, cashAccountId, [.brokerageCash, .retirementCash], field: "cashAccountId", role: "investment cash account")
            guard case .success(let account) = result else { return .failure(result.failureValue!) }
            return .success(BuildOutcome(draft: draft([.debit(account.id, amount), .credit(SystemAccounts.dividends, amount)], details: TransactionDetails(instrumentId: instrumentId))))

        case let .investmentBuy(cashAccountId, securitiesAccountId, instrumentId, quantityUnits, priceCents, fee),
             let .investmentSell(cashAccountId, securitiesAccountId, instrumentId, quantityUnits, priceCents, fee):
            let cashResult = requireAccount(ledger, cashAccountId, [.brokerageCash, .retirementCash], field: "cashAccountId", role: "investment cash account")
            guard case .success(let cashAccount) = cashResult else { return .failure(cashResult.failureValue!) }
            let securitiesResult = requireAccount(ledger, securitiesAccountId, [.securities], field: "securitiesAccountId", role: "holdings account")
            guard case .success(let securities) = securitiesResult else { return .failure(securitiesResult.failureValue!) }
            if securities.parentAccountId != cashAccount.id { return fail(.validation, "Holdings must settle to their own cash account") }
            if quantityUnits <= 0 || quantityUnits > Cents.maxSafe { return fail(.validation, "Enter a quantity greater than zero", field: "quantity") }
            if !priceCents.isSafe || priceCents.rawValue <= 0 { return fail(.invalidAmount, "Price must be positive", field: "price") }
            if !fee.isSafe || fee.rawValue < 0 { return fail(.invalidAmount, "Fee cannot be negative", field: "fee") }
            let gross = Holdings.extendedValue(quantityUnits: quantityUnits, priceCents: priceCents)
            if gross.rawValue <= 0 { return fail(.invalidAmount, "Order value must be at least $0.01", field: "quantity") }
            var details = TransactionDetails(instrumentId: instrumentId, quantityUnits: quantityUnits, priceCents: priceCents, fee: fee)
            if command.kind == .investmentBuy {
                let cost = gross + fee
                return .success(BuildOutcome(draft: draft([.debit(securities.id, cost, memo: "Cost basis incl. fees"), .credit(cashAccount.id, cost)], details: details)))
            }
            guard let position = Holdings.positions(ledger).first(where: { $0.securitiesAccountId == securities.id && $0.instrumentId == instrumentId }),
                  position.quantityUnits >= quantityUnits else {
                return fail(.insufficientHoldings, "You do not hold enough shares to sell", field: "quantity")
            }
            if fee > gross { return fail(.invalidAmount, "Fee exceeds sale proceeds", field: "fee") }
            let basis = Holdings.costBasisForSale(position, quantityUnits: quantityUnits)
            let gain = gross - basis
            var entries: [LedgerEntry] = []
            if gross - fee > .zero { entries.append(.debit(cashAccount.id, gross - fee)) }
            if fee > .zero { entries.append(.debit(SystemAccounts.fees, fee, memo: "Trading fee")) }
            if basis > .zero { entries.append(.credit(securities.id, basis, memo: "Cost basis removed")) }
            if gain > .zero { entries.append(.credit(SystemAccounts.realizedGains, gain)) }
            if gain < .zero { entries.append(.debit(SystemAccounts.realizedLosses, -gain)) }
            details.costBasisRemoved = basis
            details.realizedGain = gain
            return .success(BuildOutcome(draft: draft(entries, details: details)))
        }
    }

    /// Cash cannot overdraw; card charges cannot pass the limit (posted plus pending), except issuer interest and fees.
    static func checkFunds(_ ledger: LedgerState, _ draft: TransactionDraft) -> DomainResult<Void> {
        var outflowOrder: [AccountId] = []
        var outflows: [AccountId: Cents] = [:]
        for entry in draft.entries where entry.direction == .credit {
            guard let account = ledger.accounts[entry.accountId] else { continue }
            guard AccountRules.cashKinds.contains(account.kind) || account.kind == .creditCard else { continue }
            if outflows[account.id] == nil { outflowOrder.append(account.id) }
            outflows[account.id, default: .zero] += entry.amount
        }
        for accountId in outflowOrder {
            let account = ledger.accounts[accountId]!
            let amount = outflows[accountId]!
            let balance = Ledger.balance(ledger, accountId)!
            if account.kind == .creditCard {
                if draft.type == .interestCharged || draft.type == .fee { continue }
                let limit = account.terms?.creditCard?.creditLimit ?? .zero
                let projected = balance.posted + max(.zero, balance.pending) + amount
                if projected > limit { return fail(.creditLimitExceeded, "This charge would exceed the \(account.name) credit limit", field: "amount") }
            } else if balance.available < amount {
                return fail(.insufficientFunds, "\(account.name) has \(MoneyFormat.string(balance.available)) available", field: "amount")
            }
        }
        return .success(())
    }

    private static func resolveDuplicate(_ ledger: LedgerState, key: String, fingerprint: String) -> DomainResult<RecordOutcome>? {
        guard let existing = ledger.idempotency[key] else { return nil }
        if existing.fingerprint != fingerprint { return fail(.idempotencyConflict, "This request key was already used for a different transaction") }
        guard let transaction = ledger.transactions.first(where: { $0.id == existing.transactionId }) else {
            return fail(.invalidState, "Idempotency record references a missing transaction")
        }
        return .success(RecordOutcome(ledger: ledger, transaction: transaction, duplicate: true))
    }

    /// Validates, builds and records a command; never a partial update. Retrying with the
    /// same idempotency key returns the original transaction without posting again.
    public static func process(_ ledger: LedgerState, _ command: FinancialCommand, _ ctx: PostingContext) -> DomainResult<RecordOutcome> {
        let print = Fingerprint.of(command.fingerprintValue)
        if let duplicate = resolveDuplicate(ledger, key: command.idempotencyKey, fingerprint: print) { return duplicate }
        let built: BuildOutcome
        switch buildDraft(ledger, command, today: ctx.today) {
        case .failure(let error): return .failure(error)
        case .success(let value): built = value
        }
        if command.kind != .openingBalance, case .failure(let error) = checkFunds(ledger, built.draft) { return .failure(error) }
        var outcome: RecordOutcome
        switch Ledger.record(ledger, built.draft, ctx, fingerprint: print) {
        case .failure(let error): return .failure(error)
        case .success(let value): outcome = value
        }
        if let patch = built.accountPatch {
            outcome.ledger.accounts[patch.accountId]?.terms = .loan(patch.terms)
        }
        return .success(outcome)
    }

    /// Reverses a posted transaction with a compensating entry, refusing one that would overdraw.
    public static func reverse(_ ledger: LedgerState, _ transactionId: TransactionId, idempotencyKey: String, reason: String, _ ctx: PostingContext) -> DomainResult<RecordOutcome> {
        let print = Fingerprint.of(.object(["reverse": .string(transactionId), "reason": .string(reason)]))
        if let duplicate = resolveDuplicate(ledger, key: idempotencyKey, fingerprint: print) { return duplicate }
        let draft: TransactionDraft
        switch Ledger.reversalDraft(ledger, transactionId, idempotencyKey: idempotencyKey, reason: reason, today: ctx.today) {
        case .failure(let error): return .failure(error)
        case .success(let value): draft = value
        }
        if case .failure(let error) = checkFunds(ledger, draft) {
            return error.code == .creditLimitExceeded
                ? fail(.creditLimitExceeded, "Reversal would take the card past its credit limit. \(error.message).")
                : fail(.insufficientFunds, "Reversal would overdraw the account. \(error.message).")
        }
        return Ledger.record(ledger, draft, ctx, fingerprint: print)
    }

    public struct SettlementResult: Sendable {
        public var ledger: LedgerState
        public var settled: [LedgerTransaction]
        public var returned: [LedgerTransaction]
    }

    /// Posts every pending transaction due by today; items without funds are returned (voided).
    public static func settleDuePending(_ ledger: LedgerState, _ ctx: PostingContext) -> SettlementResult {
        var current = ledger
        var settled: [LedgerTransaction] = []
        var returned: [LedgerTransaction] = []
        let due = ledger.transactions.filter { $0.status == .pending && $0.effectiveDate <= ctx.today }
        for transaction in due {
            let insufficient = transaction.entries.contains { entry in
                guard let account = current.accounts[entry.accountId], AccountRules.cashKinds.contains(account.kind), entry.direction == .credit else { return false }
                return (Ledger.balance(current, account.id)?.posted ?? .zero) < entry.amount
            }
            if insufficient {
                if case .success(let voided) = Ledger.voidPending(current, transaction.id, reason: "Returned: insufficient funds on the scheduled date") {
                    current = voided.ledger
                    returned.append(voided.transaction)
                }
                continue
            }
            if case .success(let result) = Ledger.settlePending(current, transaction.id, ctx) {
                current = result.ledger
                settled.append(result.transaction)
            }
        }
        return SettlementResult(ledger: current, settled: settled, returned: returned)
    }

    /// Cancels a scheduled (pending) payment.
    public static func cancelPending(_ ledger: LedgerState, _ transactionId: TransactionId, reason: String = "Cancelled by learner") -> DomainResult<(ledger: LedgerState, transaction: LedgerTransaction)> {
        Ledger.voidPending(ledger, transactionId, reason: reason)
    }
}
