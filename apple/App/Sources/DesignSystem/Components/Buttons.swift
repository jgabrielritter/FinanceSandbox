import SwiftUI

/// The main action on a screen: a filled accent capsule.
struct PrimaryButtonStyle: ButtonStyle {
    var fullWidth = true
    @Environment(\.isEnabled) private var isEnabled
    @Environment(\.reducedMotion) private var reducedMotion

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(AppFont.headline)
            .padding(.horizontal, Spacing.xl)
            .frame(maxWidth: fullWidth ? .infinity : nil, minHeight: 50)
            .foregroundStyle(Palette.onAccent)
            .background(Palette.accent.opacity(isEnabled ? 1 : 0.4), in: Capsule())
            .scaleEffect(configuration.isPressed && !reducedMotion ? 0.97 : 1)
            .animation(reducedMotion ? nil : Motion.quick, value: configuration.isPressed)
            .contentShape(Capsule())
    }
}

/// A secondary action: accent text on a tinted capsule.
struct SecondaryButtonStyle: ButtonStyle {
    var fullWidth = true
    @Environment(\.isEnabled) private var isEnabled
    @Environment(\.reducedMotion) private var reducedMotion

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(AppFont.headline)
            .padding(.horizontal, Spacing.xl)
            .frame(maxWidth: fullWidth ? .infinity : nil, minHeight: 50)
            .foregroundStyle(Palette.accent.opacity(isEnabled ? 1 : 0.4))
            .background(Palette.accent.opacity(0.12), in: Capsule())
            .scaleEffect(configuration.isPressed && !reducedMotion ? 0.97 : 1)
            .animation(reducedMotion ? nil : Motion.quick, value: configuration.isPressed)
            .contentShape(Capsule())
    }
}

/// A round shortcut with a caption (Home quick actions).
struct QuickActionButton: View {
    let title: String
    let symbol: String
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            VStack(spacing: Spacing.xs) {
                Image(systemName: symbol)
                    .font(.system(.title3, weight: .semibold))
                    .frame(width: 52, height: 52)
                    .foregroundStyle(Palette.accent)
                    .background(Palette.accent.opacity(0.12), in: Circle())
                Text(title)
                    .font(AppFont.caption.weight(.medium))
                    .foregroundStyle(Palette.textPrimary)
                    .lineLimit(2)
                    .multilineTextAlignment(.center)
                    .fixedSize(horizontal: false, vertical: true)
            }
            .frame(minWidth: 64)
            .contentShape(Rectangle())
        }
        .buttonStyle(PressableButtonStyle())
        .accessibilityLabel(title)
    }
}

/// Small text chips (timeframes, filters). Selected is filled with the accent.
struct ChipButtonStyle: ButtonStyle {
    var selected: Bool

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(AppFont.label)
            .padding(.horizontal, Spacing.m)
            .frame(minHeight: 32)
            .foregroundStyle(selected ? Palette.onAccent : Palette.textPrimary)
            .background(selected ? Palette.accent : Palette.surface, in: Capsule())
            .overlay(Capsule().strokeBorder(selected ? Color.clear : Palette.separator, lineWidth: 1))
            .opacity(configuration.isPressed ? 0.8 : 1)
            .contentShape(Capsule())
    }
}
