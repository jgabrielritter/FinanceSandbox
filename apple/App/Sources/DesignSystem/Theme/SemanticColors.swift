import SwiftUI
import FinancePresentation
#if canImport(UIKit)
import UIKit
#elseif canImport(AppKit)
import AppKit
#endif

/// A colour role in Finance Sandbox Design System. Each role resolves to a token for light, dark,
/// and the two Increase Contrast variants (`ThemeTokens`), so the same view is right in every
/// appearance without checking the colour scheme itself.
enum ColorRole: Sendable, Hashable {
    case background, backgroundSecondary, surface, surfaceSecondary, surfaceElevated, separator, border
    case textPrimary, textSecondary, textMuted
    case positive, negative, neutral, warning, info, stamp
    case series(Int)

    func value(in tokens: ThemeTokens) -> ColorValue {
        switch self {
        case .background: return tokens.background
        case .backgroundSecondary: return tokens.backgroundSecondary
        case .surface: return tokens.surface
        case .surfaceSecondary: return tokens.surfaceSecondary
        case .border: return tokens.border
        case .textMuted: return tokens.textMuted
        case .info: return tokens.info
        case .surfaceElevated: return tokens.surfaceElevated
        case .separator: return tokens.separator
        case .textPrimary: return tokens.textPrimary
        case .textSecondary: return tokens.textSecondary
        case .positive: return tokens.positive
        case .negative: return tokens.negative
        case .neutral: return tokens.neutral
        case .warning: return tokens.warning
        case .stamp: return tokens.stamp
        case .series(let i): return tokens.series[((i % tokens.series.count) + tokens.series.count) % tokens.series.count]
        }
    }
}

extension Color {
    /// A colour that follows light/dark and Increase Contrast at draw time.
    static func token(_ role: ColorRole) -> Color {
        dynamic(light: role.value(in: .light), dark: role.value(in: .dark),
                lightHighContrast: role.value(in: .lightHighContrast), darkHighContrast: role.value(in: .darkHighContrast))
    }

    static func dynamic(light: ColorValue, dark: ColorValue, lightHighContrast: ColorValue? = nil, darkHighContrast: ColorValue? = nil) -> Color {
        let lightHC = lightHighContrast ?? light
        let darkHC = darkHighContrast ?? dark
        #if canImport(UIKit)
        return Color(uiColor: UIColor { traits in
            let isDark = traits.userInterfaceStyle == .dark
            let isHigh = traits.accessibilityContrast == .high
            return UIColor(isDark ? (isHigh ? darkHC : dark) : (isHigh ? lightHC : light))
        })
        #elseif canImport(AppKit)
        return Color(nsColor: NSColor(name: nil) { appearance in
            let match = appearance.bestMatch(from: [.aqua, .darkAqua, .accessibilityHighContrastAqua, .accessibilityHighContrastDarkAqua])
            switch match {
            case .darkAqua?: return NSColor(dark)
            case .accessibilityHighContrastDarkAqua?: return NSColor(darkHC)
            case .accessibilityHighContrastAqua?: return NSColor(lightHC)
            default: return NSColor(light)
            }
        })
        #else
        return Color(light)
        #endif
    }

    init(_ value: ColorValue) {
        let c = value.components
        self.init(.sRGB, red: c.red, green: c.green, blue: c.blue, opacity: 1)
    }
}

#if canImport(UIKit)
extension UIColor {
    convenience init(_ value: ColorValue) {
        let c = value.components
        self.init(red: c.red, green: c.green, blue: c.blue, alpha: 1)
    }
}
#elseif canImport(AppKit)
extension NSColor {
    convenience init(_ value: ColorValue) {
        let c = value.components
        self.init(srgbRed: c.red, green: c.green, blue: c.blue, alpha: 1)
    }
}
#endif
