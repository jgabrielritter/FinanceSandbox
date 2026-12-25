import SwiftUI
import FinanceDomain
import FinancePresentation

/// A money amount: tabular figures, a sign or "owed" word (never colour alone), a full spoken
/// value, and a rolling-digit transition when it changes (see `MotionToken.value`). Masked when Hide balances is on.
struct MoneyText: View {
    enum Style { case plain, signed, owed }
    let amount: Cents
    var style: Style = .plain
    var font: Font = .body
    /// Balances are masked by Hide balances; prices and form values are not.
    var sensitive: Bool = true
    /// Off while a chart is being scrubbed, so the figure follows the finger without lag.
    var animated: Bool = true
    @Environment(\.reducedMotion) private var reducedMotion

    var body: some View {
        let hidden = sensitive && ThemeManager.shared.hideBalances
        Text(hidden ? "••••••" : text)
            .font(font.monospacedDigit())
            .foregroundStyle(hidden ? Palette.textSecondary : color)
            // Digits roll to the new value; no counting through intermediate amounts. With Reduce
            // Motion (or while scrubbing) the new value simply appears.
            .contentTransition(reducedMotion || !animated ? .identity : .numericText(value: Double(amount.rawValue)))
            .animation(animated ? Motion.value.animation(reduced: reducedMotion) : nil, value: amount)
            .accessibilityLabel(hidden ? "Hidden" : spoken)
    }

    private var text: String {
        switch style {
        case .plain: return MoneyFormat.string(amount)
        case .signed: return PerformanceText.money(amount)
        case .owed: return "\(MoneyFormat.string(amount)) owed"
        }
    }

    private var color: Color {
        guard style == .signed else { return Palette.textPrimary }
        return Palette.performance(PerformanceDirection(cents: amount))
    }

    private var spoken: String {
        switch style {
        case .plain: return MoneyFormat.string(amount)
        case .signed: return amount < .zero ? "minus \(MoneyFormat.string(-amount))" : amount > .zero ? "plus \(MoneyFormat.string(amount))" : MoneyFormat.string(amount)
        case .owed: return "\(MoneyFormat.string(amount)) owed"
        }
    }
}

/// A percentage change with its sign written out, so colour is never the only cue.
struct ChangeText: View {
    let bps: Int
    var digits: Int = 1

    var body: some View {
        let direction = PerformanceDirection(bps: bps)
        Text(PerformanceText.percent(bps: bps, digits: digits))
            .monospacedDigit()
            .foregroundStyle(Palette.performance(direction))
            .accessibilityLabel("\(direction.spokenWord) \(MoneyMath.formatRate(abs(bps), digits: digits).replacingOccurrences(of: "%", with: " percent"))")
    }
}

/// "▲ +$12.30 (+1.25%) Today": arrow, sign, amount, percentage and what period it covers.
struct PerformanceLabel: View {
    let amount: Cents
    let bps: Int?
    var caption: String?
    var font: Font = AppFont.smallNumber
    var sensitive: Bool = true

    var body: some View {
        let direction = PerformanceDirection(cents: amount)
        let hidden = sensitive && ThemeManager.shared.hideBalances
        let value = Text(hidden ? (bps.map { PerformanceText.percent(bps: $0) } ?? "••••") : PerformanceText.change(amount, bps: bps))
            .monospacedDigit()
        // One run of text, so a long caption wraps under the figure instead of beside it.
        let captionText = caption.map { Text(" \($0)").foregroundStyle(Palette.textSecondary) } ?? Text("")
        (Text(Image(systemName: direction.symbol)) + Text(" ") + value + captionText)
            .font(font)
            .fixedSize(horizontal: false, vertical: true)
        .foregroundStyle(Palette.performance(direction))
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(hidden ? "\(direction.spokenWord)\(bps.map { " \(MoneyMath.formatRate(abs($0), digits: 2))" } ?? "")\(caption.map { ", \($0)" } ?? "")"
                            : "\(PerformanceText.spoken(amount, bps: bps))\(caption.map { ", \($0)" } ?? "")")
    }
}
