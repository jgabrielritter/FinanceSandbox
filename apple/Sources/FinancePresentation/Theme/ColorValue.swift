import Foundation

/// An sRGB colour as 8-bit channels, with the WCAG 2.x maths used to check the design tokens.
/// Kept free of SwiftUI so the tokens and their contrast can be tested on Linux.
public struct ColorValue: Hashable, Sendable, CustomStringConvertible {
    public let red: UInt8
    public let green: UInt8
    public let blue: UInt8

    public init(red: UInt8, green: UInt8, blue: UInt8) {
        self.red = red
        self.green = green
        self.blue = blue
    }

    /// `#RRGGBB` or `RRGGBB`. Anything else is a programming error in a token table.
    public init(hex: String) {
        let digits = hex.hasPrefix("#") ? String(hex.dropFirst()) : hex
        precondition(digits.count == 6, "Colour tokens are written as #RRGGBB")
        let value = UInt32(digits, radix: 16) ?? 0
        self.init(red: UInt8((value >> 16) & 0xFF), green: UInt8((value >> 8) & 0xFF), blue: UInt8(value & 0xFF))
    }

    public var hex: String { String(format: "#%02X%02X%02X", red, green, blue) }
    public var description: String { hex }

    /// Channels from 0 to 1, for the UI layer.
    public var components: (red: Double, green: Double, blue: Double) {
        (Double(red) / 255, Double(green) / 255, Double(blue) / 255)
    }

    /// WCAG relative luminance.
    public var luminance: Double {
        func linear(_ channel: UInt8) -> Double {
            let c = Double(channel) / 255
            return c <= 0.04045 ? c / 12.92 : pow((c + 0.055) / 1.055, 2.4)
        }
        return 0.2126 * linear(red) + 0.7152 * linear(green) + 0.0722 * linear(blue)
    }

    /// WCAG contrast ratio, from 1 to 21.
    public func contrast(with other: ColorValue) -> Double {
        let a = luminance, b = other.luminance
        return (max(a, b) + 0.05) / (min(a, b) + 0.05)
    }

    public static let white = ColorValue(hex: "#FFFFFF")
    public static let black = ColorValue(hex: "#000000")

    /// Black or white, whichever reads better on this colour (text on a filled button).
    public var readableForeground: ColorValue {
        contrast(with: .white) >= contrast(with: .black) ? .white : .black
    }
}

/// WCAG thresholds the tokens are tested against.
public enum ContrastRequirement {
    /// Body text.
    public static let text = 4.5
    /// Large text, icons, chart lines and the edges of controls.
    public static let graphics = 3.0
    /// Body text when Increase Contrast is on (WCAG AAA).
    public static let enhancedText = 7.0
}
