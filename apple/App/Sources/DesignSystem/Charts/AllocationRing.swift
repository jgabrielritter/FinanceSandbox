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
///
/// Motion: the ring sweeps in clockwise the first time it appears, the selected slice steps out
/// while the others dim, and new allocations animate between the real before and after values.
struct AllocationRing: View {
    let slices: [RingSlice]
    var totalLabel = "Total"
    @State private var selectedId: String?
    @State private var angle: Double?
    /// 0 before the first appearance, 1 once the ring has swept in.
    @State private var drawn = 0.0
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
            .mask { RingSweep(progress: drawn) }
            // The centre label sits over the ring rather than in it, so the sweep doesn't cut it up.
            .overlay {
                GeometryReader { geo in
                    VStack(spacing: Spacing.xxs) {
                        Text(selected?.label ?? totalLabel).font(AppFont.caption).foregroundStyle(Palette.textSecondary).lineLimit(2).multilineTextAlignment(.center)
                        MoneyText(amount: selected?.value ?? total, font: AppFont.metric)
                        if let selected { Text(MoneyMath.formatRate(selected.weightBps, digits: 1)).font(AppFont.caption).foregroundStyle(Palette.textSecondary) }
                    }
                    .frame(width: min(geo.size.width, geo.size.height) * 0.56)
                    .position(x: geo.size.width / 2, y: geo.size.height / 2)
                    .opacity(drawn)
                    .allowsHitTesting(false)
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
            .animation(reducedMotion ? nil : Motion.chart.animation, value: slices)
            .accessibilityHidden(true)
            .onAppear {
                guard drawn == 0 else { return }
                if reducedMotion { drawn = 1 } else { withAnimation(Motion.chart.animation) { drawn = 1 } }
            }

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
        .haptic(.selectionChange, trigger: selectedId)
    }

    private func select(_ id: String) {
        withMotion(Motion.interaction, reduced: reducedMotion) { selectedId = selectedId == id ? nil : id }
    }
}

/// A wedge from the centre that opens clockwise from twelve o'clock: masks the ring as it draws in.
private struct RingSweep: Shape {
    var progress: Double

    var animatableData: Double {
        get { progress }
        set { progress = newValue }
    }

    func path(in rect: CGRect) -> Path {
        // Fully drawn: no mask at all, so the stepped-out slice is never clipped.
        if progress >= 1 { return Path(rect.insetBy(dx: -40, dy: -40)) }
        let center = CGPoint(x: rect.midX, y: rect.midY)
        let radius = hypot(rect.width, rect.height)
        var path = Path()
        path.move(to: center)
        path.addArc(center: center, radius: radius, startAngle: .degrees(-90), endAngle: .degrees(-90 + 360 * progress), clockwise: false)
        path.closeSubpath()
        return path
    }
}
