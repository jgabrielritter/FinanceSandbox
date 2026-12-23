import Foundation
import FinanceDomain

/// Filters for the Discover screen. Only categories the instrument list actually has are offered.
public enum AssetFilter: Hashable, Sendable, Identifiable {
    case all
    case watchlist
    case owned
    case type(MarketData.InstrumentType)
    case assetClass(MarketData.AssetClass)

    public var id: String {
        switch self {
        case .all: return "all"
        case .watchlist: return "watchlist"
        case .owned: return "owned"
        case .type(let t): return "type.\(t.rawValue)"
        case .assetClass(let c): return "class.\(c.rawValue)"
        }
    }

    public var title: String {
        switch self {
        case .all: return "All"
        case .watchlist: return "Watchlist"
        case .owned: return "Owned"
        case .type(.etf): return "ETFs"
        case .type(.mutualFund): return "Mutual funds"
        case .type(.stock): return "Stocks"
        case .assetClass(let c): return c.label
        }
    }

    /// All, Watchlist, Owned, then the instrument types and asset classes that exist, in list order.
    public static func available(_ instruments: [MarketData.Instrument] = MarketData.instruments) -> [AssetFilter] {
        var types: [MarketData.InstrumentType] = []
        var classes: [MarketData.AssetClass] = []
        for i in instruments {
            if !types.contains(i.type) { types.append(i.type) }
            if !classes.contains(i.assetClass) { classes.append(i.assetClass) }
        }
        return [.all, .watchlist, .owned] + types.map(AssetFilter.type) + classes.map(AssetFilter.assetClass)
    }
}

public enum AssetSearch {
    /// Instruments matching the text and filter. Symbol matches come first, then name matches,
    /// then matches on type, asset class or description.
    public static func results(_ query: String, filter: AssetFilter, watchlist: [String], owned: Set<String>,
                               instruments: [MarketData.Instrument] = MarketData.instruments) -> [MarketData.Instrument] {
        let filtered = instruments.filter { i in
            switch filter {
            case .all: return true
            case .watchlist: return watchlist.contains(i.id)
            case .owned: return owned.contains(i.id)
            case .type(let t): return i.type == t
            case .assetClass(let c): return i.assetClass == c
            }
        }
        let text = normalize(query)
        guard !text.isEmpty else { return filtered }
        let scored = filtered.enumerated().compactMap { index, i -> (Int, Int, MarketData.Instrument)? in
            let symbol = normalize(i.symbol), name = normalize(i.name)
            let rank: Int
            if symbol == text { rank = 0 }
            else if symbol.hasPrefix(text) { rank = 1 }
            else if name.hasPrefix(text) || name.contains(" " + text) { rank = 2 }
            else if name.contains(text) { rank = 3 }
            else if [i.typeLabel, i.assetClass.label, i.description, i.holdingsSummary].contains(where: { normalize($0).contains(text) }) { rank = 4 }
            else { return nil }
            return (rank, index, i)
        }
        return scored.sorted { ($0.0, $0.1) < ($1.0, $1.1) }.map(\.2)
    }

    static func normalize(_ text: String) -> String {
        text.folding(options: [.caseInsensitive, .diacriticInsensitive], locale: Locale(identifier: "en_US"))
            .trimmingCharacters(in: .whitespacesAndNewlines)
    }

    /// Case- and accent-insensitive "contains", for matching lessons by title.
    public static func matches(_ text: String, query: String) -> Bool {
        let q = normalize(query)
        return q.isEmpty || normalize(text).contains(q)
    }
}
