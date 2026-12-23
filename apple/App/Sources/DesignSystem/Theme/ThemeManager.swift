import SwiftUI
import Observation
import FinancePresentation

/// Owns the device's appearance preferences and turns them into a colour scheme and an accent.
///
/// One shared instance, observed by SwiftUI: any view that reads `Palette.primary`, a preference
/// or the market status during its body is redrawn when that value changes, so a new accent or
/// appearance applies across open screens at once. Preferences are saved to `UserDefaults` on
/// every change (see `ThemePreferences`); nothing here touches the profile's save.
@Observable
final class ThemeManager: @unchecked Sendable {
    static let shared = ThemeManager()

    private(set) var preferences: ThemePreferences
    /// Today's direction of the learner's investments, for the performance accent. Set by the root view.
    var todaysDirection: PerformanceDirection?
    /// Changes at each market open and close, so Market Adaptive is re-resolved on time.
    private(set) var clock = Date()

    @ObservationIgnored private let store: ThemePreferencesStore
    @ObservationIgnored private var clockTask: Task<Void, Never>?
    /// UI tests can force light or dark (`--ui-testing-appearance dark`). Debug builds only.
    @ObservationIgnored private var forcedScheme: ColorScheme?

    init(store: ThemePreferencesStore = ThemePreferencesStore()) {
        self.store = store
        #if DEBUG
        // UI tests start from default preferences, like they start from an empty save library.
        let args = ProcessInfo.processInfo.arguments
        if args.contains("--ui-testing-reset") { store.reset() }
        var loaded = store.load()
        if let i = args.firstIndex(of: "--ui-testing-accent"), i + 1 < args.count, let accent = AccentChoice(rawValue: args[i + 1]) { loaded.accent = accent }
        if let i = args.firstIndex(of: "--ui-testing-appearance"), i + 1 < args.count { forcedScheme = args[i + 1] == "dark" ? .dark : .light }
        preferences = loaded
        #else
        preferences = store.load()
        #endif
    }

    func update(_ edit: (inout ThemePreferences) -> Void) {
        var next = preferences
        edit(&next)
        guard next != preferences else { return }
        preferences = next
        store.save(next)
    }

    // MARK: - Appearance

    /// nil follows the device.
    func colorScheme(profileTheme: AppearancePreference?) -> ColorScheme? {
        if let forcedScheme { return forcedScheme }
        switch ThemeResolver.colorScheme(preferences, profileTheme: profileTheme, at: clock) {
        case .light?: return .light
        case .dark?: return .dark
        case nil: return nil
        }
    }

    /// The real U.S. exchange session right now (not the simulation's market).
    var exchangeStatus: ExchangeCalendar.Status { ExchangeCalendar.usEquities.status(at: clock) }

    /// Re-reads the clock at the next market open or close (and every 15 minutes as a safety net,
    /// for time zone or clock changes). Only runs while Market Adaptive is on.
    @MainActor
    func startMarketClock() {
        clockTask?.cancel()
        clock = Date()
        guard preferences.appearance == .marketAdaptive else { return }
        clockTask = Task { @MainActor [weak self] in
            while !Task.isCancelled {
                let now = Date()
                let next = ExchangeCalendar.usEquities.nextTransition(after: now)
                let wait = max(1, min(next.timeIntervalSince(now) + 1, 15 * 60))
                try? await Task.sleep(for: .seconds(wait))
                guard let self, !Task.isCancelled else { return }
                self.clock = Date()
            }
        }
    }

    // MARK: - Accent

    var accentColor: Color {
        if preferences.accentMode == .performance, let d = todaysDirection, d != .flat {
            return d == .up ? Palette.positive : Palette.negative
        }
        let accent = preferences.accent
        return Color.dynamic(light: accent.light, dark: accent.dark)
    }

    /// Labels on a filled accent.
    var onAccentColor: Color {
        if preferences.accentMode == .performance, let d = todaysDirection, d != .flat {
            let role: ColorRole = d == .up ? .positive : .negative
            return Color.dynamic(light: role.value(in: .light).readableForeground, dark: role.value(in: .dark).readableForeground,
                                 lightHighContrast: role.value(in: .lightHighContrast).readableForeground,
                                 darkHighContrast: role.value(in: .darkHighContrast).readableForeground)
        }
        let accent = preferences.accent
        return Color.dynamic(light: accent.foreground(for: .light), dark: accent.foreground(for: .dark))
    }

    var hideBalances: Bool { preferences.hideBalances }
    var hapticsEnabled: Bool { preferences.haptics }
}
