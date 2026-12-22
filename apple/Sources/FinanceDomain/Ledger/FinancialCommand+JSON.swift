/// Reading a `FinancialCommand` from the JSON shape the TypeScript engine uses
/// (`{kind, idempotencyKey, source, ...fields}`). Used by the conformance
/// vectors and by anything that replays commands saved by the web app.
extension FinancialCommand {
    public enum DecodeError: Error, Equatable {
        case missing(String)
        case unknownKind(String)
    }

    public init(json: JSONValue) throws {
        guard case .object(let o) = json else { throw DecodeError.missing("object") }
        func string(_ key: String) throws -> String {
            guard let value = o[key]?.stringValue else { throw DecodeError.missing(key) }
            return value
        }
        func optionalString(_ key: String) -> String? { o[key]?.stringValue }
        func cents(_ key: String) throws -> Cents {
            guard let value = o[key]?.intValue else { throw DecodeError.missing(key) }
            return Cents(value)
        }
        func int(_ key: String) throws -> Int {
            guard let value = o[key]?.intValue else { throw DecodeError.missing(key) }
            return value
        }
        func date(_ key: String) -> SimDate? { optionalString(key).flatMap(SimDate.init) }

        let kind = try string("kind")
        let action: Action
        switch kind {
        case "opening_balance": action = .openingBalance(accountId: try string("accountId"), amount: try cents("amount"))
        case "deposit": action = .deposit(accountId: try string("accountId"), amount: try cents("amount"), fromAccountId: optionalString("fromAccountId"))
        case "withdrawal": action = .withdrawal(accountId: try string("accountId"), toAccountId: try string("toAccountId"), amount: try cents("amount"))
        case "transfer": action = .transfer(fromAccountId: try string("fromAccountId"), toAccountId: try string("toAccountId"), amount: try cents("amount"))
        case "income": action = .income(accountId: try string("accountId"), amount: try cents("amount"), incomeAccountId: optionalString("incomeAccountId"), payer: optionalString("payer"))
        case "expense": action = .expense(fromAccountId: try string("fromAccountId"), amount: try cents("amount"), categoryAccountId: try string("categoryAccountId"), payee: try string("payee"))
        case "bill_payment": action = .billPayment(fromAccountId: try string("fromAccountId"), amount: try cents("amount"), categoryAccountId: try string("categoryAccountId"), payee: try string("payee"), scheduledDate: date("scheduledDate"))
        case "credit_card_payment": action = .creditCardPayment(fromAccountId: try string("fromAccountId"), cardAccountId: try string("cardAccountId"), amount: try cents("amount"))
        case "loan_payment": action = .loanPayment(fromAccountId: try string("fromAccountId"), loanAccountId: try string("loanAccountId"), amount: try cents("amount"))
        case "interest_earned": action = .interestEarned(accountId: try string("accountId"), amount: try cents("amount"))
        case "interest_charged": action = .interestCharged(accountId: try string("accountId"), amount: try cents("amount"))
        case "fee": action = .fee(accountId: try string("accountId"), amount: try cents("amount"), reason: try string("reason"))
        case "dividend": action = .dividend(cashAccountId: try string("cashAccountId"), instrumentId: try string("instrumentId"), amount: try cents("amount"))
        case "investment_buy", "investment_sell":
            let args = (try string("cashAccountId"), try string("securitiesAccountId"), try string("instrumentId"), try int("quantityUnits"), try cents("priceCents"), try cents("fee"))
            action = kind == "investment_buy"
                ? .investmentBuy(cashAccountId: args.0, securitiesAccountId: args.1, instrumentId: args.2, quantityUnits: args.3, priceCents: args.4, fee: args.5)
                : .investmentSell(cashAccountId: args.0, securitiesAccountId: args.1, instrumentId: args.2, quantityUnits: args.3, priceCents: args.4, fee: args.5)
        default: throw DecodeError.unknownKind(kind)
        }
        guard let source = o["source"] else { throw DecodeError.missing("source") }
        self.init(action, idempotencyKey: try string("idempotencyKey"), source: try source.decode(as: TransactionSource.self), date: date("date"), description: optionalString("description"))
    }
}
