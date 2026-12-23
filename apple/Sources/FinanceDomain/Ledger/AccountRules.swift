/// Account classification rules from `src/domain/ledger/accounts.ts` and `systemAccounts.ts`.
public enum AccountRules {
    public static func normalSide(_ accountClass: AccountClass) -> EntryDirection {
        accountClass == .asset || accountClass == .expense ? .debit : .credit
    }

    /// Converts a signed (debit − credit) amount into the account's natural sign.
    public static func naturalBalance(_ accountClass: AccountClass, debitMinusCredit: Int) -> Cents {
        Cents(normalSide(accountClass) == .debit ? debitMinusCredit : -debitMinusCredit)
    }

    /// Cash that cannot go below zero (no overdraft in the simulation).
    public static let cashKinds: Set<AccountKind> = [.checking, .savings, .cash, .brokerageCash, .retirementCash]
    /// Kinds the learner can transfer between.
    public static let transferableKinds: Set<AccountKind> = [.checking, .savings, .cash, .brokerageCash]
    public static let debtKinds: Set<AccountKind> = [.creditCard, .loan]

    public static func classFor(_ kind: AccountKind) -> AccountClass {
        switch kind {
        case .checking, .savings, .cash, .brokerageCash, .retirementCash, .securities: return .asset
        case .creditCard, .loan: return .liability
        case .funding, .openingEquity: return .equity
        case .income: return .income
        case .expense: return .expense
        }
    }

    public static let kindLabels: [AccountKind: String] = [
        .checking: "Checking", .savings: "Savings", .cash: "Cash on hand",
        .brokerageCash: "Brokerage cash", .retirementCash: "Retirement cash", .securities: "Investments",
        .creditCard: "Credit card", .loan: "Loan", .funding: "Virtual funding",
        .openingEquity: "Opening balances", .income: "Income", .expense: "Expense",
    ]
}

/// Shared bookkeeping accounts that give every posting its balancing side.
public enum SystemAccounts {
    public static let funding = "sys:funding"
    public static let opening = "sys:opening"
    public static let salary = "sys:income:salary"
    public static let interestIncome = "sys:income:interest"
    public static let dividends = "sys:income:dividends"
    public static let realizedGains = "sys:income:gains"
    public static let otherIncome = "sys:income:other"
    public static let interestExpense = "sys:expense:interest"
    public static let fees = "sys:expense:fees"
    public static let realizedLosses = "sys:expense:losses"

    public enum Spending {
        public static let housing = "sys:expense:housing"
        public static let utilities = "sys:expense:utilities"
        public static let groceries = "sys:expense:groceries"
        public static let transportation = "sys:expense:transportation"
        public static let dining = "sys:expense:dining"
        public static let entertainment = "sys:expense:entertainment"
        public static let subscriptions = "sys:expense:subscriptions"
        public static let health = "sys:expense:health"
        public static let personal = "sys:expense:personal"
        public static let insurance = "sys:expense:insurance"
        public static let other = "sys:expense:other"
    }

    private static let definitions: [(id: String, name: String, kind: AccountKind, category: String?)] = [
        (funding, "Virtual funds issued", .funding, nil),
        (opening, "Opening balances", .openingEquity, nil),
        (salary, "Salary & wages", .income, "salary"),
        (interestIncome, "Interest earned", .income, "interest"),
        (dividends, "Dividends", .income, "dividends"),
        (realizedGains, "Realized investment gains", .income, "gains"),
        (otherIncome, "Other income", .income, "other"),
        (interestExpense, "Interest charges", .expense, "interest"),
        (fees, "Fees", .expense, "fees"),
        (realizedLosses, "Realized investment losses", .expense, "losses"),
        (Spending.housing, "Housing", .expense, "housing"),
        (Spending.utilities, "Utilities", .expense, "utilities"),
        (Spending.groceries, "Groceries", .expense, "groceries"),
        (Spending.transportation, "Transportation", .expense, "transportation"),
        (Spending.dining, "Dining out", .expense, "dining"),
        (Spending.entertainment, "Entertainment", .expense, "entertainment"),
        (Spending.subscriptions, "Subscriptions", .expense, "subscriptions"),
        (Spending.health, "Health", .expense, "health"),
        (Spending.personal, "Personal & shopping", .expense, "personal"),
        (Spending.insurance, "Insurance", .expense, "insurance"),
        (Spending.other, "Other spending", .expense, "other"),
    ]

    public static func all(openedOn: SimDate) -> [Account] {
        definitions.map { Account(id: $0.id, name: $0.name, kind: $0.kind, scope: .system, openedOn: openedOn, category: $0.category) }
    }

    private static let nonSpendingExpenses: Set<String> = [interestExpense, fees, realizedLosses]

    /// Expense accounts for everyday spending (not interest, fees or investment losses).
    public static func isSpendingCategory(_ accountId: AccountId) -> Bool {
        if accountId.hasPrefix("cat:") { return true }
        return accountId.hasPrefix("sys:expense:") && !nonSpendingExpenses.contains(accountId)
    }
}
