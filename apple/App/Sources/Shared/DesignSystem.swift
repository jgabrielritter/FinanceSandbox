import SwiftUI
import FinanceDomain

/// Finance Sandbox's "security paper" identity (docs/technical/DESIGN-SYSTEM.md),
/// expressed with native materials, system type and Dynamic Type.
enum Palette {
    static let primary = Color("Primary", bundle: nil)
    static let stamp = Color("Stamp", bundle: nil)
    static let positive = Color("Positive", bundle: nil)
    static let negative = Color("Negative", bundle: nil)
    static let warning = Color("Warning", bundle: nil)
    /// Categorical chart series, in fixed order.
    static let series: [Color] = [Color("Series1"), Color("Series2"), Color("Series3")]
}

/// A money amount: tabular figures, a sign or "owed" word (never colour alone), and a full spoken value.
struct MoneyText: View {
    enum Style { case plain, signed, owed }
    let amount: Cents
    var style: Style = .plain
    var font: Font = .body

    var body: some View {
        Text(text)
            .font(font.monospacedDigit())
            .foregroundStyle(color)
            .accessibilityLabel(spoken)
    }

    private var text: String {
        switch style {
        case .plain: return MoneyFormat.string(amount)
        case .signed: return MoneyFormat.string(amount, sign: .exceptZero)
        case .owed: return "\(MoneyFormat.string(amount)) owed"
        }
    }

    private var color: Color {
        guard style == .signed else { return .primary }
        return amount > .zero ? Palette.positive : amount < .zero ? Palette.negative : .primary
    }

    private var spoken: String {
        switch style {
        case .plain: return MoneyFormat.string(amount)
        case .signed: return amount < .zero ? "minus \(MoneyFormat.string(-amount))" : amount > .zero ? "plus \(MoneyFormat.string(amount))" : MoneyFormat.string(amount)
        case .owed: return "\(MoneyFormat.string(amount)) owed"
        }
    }
}

/// The "Simulated" mark required on every balance (the specimen stamp).
struct SimulatedTag: View {
    var body: some View {
        Text("Simulated")
            .font(.caption2.weight(.semibold))
            .padding(.horizontal, 6)
            .padding(.vertical, 2)
            .foregroundStyle(Palette.stamp)
            .overlay(Capsule().strokeBorder(Palette.stamp, lineWidth: 1))
            .accessibilityLabel("Simulated money")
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
        }
    }
}

extension View {
    /// Announces a message to VoiceOver (used after posting a transaction).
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
