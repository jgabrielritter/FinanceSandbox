import Foundation

/// The user-selectable accent colour. It tints navigation, buttons and highlights only;
/// gains and losses keep their own performance colours whatever the accent is.
public enum AccentChoice: String, CaseIterable, Identifiable, Codable, Sendable {
    case green, oceanBlue, electricPurple, emerald, amber, rose, monochrome

    public var id: String { rawValue }

    public var title: String {
        switch self {
        case .green: return "Sandbox Green"
        case .oceanBlue: return "Ocean Blue"
        case .electricPurple: return "Electric Purple"
        case .emerald: return "Emerald"
        case .amber: return "Amber"
        case .rose: return "Rose"
        case .monochrome: return "Monochrome"
        }
    }

    /// The accent on dark backgrounds. Green is the default #00C805.
    public var dark: ColorValue {
        switch self {
        case .green: return ColorValue(hex: "#00C805")
        case .oceanBlue: return ColorValue(hex: "#409CFF")
        case .electricPurple: return ColorValue(hex: "#BF5AF2")
        case .emerald: return ColorValue(hex: "#10B981")
        case .amber: return ColorValue(hex: "#FFB020")
        case .rose: return ColorValue(hex: "#FF4D7A")
        case .monochrome: return ColorValue(hex: "#FFFFFF")
        }
    }

    /// The accent on light backgrounds: the same hue, dark enough for 4.5:1 on white.
    public var light: ColorValue {
        switch self {
        case .green: return ColorValue(hex: "#007E05")
        case .oceanBlue: return ColorValue(hex: "#0066D6")
        case .electricPurple: return ColorValue(hex: "#7B2FD0")
        case .emerald: return ColorValue(hex: "#047857")
        case .amber: return ColorValue(hex: "#A15C00")
        case .rose: return ColorValue(hex: "#C81E50")
        case .monochrome: return ColorValue(hex: "#0B0D0F")
        }
    }

    public func value(for scheme: ColorSchemeValue) -> ColorValue { scheme == .dark ? dark : light }

    /// Text and icons placed on a filled accent (primary buttons).
    public func foreground(for scheme: ColorSchemeValue) -> ColorValue { value(for: scheme).readableForeground }
}

/// Whether the accent stays fixed or follows the day's portfolio performance.
public enum AccentMode: String, CaseIterable, Identifiable, Codable, Sendable {
    /// The chosen accent everywhere.
    case standard
    /// Gain colour on an up day, loss colour on a down day, the chosen accent otherwise.
    case performance

    public var id: String { rawValue }

    public var title: String {
        switch self {
        case .standard: return "Standard accent"
        case .performance: return "Follow today's performance"
        }
    }
}
