import SwiftUI

/// Spacing on a 4-point grid.
enum Spacing {
    static let xxs: CGFloat = 2
    static let xs: CGFloat = 4
    static let s: CGFloat = 8
    static let m: CGFloat = 12
    static let l: CGFloat = 16
    static let xl: CGFloat = 24
    static let xxl: CGFloat = 32
}

enum Radius {
    static let small: CGFloat = 8
    static let control: CGFloat = 12
    static let card: CGFloat = 18
}

enum Layout {
    /// Content width on iPad and Mac, so lines and charts stay readable.
    static let readableWidth: CGFloat = 760
    /// Apple's minimum touch target.
    static let minTouch: CGFloat = 44
    static let chartHeight: CGFloat = 220
    static let compactChartHeight: CGFloat = 160
    static let screenPadding: CGFloat = 16
}
