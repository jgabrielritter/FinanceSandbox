import Foundation
import FinanceDomain

/// How the learner enters an order's size. The engine always receives shares; a dollar amount is
/// turned into the whole number of share units (1/10,000 of a share) that it can pay for at the
/// price used for the estimate.
public enum TradeInputMode: String, CaseIterable, Identifiable, Sendable {
    case shares, dollars
    public var id: String { rawValue }
    public var title: String { self == .shares ? "Shares" : "Dollars" }
}

public enum TradeAmount {
    public enum Problem: Error, Equatable, Sendable {
        case empty
        case invalidShares
        case invalidDollars
        case noPrice
        case tooSmall
        case insufficientBuyingPower(available: Cents)
        case insufficientShares(available: Int, held: Int)

        public var message: String {
            switch self {
            case .empty, .invalidShares: return ContentStandards.Validation.invalidQuantity
            case .invalidDollars: return ContentStandards.Validation.invalidAmount
            case .noPrice: return "There is no price for this investment yet, so a dollar amount can’t be converted to shares. Enter shares instead."
            case .tooSmall: return "That amount buys less than 1/10,000 of a share. Enter a larger amount."
            case .insufficientBuyingPower(let available):
                return "\(ContentStandards.Validation.insufficientFunds) You have \(MoneyFormat.string(available)) available."
            case .insufficientShares(let available, let held):
                return held == 0 ? "You don’t own any shares of this investment." : "You can sell up to \(Holdings.formatShares(available)) shares."
            }
        }
    }

    /// The most share units a dollar amount pays for at `price`, never costing more than the amount.
    public static func shares(forDollars amount: Cents, price: Cents) -> Int {
        guard amount > .zero, price > .zero else { return 0 }
        var units = amount.rawValue * Holdings.shareScale / price.rawValue
        // The engine rounds the order's value to the cent, so step to the largest quantity it covers.
        while units > 0 && Holdings.extendedValue(quantityUnits: units, priceCents: price) > amount { units -= 1 }
        while Holdings.extendedValue(quantityUnits: units + 1, priceCents: price) <= amount { units += 1 }
        return units
    }

    /// Share units from the text field, in either mode.
    public static func units(_ text: String, mode: TradeInputMode, price: Cents?) -> Result<Int, Problem> {
        let trimmed = text.trimmingCharacters(in: .whitespaces)
        if trimmed.isEmpty { return .failure(.empty) }
        switch mode {
        case .shares:
            guard let units = Holdings.parseShares(trimmed), units > 0 else { return .failure(.invalidShares) }
            return .success(units)
        case .dollars:
            guard let cents = MoneyMath.parse(trimmed), cents > .zero else { return .failure(.invalidDollars) }
            guard let price, price > .zero else { return .failure(.noPrice) }
            let units = shares(forDollars: cents, price: price)
            return units > 0 ? .success(units) : .failure(.tooSmall)
        }
    }

    /// Checks that do not need the engine, so a problem shows before review. The engine checks again
    /// when the order is placed and has the final word.
    public static func precheck(side: Order.Side, units: Int, estimate: Cents?, buyingPower: Cents, sharesAvailable: Int, sharesHeld: Int, isMarketOrder: Bool) -> Problem? {
        switch side {
        case .buy:
            if isMarketOrder, let estimate, estimate > buyingPower { return .insufficientBuyingPower(available: buyingPower) }
        case .sell:
            if units > sharesAvailable { return .insufficientShares(available: sharesAvailable, held: sharesHeld) }
        }
        return nil
    }
}
