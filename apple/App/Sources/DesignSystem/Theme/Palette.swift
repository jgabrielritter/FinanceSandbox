import SwiftUI
import FinancePresentation

/// The colours every screen uses. The names are the ones the app has always used, so existing
/// screens pick up the design tokens without change; the values now come from `ThemeTokens` and
/// the user's accent.
enum Palette {
    /// The interactive accent: navigation, buttons, highlights. Follows the user's choice.
    static var primary: Color { ThemeManager.shared.accentColor }
    static var accent: Color { ThemeManager.shared.accentColor }
    /// Text and icons on a filled accent.
    static var onAccent: Color { ThemeManager.shared.onAccentColor }

    /// Gains. Never the only cue: always with a sign, an arrow or words.
    static let positive = Color.token(.positive)
    /// Losses.
    static let negative = Color.token(.negative)
    /// No meaningful movement.
    static let neutral = Color.token(.neutral)
    static let warning = Color.token(.warning)
    /// The "Simulated" stamp.
    static let stamp = Color.token(.stamp)

    static let info = Color.token(.info)

    /// The page: pure black in dark.
    static let background = Color.token(.background)
    static let backgroundSecondary = Color.token(.backgroundSecondary)
    /// Cards and list rows: charcoal #111111 in dark.
    static let surface = Color.token(.surface)
    /// Wells inside a card (tiles, inputs, inactive chips): #181818 in dark.
    static let surfaceSecondary = Color.token(.surfaceSecondary)
    /// Sheets, menus and popovers: #202020 in dark.
    static let surfaceElevated = Color.token(.surfaceElevated)
    static let separator = Color.token(.separator)
    /// A card's outline: invisible in light, a fine #292929 line in dark.
    static let border = Color.token(.border)
    static let textPrimary = Color.token(.textPrimary)
    static let textSecondary = Color.token(.textSecondary)
    static let textMuted = Color.token(.textMuted)

    /// Categorical chart colours, in fixed order. Not for gains and losses.
    static let series: [Color] = (0..<6).map { Color.token(.series($0)) }

    static func performance(_ direction: PerformanceDirection) -> Color {
        switch direction {
        case .up: return positive
        case .down: return negative
        case .flat: return neutral
        }
    }
}
