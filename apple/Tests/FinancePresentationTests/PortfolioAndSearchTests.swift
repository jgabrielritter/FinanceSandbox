import Foundation
import Testing
@testable import FinanceDomain
import FinancePersistence
@testable import FinancePresentation

@Suite("Portfolio overview and search")
struct PortfolioAndSearchTests {
    /// The starting profile every new game uses (bundled with the app).
    static func startingDocument() throws -> AppDocument {
        let url = URL(fileURLWithPath: #filePath).deletingLastPathComponent().appendingPathComponent("../../App/Resources/InitialState.json")
        return try AppDocument(json: Data(contentsOf: url))
    }

    @Test func overviewAddsUpTheEngineFigures() throws {
        let doc = try Self.startingDocument()
        let views = InvestAccount.allCases.map { Portfolio.view(doc.ledger, doc.investing.orders, today: doc.today, account: $0) }
        let overview = PortfolioOverview(views)
        let open = views.filter(\.opened)
        #expect(!open.isEmpty)
        #expect(overview.totalValue == open.reduce(Cents.zero) { $0 + $1.totalValue })
        #expect(overview.unrealizedGain == open.reduce(Cents.zero) { $0 + $1.unrealizedGain })
        #expect(overview.holdingsValue + overview.cash == overview.totalValue)
        // The summary's investments figure comes from the same ledger.
        let snapshot = FinancialSummary.snapshot(doc.ledger, .profile, asOf: doc.today)
        #expect(overview.holdingsValue == snapshot.investments || overview.totalValue == snapshot.investments)
        if let top = overview.topMover { #expect(top.dayChangeBps > 0) }
        if let low = overview.biggestDecliner { #expect(low.dayChangeBps < 0) }
    }

    @Test func combinedHistoryCarriesValuesForward() {
        let a = [Portfolio.ValuePoint(date: "2026-11-02", value: 100, contributed: 100, returnBps: 0),
                 Portfolio.ValuePoint(date: "2026-11-03", value: 110, contributed: 100, returnBps: 1000),
                 Portfolio.ValuePoint(date: "2026-11-04", value: 120, contributed: 100, returnBps: 2000)]
        let b = [Portfolio.ValuePoint(date: "2026-11-03", value: 50, contributed: 50, returnBps: 0)]
        let combined = PortfolioOverview.combinedHistory([a, b, []])
        #expect(combined.map(\.date) == ["2026-11-02", "2026-11-03", "2026-11-04"])
        #expect(combined.map(\.value) == [1.00, 1.60, 1.70])
    }

    @Test func holdingsSortOrders() throws {
        let doc = try Self.startingDocument()
        let holdings = InvestAccount.allCases.flatMap { Portfolio.view(doc.ledger, doc.investing.orders, today: doc.today, account: $0).holdings }
        let byValue = HoldingSortOrder.marketValue.sorted(holdings)
        #expect(byValue.map(\.marketValue) == byValue.map(\.marketValue).sorted(by: >))
        let byName = HoldingSortOrder.alphabetical.sorted(holdings)
        #expect(byName.map(\.instrument.symbol) == byName.map(\.instrument.symbol).sorted { $0.localizedStandardCompare($1) == .orderedAscending })
        let byDay = HoldingSortOrder.dayChange.sorted(holdings).compactMap(HoldingSortOrder.dayChangeBps)
        #expect(byDay == byDay.sorted(by: >))
        #expect(HoldingSortOrder.totalReturn.sorted(holdings).count == holdings.count)
    }

    @Test func searchFindsBySymbolFirstAndFilters() {
        let first = MarketData.instruments[0]
        let results = AssetSearch.results(first.symbol.lowercased(), filter: .all, watchlist: [], owned: [])
        #expect(results.first?.id == first.id)
        #expect(AssetSearch.results("", filter: .all, watchlist: [], owned: []).count == MarketData.instruments.count)
        #expect(AssetSearch.results("", filter: .watchlist, watchlist: [first.id], owned: []).map(\.id) == [first.id])
        #expect(AssetSearch.results("", filter: .owned, watchlist: [], owned: []).isEmpty)
        let stocks = AssetSearch.results("", filter: .type(.stock), watchlist: [], owned: [])
        #expect(stocks.allSatisfy { $0.type == .stock })
        #expect(AssetSearch.results("zzzz-not-an-asset", filter: .all, watchlist: [], owned: []).isEmpty)
        // Only categories that exist are offered.
        let filters = AssetFilter.available()
        for case .type(let t) in filters { #expect(MarketData.instruments.contains { $0.type == t }) }
    }
}
