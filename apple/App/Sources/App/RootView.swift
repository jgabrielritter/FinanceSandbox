import SwiftUI
import FinancePersistence
import FinancePresentation

/// Which section is showing. Home's shortcuts use it to switch tabs.
@MainActor
@Observable
final class AppRouter {
    var section: AppSection = .home
}

/// Top-level navigation: five sections in a tab bar on iPhone (Financial Tools, Scenarios and Progress
/// open from Home there) and all eight in a sidebar on iPad and Mac.
struct RootView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.horizontalSizeClass) private var sizeClass
    @State private var router = AppRouter()
    @State private var showingSetup = false
    /// The sidebar starts open on iPad and Mac, beside the content rather than over it, so picking a
    /// section in portrait does not leave a sidebar covering the screen. It can still be hidden.
    @State private var columns: NavigationSplitViewVisibility = .all

    var body: some View {
        phaseContent
            // Start screen, game and blocked states cross-fade rather than cut.
            .motion(Motion.navigation, value: model.phase)
            .environment(router)
            .appearance(model.phase == .playing ? model.settings : nil)
    }

    @ViewBuilder private var phaseContent: some View {
        switch model.phase {
        case .loading:
            ProgressView(ContentStandards.Loading.saves)
                .transition(.opacity)
        case .start:
            StartView()
                .transition(.opacity)
        case .blocked(let message, let profile):
            BlockedView(message: message, profile: profile)
                .transition(.opacity)
        case .playing:
            content
                .transition(.opacity)
                .sheet(isPresented: $showingSetup) { OnboardingView(rerun: false) }
                .onAppear { if model.needsOnboarding { showingSetup = true } }
                .onChange(of: model.activeProfile?.id) { if model.needsOnboarding { showingSetup = true } }
                .safeAreaInset(edge: .top) {
                    if case .failed(let message) = model.saveStatus {
                        Label("\(ContentStandards.Failure.notSaved) \(message)", systemImage: "exclamationmark.triangle.fill")
                            .font(.footnote).padding(8).frame(maxWidth: .infinity)
                            .foregroundStyle(Palette.negative)
                            .background(Palette.negative.opacity(0.12))
                    }
                }
                .task(id: model.revision) {
                    // The performance accent follows the day's direction of the learner's investments.
                    ThemeManager.shared.todaysDirection = model.investingSnapshot.overview.todaysDirection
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

    #if os(iOS)
    /// The save status sits in the top bar on iPhone, so no extra strip appears above the tab bar.
    private var tabs: some View {
        @Bindable var router = router
        return TabView(selection: $router.section) {
            ForEach(AppSection.tabs) { item in
                NavigationStack { item.destination.toolbar { ToolbarItem(placement: .topBarLeading) { SaveStatusView().labelStyle(.iconOnly) } } }
                    .tabItem { Label(item.title, systemImage: item.symbol) }
                    .tag(item)
            }
        }
    }
    #endif

    private var split: some View {
        NavigationSplitView(columnVisibility: $columns) {
            List(AppSection.allCases, selection: Binding<AppSection?>(get: { router.section }, set: { if let s = $0 { router.section = s } })) { item in
                Label(item.title, systemImage: item.symbol).tag(item)
                    .accessibilityElement(children: .combine)
                    .accessibilityIdentifier("sidebar.\(item.title)")
            }
            .navigationTitle("Finance Sandbox")
        } detail: {
            NavigationStack { router.section.destination.toolbar { ToolbarItem(placement: .status) { SaveStatusView() } } }
                .id(router.section)
        }
        .navigationSplitViewStyle(.balanced)
    }
}

enum AppSection: String, CaseIterable, Identifiable, Hashable {
    case home, investing, money, tools, learn, scenarios, progress, profile

    /// The iPhone tab bar keeps five sections so nothing moves into a More list.
    static let tabs: [AppSection] = [.home, .investing, .money, .learn, .profile]

    var id: String { rawValue }

    var title: String {
        switch self {
        case .home: return "Home"
        case .investing: return "Investing"
        case .money: return "Money"
        case .learn: return "Learn"
        case .profile: return "Profile"
        case .tools: return "Financial Tools"
        case .scenarios: return "Scenarios"
        case .progress: return "Progress"
        }
    }

    var symbol: String {
        switch self {
        case .home: return "house"
        case .investing: return "chart.line.uptrend.xyaxis"
        case .money: return "banknote"
        case .learn: return "graduationcap"
        case .profile: return "person.crop.circle"
        case .tools: return "function"
        case .scenarios: return "signpost.right.and.left"
        case .progress: return "rosette"
        }
    }

    @MainActor @ViewBuilder var destination: some View {
        switch self {
        case .home: DashboardView()
        case .investing: InvestingView()
        case .money: MoneyView()
        case .learn: LearnView()
        case .profile: SettingsView()
        case .tools: ToolsView()
        case .scenarios: ScenariosView()
        case .progress: ProgressHubView()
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

/// Appearance for the whole app: colour scheme (profile theme, or Market Adaptive from the device
/// preferences), accent tint, text size and motion. "Match system" leaves the device in charge.
/// Text size sets a minimum, so a larger system text size still wins.
struct AppearanceModifier: ViewModifier {
    let settings: FinancePersistence.Settings?
    @Environment(\.accessibilityReduceMotion) private var systemReduceMotion
    @Environment(\.scenePhase) private var scenePhase

    func body(content: Content) -> some View {
        let theme = ThemeManager.shared
        let reduced = systemReduceMotion || settings?.motion == .reduce
        content
            .preferredColorScheme(theme.colorScheme(profileTheme: profileTheme))
            .tint(Palette.accent)
            .dynamicTypeSize(typeRange)
            .environment(\.reducedMotion, reduced)
            .transaction { transaction in
                if settings?.motion == .reduce { transaction.disablesAnimations = true; transaction.animation = nil }
            }
            // The accent, and light and dark, cross-fade across every surface at once instead of
            // snapping; Reduce Motion switches instantly. Colours change together, so there is no
            // moment where cards and text disagree.
            .animation(reduced ? nil : Motion.navigation.animation, value: theme.preferences.accent)
            .animation(reduced ? nil : Motion.navigation.animation, value: theme.colorScheme(profileTheme: profileTheme))
            .task(id: theme.preferences.appearance) { theme.startMarketClock() }
            .onChange(of: scenePhase) { _, phase in if phase == .active { theme.startMarketClock() } }
    }

    private var profileTheme: AppearancePreference? {
        switch settings?.theme {
        case .light?: return .light
        case .dark?: return .dark
        case .system?: return .system
        case nil: return nil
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
