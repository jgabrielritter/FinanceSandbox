import SwiftUI
import FinancePersistence

/// Top-level navigation: a tab bar on iPhone, a sidebar split view on iPad and Mac.
struct RootView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.horizontalSizeClass) private var sizeClass
    @State private var section: AppSection? = .dashboard
    @State private var showingSetup = false
    /// The sidebar starts open on iPad and Mac, beside the content rather than over it, so picking a
    /// section in portrait does not leave a sidebar covering the screen. It can still be hidden.
    @State private var columns: NavigationSplitViewVisibility = .all

    var body: some View {
        phaseContent.appearance(model.phase == .playing ? model.settings : nil)
    }

    @ViewBuilder private var phaseContent: some View {
        switch model.phase {
        case .loading:
            ProgressView("Opening your saves…")
        case .start:
            StartView()
        case .blocked(let message, let profile):
            BlockedView(message: message, profile: profile)
        case .playing:
            content
                .sheet(isPresented: $showingSetup) { OnboardingView(rerun: false) }
                .onAppear { if model.needsOnboarding { showingSetup = true } }
                .onChange(of: model.activeProfile?.id) { if model.needsOnboarding { showingSetup = true } }
                .safeAreaInset(edge: .top) {
                    if case .failed(let message) = model.saveStatus {
                        Label("Your last change was not saved: \(message)", systemImage: "exclamationmark.triangle.fill")
                            .font(.footnote).padding(8).frame(maxWidth: .infinity)
                            .background(.red.opacity(0.15))
                    }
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
                NavigationStack { item.destination.toolbar { ToolbarItem(placement: .status) { SaveStatusView() } } }
                    .tabItem { Label(item.title, systemImage: item.symbol) }
                    .tag(item)
            }
        }
    }

    private var split: some View {
        NavigationSplitView(columnVisibility: $columns) {
            List(AppSection.allCases, selection: $section) { item in
                Label(item.title, systemImage: item.symbol).tag(item)
                    .accessibilityElement(children: .combine)
                    .accessibilityIdentifier("sidebar.\(item.title)")
            }
            .navigationTitle("Finance Sandbox")
        } detail: {
            NavigationStack { (section ?? .dashboard).destination.toolbar { ToolbarItem(placement: .status) { SaveStatusView() } } }
        }
        .navigationSplitViewStyle(.balanced)
    }
}

enum AppSection: String, CaseIterable, Identifiable, Hashable {
    case dashboard, learn, accounts, budget, investing, settings

    var id: String { rawValue }

    var title: String {
        switch self {
        case .dashboard: return "Overview"
        case .learn: return "Learn"
        case .accounts: return "Accounts"
        case .budget: return "Budget"
        case .investing: return "Investing"
        case .settings: return "Settings"
        }
    }

    var symbol: String {
        switch self {
        case .dashboard: return "chart.pie"
        case .learn: return "graduationcap"
        case .accounts: return "building.columns"
        case .budget: return "list.bullet.rectangle"
        case .investing: return "chart.line.uptrend.xyaxis"
        case .settings: return "gearshape"
        }
    }

    @MainActor @ViewBuilder var destination: some View {
        switch self {
        case .dashboard: DashboardView()
        case .learn: LearnView()
        case .accounts: AccountsView()
        case .budget: BudgetView()
        case .investing: InvestingView()
        case .settings: SettingsView()
        }
    }
}

/// Shown when a save must not be touched (newer version, failed upgrade, integrity). Nothing was overwritten.
struct BlockedView: View {
    @Environment(AppModel.self) private var model
    let message: String
    let profile: UUID?

    var body: some View {
        NavigationStack {
            ContentUnavailableView {
                Label("This save needs attention", systemImage: "exclamationmark.triangle")
            } description: {
                Text(message + " Nothing was changed.")
            } actions: {
                if let profile {
                    Button("Restore the copy from the last successful open") { _ = model.recover(profile) }
                }
                Button("Back to start screen") { model.quitToStart() }
            }
        }
    }
}

/// Theme, text size and motion from the open profile's settings, as the web app applies them.
/// "Match system" leaves the device setting in charge. Text size sets a minimum, so a larger
/// system text size still wins.
struct AppearanceModifier: ViewModifier {
    let settings: FinancePersistence.Settings?

    func body(content: Content) -> some View {
        content
            .preferredColorScheme(colorScheme)
            .dynamicTypeSize(typeRange)
            .transaction { transaction in
                if settings?.motion == .reduce { transaction.disablesAnimations = true; transaction.animation = nil }
            }
    }

    private var colorScheme: ColorScheme? {
        switch settings?.theme {
        case .light: return .light
        case .dark: return .dark
        default: return nil
        }
    }

    private var typeRange: ClosedRange<DynamicTypeSize> {
        switch settings?.textSize {
        case .large: return .xLarge ... .accessibility5
        case .larger: return .xxxLarge ... .accessibility5
        default: return .xSmall ... .accessibility5
        }
    }
}

extension View {
    func appearance(_ settings: FinancePersistence.Settings?) -> some View { modifier(AppearanceModifier(settings: settings)) }
}
