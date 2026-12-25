import Foundation

/// Light or dark, as the presentation layer resolves it.
public enum ColorSchemeValue: String, Sendable, Hashable, Codable {
    case light, dark
}

/// Every colour role in Finance Sandbox Design System, for one appearance.
///
/// Light: a near-white page with white cards. Dark: a pure black canvas (#000000, true black on OLED
/// iPhones) with charcoal layers reserved for raised elements: cards #111111, inset rows #181818,
/// sheets and menus #202020. Dark cards also carry a fine #292929 border, because black-on-charcoal
/// alone is too faint to separate cards.
///
/// Performance colours are text-safe in every appearance: the default palette (#00C805 gains,
/// #FF5000 losses) is used as-is on dark backgrounds, and on light backgrounds the same hues are
/// darkened just enough to reach 4.5:1, because #00C805 on white is only 2.3:1.
public struct ThemeTokens: Hashable, Sendable {
    /// The page.
    public var background: ColorValue
    /// Behind grouped content and the tab bar's material in dark; equal to `background` in light.
    public var backgroundSecondary: ColorValue
    /// Cards.
    public var surface: ColorValue
    /// Inset areas inside a card: input wells, segmented controls, tiles.
    public var surfaceSecondary: ColorValue
    /// Sheets, menus and popovers.
    public var surfaceElevated: ColorValue
    /// Hairlines between rows.
    public var separator: ColorValue
    /// The outline of a card. Invisible in light (the card colour), a fine charcoal line in dark.
    public var border: ColorValue
    public var textPrimary: ColorValue
    public var textSecondary: ColorValue
    /// Tertiary text: timestamps and footnotes. Still at least 4.5:1 on every surface.
    public var textMuted: ColorValue
    public var positive: ColorValue
    public var negative: ColorValue
    public var neutral: ColorValue
    public var warning: ColorValue
    /// Informational notes.
    public var info: ColorValue
    /// The "Simulated" stamp.
    public var stamp: ColorValue
    /// Categorical chart colours, in a fixed order (never used for gain or loss).
    public var series: [ColorValue]

    public static let light = ThemeTokens(
        background: ColorValue(hex: "#F2F3F5"),
        backgroundSecondary: ColorValue(hex: "#F2F3F5"),
        surface: ColorValue(hex: "#FFFFFF"),
        surfaceSecondary: ColorValue(hex: "#F2F3F5"),
        surfaceElevated: ColorValue(hex: "#FFFFFF"),
        separator: ColorValue(hex: "#E3E5E8"),
        border: ColorValue(hex: "#FFFFFF"),
        textPrimary: ColorValue(hex: "#0B0D0F"),
        textSecondary: ColorValue(hex: "#5F6670"),
        textMuted: ColorValue(hex: "#5F6670"),
        positive: ColorValue(hex: "#007E05"),
        negative: ColorValue(hex: "#C23700"),
        neutral: ColorValue(hex: "#5F6670"),
        warning: ColorValue(hex: "#A15C00"),
        info: ColorValue(hex: "#0066D6"),
        stamp: ColorValue(hex: "#6B4FBB"),
        series: ["#0066D6", "#C2410C", "#7B2FD0", "#047857", "#B4235A", "#4B5563"].map(ColorValue.init(hex:))
    )

    /// Premium dark: black canvas, charcoal layers, white figures, vivid performance colours.
    public static let dark = ThemeTokens(
        background: ColorValue(hex: "#000000"),
        backgroundSecondary: ColorValue(hex: "#080808"),
        surface: ColorValue(hex: "#111111"),
        surfaceSecondary: ColorValue(hex: "#181818"),
        surfaceElevated: ColorValue(hex: "#202020"),
        separator: ColorValue(hex: "#222222"),
        border: ColorValue(hex: "#292929"),
        textPrimary: ColorValue(hex: "#FFFFFF"),
        textSecondary: ColorValue(hex: "#A1A1AA"),
        // The brief suggests #71717A; it is 3.4:1 on #202020, so muted text is lifted to stay readable.
        textMuted: ColorValue(hex: "#8A8A93"),
        positive: ColorValue(hex: "#00C805"),
        negative: ColorValue(hex: "#FF5000"),
        neutral: ColorValue(hex: "#A1A1AA"),
        warning: ColorValue(hex: "#FFB020"),
        info: ColorValue(hex: "#60A5FA"),
        stamp: ColorValue(hex: "#B9A6F2"),
        series: ["#60A5FA", "#FF8A4C", "#B266FF", "#34D399", "#FF6B8E", "#A1A1AA"].map(ColorValue.init(hex:))
    )

    /// Increase Contrast, light: stronger text and separators, AAA performance colours.
    public static let lightHighContrast = ThemeTokens(
        background: ColorValue(hex: "#E9EBEE"),
        backgroundSecondary: ColorValue(hex: "#E9EBEE"),
        surface: ColorValue(hex: "#FFFFFF"),
        surfaceSecondary: ColorValue(hex: "#E9EBEE"),
        surfaceElevated: ColorValue(hex: "#FFFFFF"),
        separator: ColorValue(hex: "#9AA1A9"),
        border: ColorValue(hex: "#9AA1A9"),
        textPrimary: ColorValue(hex: "#000000"),
        textSecondary: ColorValue(hex: "#3A4048"),
        textMuted: ColorValue(hex: "#3A4048"),
        positive: ColorValue(hex: "#005C03"),
        negative: ColorValue(hex: "#9E2C00"),
        neutral: ColorValue(hex: "#3A4048"),
        warning: ColorValue(hex: "#7A4500"),
        info: ColorValue(hex: "#004FA8"),
        stamp: ColorValue(hex: "#4A3394"),
        series: ["#004FA8", "#9A3412", "#5B21B6", "#065F46", "#8F1D46", "#374151"].map(ColorValue.init(hex:))
    )

    /// Increase Contrast, dark: the same black canvas, brighter text and clearly visible borders.
    public static let darkHighContrast = ThemeTokens(
        background: ColorValue(hex: "#000000"),
        backgroundSecondary: ColorValue(hex: "#000000"),
        surface: ColorValue(hex: "#111111"),
        surfaceSecondary: ColorValue(hex: "#1A1A1A"),
        surfaceElevated: ColorValue(hex: "#222222"),
        separator: ColorValue(hex: "#5A5A5A"),
        border: ColorValue(hex: "#6B6B6B"),
        textPrimary: ColorValue(hex: "#FFFFFF"),
        textSecondary: ColorValue(hex: "#D4D4D8"),
        textMuted: ColorValue(hex: "#B4B4BC"),
        positive: ColorValue(hex: "#3DFF4A"),
        negative: ColorValue(hex: "#FF8048"),
        neutral: ColorValue(hex: "#D4D4D8"),
        warning: ColorValue(hex: "#FFC95C"),
        info: ColorValue(hex: "#93C5FD"),
        stamp: ColorValue(hex: "#D3C6FA"),
        series: ["#93C5FD", "#FFAB80", "#CC99FF", "#6EE7B7", "#FF9CB4", "#D4D4D8"].map(ColorValue.init(hex:))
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
