/// Holdings projected from the ledger (`src/domain/holdings/positions.ts`).
public enum Holdings {
    /// Quantities are integer units of 1/10,000 of a share.
    public static let shareScale = 10_000

    public struct Position: Hashable, Sendable {
        public var securitiesAccountId: AccountId
        public var instrumentId: String
        public var quantityUnits: Int
        /// Total cost basis (average-cost method).
        public var costBasis: Cents
    }

    /// Cost of a quantity at a unit price, rounded half to even to the cent.
    public static func extendedValue(quantityUnits: Int, priceCents: Cents) -> Cents {
        MoneyMath.applyRatio(priceCents, quantityUnits, shareScale)
    }

    /// Positions from posted buys and sells, in first-seen order.
    public static func positions(_ ledger: LedgerState) -> [Position] {
        var order: [String] = []
        var map: [String: Position] = [:]
        for transaction in ledger.transactions where transaction.status == .posted {
            guard transaction.type == .investmentBuy || transaction.type == .investmentSell,
                  let details = transaction.details, let instrumentId = details.instrumentId, let quantity = details.quantityUnits,
                  let entry = transaction.entries.first(where: { ledger.accounts[$0.accountId]?.kind == .securities }) else { continue }
            let key = "\(entry.accountId)|\(instrumentId)"
            var position = map[key] ?? Position(securitiesAccountId: entry.accountId, instrumentId: instrumentId, quantityUnits: 0, costBasis: .zero)
            if map[key] == nil { order.append(key) }
            if transaction.type == .investmentBuy {
                position.quantityUnits += quantity
                position.costBasis += entry.amount
            } else {
                position.quantityUnits -= quantity
                position.costBasis -= details.costBasisRemoved ?? entry.amount
            }
            map[key] = position
        }
        return order.compactMap { map[$0] }.filter { $0.quantityUnits != 0 || $0.costBasis != .zero }
    }

    /// Average-cost basis removed when selling part of a position.
    public static func costBasisForSale(_ position: Position, quantityUnits: Int) -> Cents {
        if quantityUnits == position.quantityUnits { return position.costBasis }
        return MoneyMath.applyRatio(position.costBasis, quantityUnits, position.quantityUnits)
    }

    /// Parses "2", "1.5" or "0.0001" into share units without floating point.
    public static func parseShares(_ input: String) -> Int? {
        let cleaned = input.trimmingCharacters(in: .whitespaces).replacingOccurrences(of: ",", with: "")
        let parts = cleaned.split(separator: ".", omittingEmptySubsequences: false)
        guard parts.count <= 2 else { return nil }
        let whole = String(parts[0])
        let fraction = parts.count == 2 ? String(parts[1]) : ""
        if whole.isEmpty && fraction.isEmpty { return nil }
        if parts.count == 2 && fraction.isEmpty { return nil }
        guard whole.count <= 7, whole.allSatisfy(\.isASCIIDigit), fraction.count <= 4, fraction.allSatisfy(\.isASCIIDigit) else { return nil }
        let wholeUnits: Int = (Int(whole) ?? 0) * shareScale
        let fractionUnits: Int = Int(fraction.padding(toLength: 4, withPad: "0", startingAt: 0)) ?? 0
        return wholeUnits + fractionUnits
    }
}

import Foundation
