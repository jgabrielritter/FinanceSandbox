import SwiftUI
import FinanceDomain
import FinancePresentation

/// One fictional instrument in a list: ticker and name, a month's trend, price and change.
struct AssetRow<Accessory: View>: View {
    let instrument: MarketData.Instrument
    /// The latest synthetic close.
    var price: Cents?
    /// Change shown on the right, in basis points.
    var changeBps: Int?
    var changeCaption: String?
    /// A line under the name, such as "2.5 shares · $412.00".
    var detail: String?
    var trend: [Double] = []
    @ViewBuilder var accessory: Accessory

    var body: some View {
        HStack(spacing: Spacing.m) {
            VStack(alignment: .leading, spacing: Spacing.xxs) {
                Text(instrument.symbol).font(AppFont.headline).foregroundStyle(Palette.textPrimary)
                Text(detail ?? instrument.name).font(AppFont.caption).foregroundStyle(Palette.textSecondary).lineLimit(1)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            if trend.count >= 2 {
                Sparkline(values: trend).frame(width: 56, height: 26)
            }
            VStack(alignment: .trailing, spacing: Spacing.xxs) {
                Text(price.map { MoneyFormat.string($0) } ?? "—").font(AppFont.number).foregroundStyle(Palette.textPrimary)
                if let changeBps {
                    ChangeText(bps: changeBps, digits: 2).font(AppFont.caption.weight(.semibold))
                } else {
                    Text("No change yet").font(AppFont.caption).foregroundStyle(Palette.textSecondary)
                }
            }
            accessory
        }
        .padding(.vertical, Spacing.s)
        .contentShape(Rectangle())
        .accessibilityElement(children: .combine)
        .accessibilityLabel(spoken)
    }

    private var spoken: String {
        var parts = ["\(instrument.symbol), \(instrument.name)"]
        if let detail { parts.append(detail) }
        parts.append(price.map { "price \(MoneyFormat.string($0))" } ?? "no price yet")
        if let changeBps {
            parts.append("\(PerformanceDirection(bps: changeBps).spokenWord) \(MoneyMath.formatRate(abs(changeBps), digits: 2))\(changeCaption.map { " \($0)" } ?? "")")
        }
        return parts.joined(separator: ", ")
    }
}

extension AssetRow where Accessory == EmptyView {
    init(instrument: MarketData.Instrument, price: Cents?, changeBps: Int?, changeCaption: String? = nil, detail: String? = nil, trend: [Double] = []) {
        self.init(instrument: instrument, price: price, changeBps: changeBps, changeCaption: changeCaption, detail: detail, trend: trend) { EmptyView() }
    }
}

/// Add to or remove from the watchlist: a plus when not saved, a checkmark when saved. Saves to the
/// profile at once through the engine, with a haptic, a spoken confirmation and the plus turning
/// into a checkmark (a symbol replace, so it never jumps).
struct WatchButton: View {
    @Environment(AppModel.self) private var model
    let instrument: MarketData.Instrument
    var showsLabel = false
    @State private var failed = false
    @Environment(\.reducedMotion) private var reducedMotion

    var body: some View {
        let watching = model.investing.watchlist.contains(instrument.id)
        Button {
            // The engine saves at once; the animation only moves rows in lists that show the watchlist.
            let result = withMotion(Motion.card, reduced: reducedMotion) { model.setWatching(instrument.id, !watching) }
            switch result {
            case .failure: failed = true
            case .success:
                AccessibilityAnnouncer.announce(watching ? "\(instrument.symbol) removed from your watchlist" : "\(instrument.symbol) added to your watchlist")
            }
        } label: {
            Group {
                if showsLabel {
                    Label(watching ? "On watchlist" : "Watch", systemImage: watching ? "checkmark.circle.fill" : "plus.circle")
                } else {
                    Image(systemName: watching ? "checkmark.circle.fill" : "plus.circle")
                        .font(.title3)
                }
            }
            .contentTransition(.symbolEffect(.replace))
            .foregroundStyle(watching ? Palette.accent : Palette.textSecondary)
            .frame(minWidth: Layout.minTouch, minHeight: Layout.minTouch)
            .contentShape(Rectangle())
        }
        .buttonStyle(.borderless)
        .accessibilityLabel(watching ? "\(ContentStandards.Actions.removeFromWatchlist): \(instrument.symbol)" : "\(ContentStandards.Actions.addToWatchlist): \(instrument.symbol)")
        .accessibilityAddTraits(watching ? .isSelected : [])
        .haptic(.watchlistToggle, trigger: watching)
        .alert("The watchlist could not be saved", isPresented: $failed) { Button("OK", role: .cancel) {} }
    }
}

/// A ledger transaction with its effective date and direction-aware amount.
struct TransactionRow: View {
    @Environment(AppModel.self) private var model
    let transaction: LedgerTransaction

    var body: some View {
        let flow = FinancialSummary.displayFlow(model.ledger, transaction)
        HStack(spacing: Spacing.m) {
            IconBadge(symbol: symbol(flow.direction), neutral: true)
            VStack(alignment: .leading, spacing: Spacing.xxs) {
                Text(transaction.description).font(AppFont.body).foregroundStyle(Palette.textPrimary).lineLimit(2)
                HStack(spacing: 4) {
                    Text(transaction.effectiveDate.formatted(.short))
                    if transaction.status != .posted { Text("· \(transaction.status == .pending ? "Scheduled" : "Cancelled")") }
                }
                .font(AppFont.caption)
                .foregroundStyle(Palette.textSecondary)
            }
            Spacer()
            MoneyText(amount: flow.amount, style: flow.direction == .internalMove ? .plain : .signed, font: AppFont.smallNumber)
        }
        .accessibilityElement(children: .combine)
    }

    private func symbol(_ direction: FinancialSummary.DisplayFlow.Direction) -> String {
        switch direction {
        case .incoming: return "arrow.down.left"
        case .outgoing: return "arrow.up.right"
        case .internalMove: return "arrow.left.arrow.right"
        }
    }
}
