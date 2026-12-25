import SwiftUI
import Charts
import FinanceDomain
import FinancePresentation

/// One part of an allocation ring.
struct RingSlice: Identifiable, Hashable {
    let id: String
    let label: String
    let value: Cents
    let weightBps: Int
    var detail: String?
}

/// An animated ring of slices. Tap a slice (or a row in the legend below it) to inspect it; the
/// centre shows the selected slice, or the total. The legend is always there, so nothing depends
/// on reading colours or hitting a thin ring.
struct AllocationRing: View {
    let slices: [RingSlice]
    var totalLabel = "Total"
    @State private var selectedId: String?
    @State private var angle: Double?
    @Environment(\.reducedMotion) private var reducedMotion

    var body: some View {
        let total = slices.reduce(Cents.zero) { $0 + $1.value }
        let selected = slices.first { $0.id == selectedId }
        VStack(alignment: .leading, spacing: Spacing.l) {
            Chart(Array(slices.enumerated()), id: \.element.id) { index, slice in
                SectorMark(angle: .value("Value", Double(slice.value.rawValue)), innerRadius: .ratio(0.64),
                           // The selected slice steps out a little; the rest stay in place.
                           outerRadius: .ratio(selectedId == slice.id ? 1 : 0.94), angularInset: 1.5)
                    .cornerRadius(3)
                    .foregroundStyle(Palette.series[index % Palette.series.count])
                    .opacity(selectedId == nil || selectedId == slice.id ? 1 : 0.3)
            }
            .chartLegend(.hidden)
            .chartAngleSelection(value: $angle)
            .chartBackground { proxy in
                GeometryReader { geo in
                    if let anchor = proxy.plotFrame {
                        let frame = geo[anchor]
                        VStack(spacing: Spacing.xxs) {
                            Text(selected?.label ?? totalLabel).font(AppFont.caption).foregroundStyle(Palette.textSecondary).lineLimit(2).multilineTextAlignment(.center)
                            MoneyText(amount: selected?.value ?? total, font: AppFont.metric)
                            if let selected { Text(MoneyMath.formatRate(selected.weightBps, digits: 1)).font(AppFont.caption).foregroundStyle(Palette.textSecondary) }
                        }
                        .frame(width: frame.width * 0.56)
                        .position(x: frame.midX, y: frame.midY)
                    }
                }
            }
            .frame(height: 220)
            .onChange(of: angle) { _, value in
                guard let value else { return }
                var running = 0.0
                for slice in slices {
                    running += Double(slice.value.rawValue)
                    if value <= running { select(slice.id); return }
                }
            }
            .animation(reducedMotion ? nil : Motion.standard, value: slices)
            .accessibilityHidden(true)

            VStack(spacing: 0) {
                ForEach(Array(slices.enumerated()), id: \.element.id) { index, slice in
                    Button { select(slice.id) } label: {
                        HStack(spacing: Spacing.m) {
                            Circle().fill(Palette.series[index % Palette.series.count]).frame(width: 10, height: 10)
                            VStack(alignment: .leading, spacing: 0) {
                                Text(slice.label).font(AppFont.body).foregroundStyle(Palette.textPrimary)
                                if let detail = slice.detail { Text(detail).font(AppFont.caption).foregroundStyle(Palette.textSecondary) }
                            }
                            Spacer()
                            VStack(alignment: .trailing, spacing: 0) {
                                Text(MoneyMath.formatRate(slice.weightBps, digits: 1)).font(AppFont.number).foregroundStyle(Palette.textPrimary)
                                MoneyText(amount: slice.value, font: AppFont.caption).foregroundStyle(Palette.textSecondary)
                            }
                        }
                        .padding(.vertical, Spacing.s)
                        .contentShape(Rectangle())
                        .background(selectedId == slice.id ? Palette.accent.opacity(0.08) : Color.clear, in: RoundedRectangle(cornerRadius: Radius.small))
                    }
                    .buttonStyle(.plain)
                    .accessibilityElement(children: .combine)
                    .accessibilityAddTraits(selectedId == slice.id ? .isSelected : [])
                    .accessibilityHint("Highlights this part of the ring")
                    if index < slices.count - 1 { Divider().overlay(Palette.separator) }
                }
            }
        }
        .appHaptic(.selection, trigger: selectedId)
    }

    private func select(_ id: String) {
        withAnimation(reducedMotion ? nil : Motion.quick) { selectedId = selectedId == id ? nil : id }
    }
}
