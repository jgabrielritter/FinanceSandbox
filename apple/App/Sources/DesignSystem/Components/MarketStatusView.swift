import SwiftUI
import FinanceDomain
import FinancePresentation

/// The simulated market's status for the simulation date. It is kept apart from the real U.S.
/// exchanges' status, which only the Market Adaptive appearance uses.
struct SimulatedMarketPill: View {
    let today: SimDate

    var body: some View {
        let open = MarketData.isTradingDay(today)
        StatusPill(text: open ? "Simulated market open" : "Simulated market closed",
                   symbol: open ? "circle.fill" : "moon.fill", tone: open ? .positive : .neutral)
            .accessibilityLabel(open ? "Simulated market: a trading day in the simulation" : "Simulated market: closed for the weekend in the simulation. Market orders fill at the next simulated close.")
    }
}

/// The real exchanges right now, for Settings.
struct ExchangeStatusRow: View {
    var body: some View {
        let status = ThemeManager.shared.exchangeStatus
        LabeledContent {
            Text(status.summary()).multilineTextAlignment(.trailing)
        } label: {
            Label(ContentStandards.Simulation.realExchange, systemImage: status.isOpen ? "sun.max" : "moon")
        }
        .accessibilityElement(children: .combine)
    }
}
