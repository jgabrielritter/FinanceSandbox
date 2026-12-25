import SwiftUI

/// A symbol in a tinted circle, used for quick actions, account rows and activity rows.
///
/// The circle grows with Dynamic Type so the symbol never crowds its edge at large text sizes.
struct IconBadge: View {
    enum Size { case small, large }

    let symbol: String
    var size: Size = .small
    var tint: Color = Palette.accent
    /// Neutral badges (activity rows) use the page background instead of a tint wash.
    var neutral = false

    @ScaledMetric(relativeTo: .body) private var small: CGFloat = 34
    @ScaledMetric(relativeTo: .title3) private var large: CGFloat = 52

    var body: some View {
        let diameter = size == .small ? small : large
        Image(systemName: symbol)
            .font(size == .small ? .system(.subheadline, weight: .semibold) : .system(.title3, weight: .semibold))
            .frame(width: diameter, height: diameter)
            .foregroundStyle(neutral ? Palette.textSecondary : tint)
            .background(neutral ? Palette.surfaceSecondary : tint.opacity(0.12), in: Circle())
            .accessibilityHidden(true)
    }
}
