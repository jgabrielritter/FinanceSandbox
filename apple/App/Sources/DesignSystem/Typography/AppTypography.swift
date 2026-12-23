import SwiftUI

/// Finance Sandbox's type scale. Every style is a Dynamic Type text style, so text grows with the
/// learner's setting; numbers use tabular figures so columns and changing values don't jitter.
enum AppFont {
    /// The one most important number on a screen (net worth, account value, price).
    static let hero = Font.system(.largeTitle, design: .default, weight: .bold).monospacedDigit()
    /// Screen and card titles.
    static let title = Font.system(.title2, design: .default, weight: .bold)
    static let sectionTitle = Font.system(.title3, design: .default, weight: .semibold)
    static let headline = Font.headline
    static let body = Font.body
    static let callout = Font.callout
    /// Secondary lines under a title.
    static let detail = Font.subheadline
    static let caption = Font.caption
    /// Small labels above figures ("Net worth", "Buying power").
    static let label = Font.system(.subheadline, design: .default, weight: .medium)
    /// Amounts in rows and tiles.
    static let number = Font.system(.body, design: .default, weight: .semibold).monospacedDigit()
    static let smallNumber = Font.system(.subheadline, design: .default, weight: .medium).monospacedDigit()
    static let metric = Font.system(.title3, design: .default, weight: .semibold).monospacedDigit()
}
