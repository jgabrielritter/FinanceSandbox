import Foundation

/// Light or dark, as the presentation layer resolves it.
public enum ColorSchemeValue: String, Sendable, Hashable, Codable {
    case light, dark
}

/// Every colour role in Finance Sandbox Design System, for one appearance.
///
/// Light: a near-white page with white cards. Dark: a black page with charcoal cards. The page and
/// card colours match iOS grouped lists, so card screens and native lists sit together.
///
/// Performance colours are text-safe in every appearance: the default palette (#00C805 gains,
/// #FF5000 losses) is used as-is on dark backgrounds, and on light backgrounds the same hues are
/// darkened just enough to reach 4.5:1, because #00C805 on white is only 2.3:1.
public struct ThemeTokens: Hashable, Sendable {
    public var background: ColorValue
    public var surface: ColorValue
    public var surfaceElevated: ColorValue
    public var separator: ColorValue
    public var textPrimary: ColorValue
    public var textSecondary: ColorValue
    public var positive: ColorValue
    public var negative: ColorValue
    public var neutral: ColorValue
    public var warning: ColorValue
    /// The "Simulated" stamp.
    public var stamp: ColorValue
    /// Categorical chart colours, in a fixed order (never used for gain or loss).
    public var series: [ColorValue]

    public static let light = ThemeTokens(
        background: ColorValue(hex: "#F2F3F5"),
        surface: ColorValue(hex: "#FFFFFF"),
        surfaceElevated: ColorValue(hex: "#FFFFFF"),
        separator: ColorValue(hex: "#E3E5E8"),
        textPrimary: ColorValue(hex: "#0B0D0F"),
        textSecondary: ColorValue(hex: "#5F6670"),
        positive: ColorValue(hex: "#007E05"),
        negative: ColorValue(hex: "#C23700"),
        neutral: ColorValue(hex: "#5F6670"),
        warning: ColorValue(hex: "#A15C00"),
        stamp: ColorValue(hex: "#6B4FBB"),
        series: ["#0066D6", "#C2410C", "#7B2FD0", "#047857", "#B4235A", "#4B5563"].map(ColorValue.init(hex:))
    )

    public static let dark = ThemeTokens(
        background: ColorValue(hex: "#000000"),
        surface: ColorValue(hex: "#16181A"),
        surfaceElevated: ColorValue(hex: "#1F2226"),
        separator: ColorValue(hex: "#2A2D31"),
        textPrimary: ColorValue(hex: "#FFFFFF"),
        textSecondary: ColorValue(hex: "#A1A7AE"),
        positive: ColorValue(hex: "#00C805"),
        negative: ColorValue(hex: "#FF5000"),
        neutral: ColorValue(hex: "#A1A7AE"),
        warning: ColorValue(hex: "#FFB020"),
        stamp: ColorValue(hex: "#B9A6F2"),
        series: ["#3D9BFF", "#FF8A4C", "#B266FF", "#34D399", "#FF6B8E", "#A1A7AE"].map(ColorValue.init(hex:))
    )

    /// Increase Contrast, light: stronger text and separators, AAA performance colours.
    public static let lightHighContrast = ThemeTokens(
        background: ColorValue(hex: "#E9EBEE"),
        surface: ColorValue(hex: "#FFFFFF"),
        surfaceElevated: ColorValue(hex: "#FFFFFF"),
        separator: ColorValue(hex: "#9AA1A9"),
        textPrimary: ColorValue(hex: "#000000"),
        textSecondary: ColorValue(hex: "#3A4048"),
        positive: ColorValue(hex: "#005C03"),
        negative: ColorValue(hex: "#9E2C00"),
        neutral: ColorValue(hex: "#3A4048"),
        warning: ColorValue(hex: "#7A4500"),
        stamp: ColorValue(hex: "#4A3394"),
        series: ["#004FA8", "#9A3412", "#5B21B6", "#065F46", "#8F1D46", "#374151"].map(ColorValue.init(hex:))
    )

    /// Increase Contrast, dark.
    public static let darkHighContrast = ThemeTokens(
        background: ColorValue(hex: "#000000"),
        surface: ColorValue(hex: "#121416"),
        surfaceElevated: ColorValue(hex: "#1A1D20"),
        separator: ColorValue(hex: "#6B7178"),
        textPrimary: ColorValue(hex: "#FFFFFF"),
        textSecondary: ColorValue(hex: "#D0D4D9"),
        positive: ColorValue(hex: "#3DFF4A"),
        negative: ColorValue(hex: "#FF8048"),
        neutral: ColorValue(hex: "#D0D4D9"),
        warning: ColorValue(hex: "#FFC95C"),
        stamp: ColorValue(hex: "#D3C6FA"),
        series: ["#7CBCFF", "#FFAB80", "#CC99FF", "#6EE7B7", "#FF9CB4", "#D0D4D9"].map(ColorValue.init(hex:))
    )

    public static func tokens(_ scheme: ColorSchemeValue, highContrast: Bool) -> ThemeTokens {
        switch (scheme, highContrast) {
        case (.light, false): return .light
        case (.dark, false): return .dark
        case (.light, true): return .lightHighContrast
        case (.dark, true): return .darkHighContrast
        }
    }
}
