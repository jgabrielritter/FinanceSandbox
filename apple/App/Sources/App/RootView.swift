import SwiftUI

/// Top-level navigation: a tab bar on iPhone, a sidebar split view on iPad and Mac.
struct RootView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.horizontalSizeClass) private var sizeClass
    @State private var section: AppSection? = .dashboard

    var body: some View {
        switch model.phase {
        case .loading:
            ProgressView("Opening your simulation…")
        case .blocked(let message):
            BlockedView(message: message)
        case .ready:
            content
                .alert("Move your earlier simulation?", isPresented: .constant(model.previousAppDataNeedsDecision)) {
                    Button("Keep this one", role: .cancel) { model.keepCurrentSimulation() }
                    Button("Move it over") { model.importPreviousAppData() }
                } message: {
                    Text("A simulation from the previous version of Finance Sandbox is on this device. Moving it over replaces the simulation shown now; the previous version's copy is not changed.")
                }
        }
    }

    @ViewBuilder private var content: some View {
        #if os(macOS)
        split
        #else
        if sizeClass == .compact { tabs } else { split }
        #endif
    }

    private var tabs: some View {
        TabView(selection: Binding(get: { section ?? .dashboard }, set: { section = $0 })) {
            ForEach(AppSection.allCases) { item in
                NavigationStack { item.destination }
                    .tabItem { Label(item.title, systemImage: item.symbol) }
                    .tag(item)
            }
        }
    }

    private var split: some View {
        NavigationSplitView {
            List(AppSection.allCases, selection: $section) { item in
                Label(item.title, systemImage: item.symbol).tag(item)
            }
            .navigationTitle("Finance Sandbox")
        } detail: {
            NavigationStack { (section ?? .dashboard).destination }
        }
    }
}

enum AppSection: String, CaseIterable, Identifiable, Hashable {
    case dashboard, accounts, budget, settings

    var id: String { rawValue }

    var title: String {
        switch self {
        case .dashboard: return "Overview"
        case .accounts: return "Accounts"
        case .budget: return "Budget"
        case .settings: return "Settings"
        }
    }

    var symbol: String {
        switch self {
        case .dashboard: return "chart.pie"
        case .accounts: return "building.columns"
        case .budget: return "list.bullet.rectangle"
        case .settings: return "gearshape"
        }
    }

    @MainActor @ViewBuilder var destination: some View {
        switch self {
        case .dashboard: DashboardView()
        case .accounts: AccountsView()
        case .budget: BudgetView()
        case .settings: SettingsView()
        }
    }
}

/// Shown when saved data must not be touched (newer version, failed upgrade or integrity).
struct BlockedView: View {
    let message: String

    var body: some View {
        NavigationStack {
        ContentUnavailableView {
            Label("Your simulation needs attention", systemImage: "exclamationmark.triangle")
        } description: {
            Text(message)
        } actions: {
            NavigationLink("Open data settings") { SettingsView() }
        }
        }
    }
}
