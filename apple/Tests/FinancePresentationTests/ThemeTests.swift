import Foundation
import Testing
@testable import FinancePresentation

@Suite("Theme tokens and accents")
struct ThemeTests {
    static let schemes: [(String, ThemeTokens, Double)] = [
        ("light", .light, ContrastRequirement.text),
        ("dark", .dark, ContrastRequirement.text),
        ("light, increased contrast", .lightHighContrast, ContrastRequirement.enhancedText),
        ("dark, increased contrast", .darkHighContrast, ContrastRequirement.enhancedText),
    ]

    @Test func defaultPerformanceColoursAreThePaletteOnDark() {
        #expect(ThemeTokens.dark.positive.hex == "#00C805")
        #expect(ThemeTokens.dark.negative.hex == "#FF5000")
        #expect(AccentChoice.green.dark.hex == "#00C805")
        #expect(ThemePreferences.defaults.accent == .green)
    }

    @Test func textRolesMeetContrastOnBackgroundsAndSurfaces() {
        for (name, t, required) in Self.schemes {
            for surface in [t.background, t.surface, t.surfaceElevated] {
                for (role, color) in [("text", t.textPrimary), ("secondary", t.textSecondary), ("positive", t.positive), ("negative", t.negative), ("warning", t.warning), ("stamp", t.stamp)] {
                    // Increased contrast asks AAA of primary and secondary text; the colour roles keep at least AA.
                    let need = (role == "text" || role == "secondary") ? required : ContrastRequirement.text
                    #expect(color.contrast(with: surface) >= need, "\(name) \(role) \(color) on \(surface): \(color.contrast(with: surface))")
                }
            }
        }
    }

    @Test func chartSeriesAreVisibleOnSurfaces() {
        for (name, t, _) in Self.schemes {
            for color in t.series {
                #expect(color.contrast(with: t.surface) >= ContrastRequirement.graphics, "\(name) series \(color)")
            }
        }
    }

    @Test func everyAccentIsReadableInBothAppearances() {
        for accent in AccentChoice.allCases {
            for (scheme, tokens) in [(ColorSchemeValue.light, ThemeTokens.light), (.dark, ThemeTokens.dark)] {
                let value = accent.value(for: scheme)
                // Accent text and control edges on every surface.
                for surface in [tokens.background, tokens.surface] {
                    #expect(value.contrast(with: surface) >= ContrastRequirement.text, "\(accent) \(scheme) on \(surface): \(value.contrast(with: surface))")
                }
                #expect(value.contrast(with: tokens.surfaceElevated) >= ContrastRequirement.graphics)
                // Labels on a filled button.
                #expect(accent.foreground(for: scheme).contrast(with: value) >= ContrastRequirement.text, "\(accent) \(scheme) button label")
            }
        }
    }

    @Test func gainsAndLossesAreDistinctFromEachOther() {
        for (_, t, _) in Self.schemes {
            #expect(t.positive != t.negative)
            #expect(t.positive != t.neutral && t.negative != t.neutral)
        }
    }

    @Test func hexRoundTripsAndContrastIsSymmetric() {
        let c = ColorValue(hex: "#0a84ff")
        #expect(c.hex == "#0A84FF")
        #expect(abs(ColorValue.white.contrast(with: .black) - 21) < 0.01)
        #expect(c.contrast(with: .white) == ColorValue.white.contrast(with: c))
    }

    @Test func performanceAccentFollowsTheDayOnlyWhenChosen() {
        var prefs = ThemePreferences.defaults
        prefs.accent = .oceanBlue
        #expect(ThemeResolver.accent(prefs, scheme: .dark, highContrast: false, todaysDirection: .down) == AccentChoice.oceanBlue.dark)
        prefs.accentMode = .performance
        #expect(ThemeResolver.accent(prefs, scheme: .dark, highContrast: false, todaysDirection: .down) == ThemeTokens.dark.negative)
        #expect(ThemeResolver.accent(prefs, scheme: .light, highContrast: false, todaysDirection: .up) == ThemeTokens.light.positive)
        #expect(ThemeResolver.accent(prefs, scheme: .light, highContrast: false, todaysDirection: .flat) == AccentChoice.oceanBlue.light)
        #expect(ThemeResolver.accent(prefs, scheme: .light, highContrast: false, todaysDirection: nil) == AccentChoice.oceanBlue.light)
    }
}

@Suite("Theme preferences")
struct ThemePreferencesTests {
    func scratchDefaults() -> UserDefaults {
        let name = "FinancePresentationTests.\(UUID().uuidString)"
        return UserDefaults(suiteName: name)!
    }

    @Test func preferencesPersistAndReload() {
        let defaults = scratchDefaults()
        let store = ThemePreferencesStore(defaults: defaults)
        #expect(store.load() == .defaults)
        var prefs = ThemePreferences.defaults
        prefs.appearance = .marketAdaptive
        prefs.accent = .rose
        prefs.accentMode = .performance
        prefs.hideBalances = true
        prefs.defaultChartRange = .oneYear
        prefs.chartStyle = .advanced
        prefs.swipeToConfirm = false
        prefs.haptics = false
        store.save(prefs)
        // A new store on the same defaults is what the app sees after a restart.
        #expect(ThemePreferencesStore(defaults: defaults).load() == prefs)
        store.reset()
        #expect(store.load() == .defaults)
    }

    @Test func unknownOrMissingValuesFallBackToDefaults() throws {
        let json = #"{"accent":"ultraviolet","hideBalances":true,"futureSetting":42}"#
        let prefs = try JSONDecoder().decode(ThemePreferences.self, from: Data(json.utf8))
        #expect(prefs.accent == .green)
        #expect(prefs.hideBalances == true)
        #expect(prefs.appearance == .system)
    }

    @Test func profileThemeDecidesUnlessMarketAdaptive() {
        let tuesdayNoonNY = date("2026-12-22T17:00:00Z")
        let tuesdayNightNY = date("2026-12-23T02:00:00Z")
        var prefs = ThemePreferences.defaults
        #expect(ThemeResolver.colorScheme(prefs, profileTheme: .dark, at: tuesdayNoonNY) == .dark)
        #expect(ThemeResolver.colorScheme(prefs, profileTheme: .system, at: tuesdayNoonNY) == nil)
        // On the start screen (no profile) the device preference applies.
        prefs.appearance = .light
        #expect(ThemeResolver.colorScheme(prefs, profileTheme: nil, at: tuesdayNoonNY) == .light)
        prefs.appearance = .marketAdaptive
        #expect(ThemeResolver.colorScheme(prefs, profileTheme: .dark, at: tuesdayNoonNY) == .light)
        #expect(ThemeResolver.colorScheme(prefs, profileTheme: .light, at: tuesdayNightNY) == .dark)
    }
}

func date(_ iso: String) -> Date {
    let f = ISO8601DateFormatter()
    return f.date(from: iso)!
}
