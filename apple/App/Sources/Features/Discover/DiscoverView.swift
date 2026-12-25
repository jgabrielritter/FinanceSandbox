import SwiftUI
import FinanceDomain
import FinancePresentation

/// Search and browse the simulator's fictional investments, and find lessons by title. Each result
/// shows ticker, name, category, latest synthetic price, change, any position held, and a watchlist
/// control (plus when not saved, checkmark when saved) that saves to the profile at once.
struct DiscoverView: View {
    @Environment(AppModel.self) private var model
    var initialFilter: AssetFilter = .all
    @State private var query = ""
    @State private var filter: AssetFilter?
    @State private var ticket: TicketRequest?
    @State private var notice: String?
    @Namespace private var filterIndicator
    @Environment(\.reducedMotion) private var reducedMotion

    var body: some View {
        let active = filter ?? initialFilter
        let snapshot = model.investingSnapshot
        let held = InvestAccount.allCases.compactMap { snapshot.view($0) }.flatMap(\.holdings)
        let owned = Set(held.map(\.instrument.id))
        let watchlist = model.investing.watchlist
        let results = AssetSearch.results(query, filter: active, watchlist: watchlist, owned: owned)
        let quotes = Dictionary(uniqueKeysWithValues: model.quotes.map { ($0.instrument.id, $0) })
        let lessons = query.trimmingCharacters(in: .whitespaces).isEmpty ? [] : LearningCatalog.standard.lessons.filter {
            AssetSearch.matches($0.title, query: query) || AssetSearch.matches($0.summary, query: query)
        }
        let brokerageOpen = snapshot.view(.brokerage)?.opened == true
        List { Group {
            Section {
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: Spacing.s) {
                        ForEach(AssetFilter.available()) { option in
                            Button(option.title) { withMotion(Motion.interaction, reduced: reducedMotion) { filter = option } }
                                .buttonStyle(ChipButtonStyle(selected: option == active, namespace: filterIndicator))
                                .accessibilityAddTraits(option == active ? .isSelected : [])
                        }
                    }
                    .padding(.vertical, Spacing.xs)
                }
                .listRowInsets(EdgeInsets(top: 0, leading: Layout.screenPadding, bottom: 0, trailing: Layout.screenPadding))
                .listRowBackground(Color.clear)
                .haptic(.selectionChange, trigger: active)
            }
            if let notice {
                Section { Label(notice, systemImage: "checkmark.circle").foregroundStyle(Palette.positive) }
            }
            Section {
                if results.isEmpty {
                    Text(active == .watchlist && query.isEmpty ? ContentStandards.Empty.watchlist : ContentStandards.Empty.searchResults)
                        .foregroundStyle(Palette.textSecondary)
                        .motionTransition(.fade)
                }
                ForEach(results) { instrument in
                    let quote = quotes[instrument.id]
                    let units = held.filter { $0.instrument.id == instrument.id }.reduce(0) { $0 + $1.quantityUnits }
                    HStack(spacing: 0) {
                        NavigationLink { SecurityView(instrumentId: instrument.id) } label: {
                            AssetRow(instrument: instrument, price: quote?.price?.priceCents, changeBps: quote?.dayChange?.changeBps,
                                     changeCaption: "since the previous close",
                                     detail: "\(instrument.typeLabel) · \(instrument.assetClass.label)\(units > 0 ? " · you own \(Holdings.formatShares(units))" : "")",
                                     trend: MonthTrend.values(instrument.id, today: model.today))
                        }
                        WatchButton(instrument: instrument)
                    }
                    .contextMenu {
                        if brokerageOpen { Button("Trade \(instrument.symbol)", systemImage: "arrow.left.arrow.right") { ticket = TicketRequest(account: .brokerage, instrumentId: instrument.id, side: .buy) } }
                    }
                }
            } header: {
                Text(active == .all ? "Investments" : active.title)
            } footer: {
                Text("Prices are the latest synthetic close; the line is the past month. Tap the plus to add to your watchlist, the checkmark to remove.")
            }
            if !lessons.isEmpty {
                Section("Lessons") {
                    ForEach(lessons) { lesson in
                        NavigationLink { LessonView(lessonId: lesson.id) } label: {
                            VStack(alignment: .leading, spacing: Spacing.xxs) {
                                Text(lesson.title)
                                Text(lesson.summary).font(AppFont.caption).foregroundStyle(Palette.textSecondary).lineLimit(2)
                            }
                        }
                    }
                }
            }
            Section { DataNotice(compact: true) }
        }.listRowBackground(Palette.surface) }
        .themedList()
        .navigationTitle("Discover")
        .searchable(text: $query, prompt: "Ticker, name or lesson")
        // Results slide into place as the query or filter narrows them. Short, so fast typing stays
        // responsive; the search itself is synchronous and never waits on the animation.
        .motion(Motion.interaction, value: results.map(\.id))
        .motion(Motion.modal, value: notice)
        .sheet(item: $ticket) { request in OrderTicketView(request: request) { notice = $0 } }
        .announce(notice)
    }
}
