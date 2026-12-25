import SwiftUI
import FinanceDomain
import FinancePresentation

/// The "Simulated" mark on balances.
struct SimulatedTag: View {
    var body: some View {
        Text(ContentStandards.Simulation.badge)
            .font(.caption2.weight(.semibold))
            .padding(.horizontal, 6)
            .padding(.vertical, 2)
            .foregroundStyle(Palette.stamp)
            .overlay(Capsule().strokeBorder(Palette.stamp, lineWidth: 1))
            .accessibilityLabel("Simulated money")
    }
}

/// A small coloured capsule with an icon and a word: status, tone and meaning in one.
struct StatusPill: View {
    enum Tone { case neutral, accent, positive, negative, warning }
    let text: String
    var symbol: String?
    var tone: Tone = .neutral

    var body: some View {
        Label {
            Text(text)
        } icon: {
            if let symbol { Image(systemName: symbol) }
        }
        .labelStyle(.titleAndIcon)
        .font(.caption.weight(.semibold))
        .padding(.horizontal, Spacing.s)
        .padding(.vertical, Spacing.xs)
        .foregroundStyle(color)
        .background(color.opacity(0.12), in: Capsule())
    }

    private var color: Color {
        switch tone {
        case .neutral: return Palette.textSecondary
        case .accent: return Palette.accent
        case .positive: return Palette.positive
        case .negative: return Palette.negative
        case .warning: return Palette.warning
        }
    }
}

/// A form error that is announced and tied to its field.
struct FieldError: View {
    let error: DomainError?
    let field: String

    var body: some View {
        if let error, error.field == nil || error.field == field {
            Label(error.message, systemImage: "exclamationmark.circle")
                .font(.footnote)
                .foregroundStyle(Palette.negative)
                .accessibilityAddTraits(.isStaticText)
                .motionTransition(.feedback)
        }
    }
}

/// An inline message banner: information, success, warning or error.
struct Banner: View {
    enum Kind { case info, success, warning, error }
    let kind: Kind
    let message: String
    var dismiss: (() -> Void)?

    var body: some View {
        HStack(alignment: .top, spacing: Spacing.m) {
            Image(systemName: symbol).foregroundStyle(color).accessibilityHidden(true)
            Text(message).font(AppFont.callout).frame(maxWidth: .infinity, alignment: .leading)
            if let dismiss {
                Button(action: dismiss) { Image(systemName: "xmark").font(.caption.weight(.bold)) }
                    .buttonStyle(.plain)
                    .foregroundStyle(Palette.textSecondary)
                    .frame(minWidth: Layout.minTouch, minHeight: Layout.minTouch / 2)
                    .accessibilityLabel("Dismiss")
            }
        }
        .padding(Spacing.m)
        .background(color.opacity(0.1), in: RoundedRectangle(cornerRadius: Radius.control, style: .continuous))
        .accessibilityElement(children: .combine)
        // Slides down a few points as it appears, when the page animates the change (`.motion`).
        .motionTransition(.banner)
    }

    private var symbol: String {
        switch kind {
        case .info: return "info.circle.fill"
        case .success: return "checkmark.circle.fill"
        case .warning: return "exclamationmark.triangle.fill"
        case .error: return "xmark.octagon.fill"
        }
    }

    private var color: Color {
        switch kind {
        case .info: return Palette.accent
        case .success: return Palette.positive
        case .warning: return Palette.warning
        case .error: return Palette.negative
        }
    }
}

/// An empty state that says what is missing and what to do next.
struct EmptyStateView: View {
    let symbol: String
    let title: String
    let message: String
    var actionTitle: String?
    var action: (() -> Void)?

    var body: some View {
        VStack(spacing: Spacing.m) {
            Image(systemName: symbol)
                .font(.system(.largeTitle))
                .foregroundStyle(Palette.accent)
                .accessibilityHidden(true)
            Text(title).font(AppFont.headline).multilineTextAlignment(.center)
            Text(message).font(AppFont.detail).foregroundStyle(Palette.textSecondary).multilineTextAlignment(.center)
            if let actionTitle, let action {
                Button(actionTitle, action: action).buttonStyle(PrimaryButtonStyle(fullWidth: false))
            }
        }
        .frame(maxWidth: .infinity)
        .padding(.vertical, Spacing.xl)
        .padding(.horizontal, Spacing.l)
        .motionTransition(.card)
    }
}

/// Shown wherever prices appear: the data is synthetic and the instruments are fictional.
struct DataNotice: View {
    var compact = false

    var body: some View {
        Label {
            VStack(alignment: .leading, spacing: 2) {
                Text("Synthetic market data").font(compact ? AppFont.label : AppFont.headline)
                Text(ContentStandards.Simulation.syntheticPrices).font(compact ? AppFont.caption : AppFont.detail).foregroundStyle(Palette.textSecondary)
            }
        } icon: {
            Image(systemName: "info.circle").foregroundStyle(Palette.accent)
        }
    }
}

extension View {
    /// Announces a message to VoiceOver (after an action completes).
    func announce(_ message: String?) -> some View {
        onChange(of: message) { _, newValue in
            guard let newValue else { return }
            AccessibilityNotification.Announcement(newValue).post()
        }
    }
}

extension AccountKind {
    var symbol: String {
        switch self {
        case .checking: return "building.columns"
        case .savings: return "banknote"
        case .cash: return "dollarsign.circle"
        case .creditCard: return "creditcard"
        case .loan: return "graduationcap"
        case .brokerageCash, .retirementCash, .securities: return "chart.line.uptrend.xyaxis"
        default: return "book.closed"
        }
    }
}
