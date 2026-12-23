import Foundation

/// How the app chooses light or dark.
public enum AppearancePreference: String, CaseIterable, Identifiable, Codable, Sendable {
    case system, light, dark
    /// Light during the U.S. stock market's regular session, dark outside it.
    case marketAdaptive

    public var id: String { rawValue }

    public var title: String {
        switch self {
        case .system: return "System Default"
        case .light: return "Always Light"
        case .dark: return "Always Dark"
        case .marketAdaptive: return "Market Adaptive"
        }
    }
}

/// Chart presentation the user prefers.
public enum ChartStyle: String, CaseIterable, Identifiable, Codable, Sendable {
    case standard, advanced
    public var id: String { rawValue }
    public var title: String { self == .standard ? "Standard" : "Advanced" }
}

/// Appearance and display preferences that belong to the device, not to a player profile.
///
/// They are kept in `UserDefaults` as one JSON value, so the save document (shared with the web
/// app) is unchanged. The profile's own theme setting stays the source of truth for System, Light
/// and Dark while a profile is open; `appearance` mirrors it so the start screen matches.
public struct ThemePreferences: Codable, Hashable, Sendable {
    public var appearance: AppearancePreference
    public var accent: AccentChoice
    public var accentMode: AccentMode
    public var hideBalances: Bool
    public var defaultChartRange: ChartRange
    public var chartStyle: ChartStyle
    /// Offer the swipe-up gesture on order review. A button is always there too.
    public var swipeToConfirm: Bool
    /// Haptic feedback for selections and confirmations.
    public var haptics: Bool

    public init(appearance: AppearancePreference = .system, accent: AccentChoice = .green, accentMode: AccentMode = .standard,
                hideBalances: Bool = false, defaultChartRange: ChartRange = .threeMonths, chartStyle: ChartStyle = .standard,
                swipeToConfirm: Bool = true, haptics: Bool = true) {
        self.appearance = appearance
        self.accent = accent
        self.accentMode = accentMode
        self.hideBalances = hideBalances
        self.defaultChartRange = defaultChartRange
        self.chartStyle = chartStyle
        self.swipeToConfirm = swipeToConfirm
        self.haptics = haptics
    }

    public static let defaults = ThemePreferences()

    // Unknown or missing keys fall back to defaults, so older or newer saved preferences still load.
    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        let d = ThemePreferences.defaults
        appearance = (try? c.decodeIfPresent(AppearancePreference.self, forKey: .appearance)) ?? d.appearance
        accent = (try? c.decodeIfPresent(AccentChoice.self, forKey: .accent)) ?? d.accent
        accentMode = (try? c.decodeIfPresent(AccentMode.self, forKey: .accentMode)) ?? d.accentMode
        hideBalances = (try? c.decodeIfPresent(Bool.self, forKey: .hideBalances)) ?? d.hideBalances
        defaultChartRange = (try? c.decodeIfPresent(ChartRange.self, forKey: .defaultChartRange)) ?? d.defaultChartRange
        chartStyle = (try? c.decodeIfPresent(ChartStyle.self, forKey: .chartStyle)) ?? d.chartStyle
        swipeToConfirm = (try? c.decodeIfPresent(Bool.self, forKey: .swipeToConfirm)) ?? d.swipeToConfirm
        haptics = (try? c.decodeIfPresent(Bool.self, forKey: .haptics)) ?? d.haptics
    }
}

/// Reads and writes `ThemePreferences` in `UserDefaults`.
public struct ThemePreferencesStore: @unchecked Sendable {
    public static let key = "FinanceSandbox.themePreferences.v1"
    private let defaults: UserDefaults

    public init(defaults: UserDefaults = .standard) { self.defaults = defaults }

    public func load() -> ThemePreferences {
        guard let data = defaults.data(forKey: Self.key) else { return .defaults }
        return (try? JSONDecoder().decode(ThemePreferences.self, from: data)) ?? .defaults
    }

    public func save(_ preferences: ThemePreferences) {
        guard let data = try? JSONEncoder().encode(preferences) else { return }
        defaults.set(data, forKey: Self.key)
    }

    public func reset() { defaults.removeObject(forKey: Self.key) }
}

/// Turns preferences, the open profile's theme and the clock into a colour scheme and an accent.
public enum ThemeResolver {
    /// `nil` means "follow the device".
    /// - Parameters:
    ///   - profileTheme: the open profile's System/Light/Dark setting, or nil on the start screen.
    public static func colorScheme(_ preferences: ThemePreferences, profileTheme: AppearancePreference?,
                                   at date: Date, calendar: ExchangeCalendar = .usEquities) -> ColorSchemeValue? {
        if preferences.appearance == .marketAdaptive {
            return calendar.isRegularSessionOpen(at: date) ? .light : .dark
        }
        switch profileTheme ?? preferences.appearance {
        case .light: return .light
        case .dark: return .dark
        case .system, .marketAdaptive: return nil
        }
    }

    /// The accent colour to use, given the day's direction for the performance mode.
    public static func accent(_ preferences: ThemePreferences, scheme: ColorSchemeValue, highContrast: Bool,
                              todaysDirection: PerformanceDirection?) -> ColorValue {
        if preferences.accentMode == .performance, let direction = todaysDirection, direction != .flat {
            let tokens = ThemeTokens.tokens(scheme, highContrast: highContrast)
            return direction == .up ? tokens.positive : tokens.negative
        }
        return preferences.accent.value(for: scheme)
    }
}
