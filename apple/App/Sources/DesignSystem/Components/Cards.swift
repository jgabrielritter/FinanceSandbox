import SwiftUI

/// The basic building block: a rounded surface with an optional title row.
struct FinancialCard<Content: View>: View {
    var title: String?
    var subtitle: String?
    var padding: CGFloat = Spacing.l
    @ViewBuilder var content: Content

    var body: some View {
        VStack(alignment: .leading, spacing: Spacing.m) {
            if let title {
                VStack(alignment: .leading, spacing: Spacing.xxs) {
                    Text(title).font(AppFont.sectionTitle).accessibilityAddTraits(.isHeader)
                    if let subtitle { Text(subtitle).font(AppFont.caption).foregroundStyle(Palette.textSecondary) }
                }
            }
            content
        }
        .padding(padding)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Palette.surface, in: RoundedRectangle(cornerRadius: Radius.card, style: .continuous))
    }
}

/// A section title above cards, with an optional link on the right.
struct SectionHeader<Trailing: View>: View {
    let title: String
    @ViewBuilder var trailing: Trailing

    var body: some View {
        HStack(alignment: .firstTextBaseline) {
            Text(title).font(AppFont.title).accessibilityAddTraits(.isHeader)
            Spacer()
            trailing.font(AppFont.label)
        }
        .padding(.top, Spacing.s)
    }
}

extension SectionHeader where Trailing == EmptyView {
    init(_ title: String) {
        self.title = title
        self.trailing = EmptyView()
    }
}

/// A label, a figure, and an optional explanation underneath.
struct MetricTile<Value: View>: View {
    let label: String
    var detail: String?
    @ViewBuilder var value: Value

    var body: some View {
        VStack(alignment: .leading, spacing: Spacing.xs) {
            Text(label).font(AppFont.caption).foregroundStyle(Palette.textSecondary)
            value.font(AppFont.metric).lineLimit(1).minimumScaleFactor(0.7)
            if let detail { Text(detail).font(AppFont.caption).foregroundStyle(Palette.textSecondary).fixedSize(horizontal: false, vertical: true) }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(Spacing.m)
        .background(Palette.background.opacity(0.6), in: RoundedRectangle(cornerRadius: Radius.control, style: .continuous))
        .accessibilityElement(children: .combine)
    }
}

/// Two-column grid of tiles that becomes one column at accessibility text sizes.
struct MetricGrid<Content: View>: View {
    @Environment(\.dynamicTypeSize) private var typeSize
    @ViewBuilder var content: Content

    var body: some View {
        let columns = typeSize.isAccessibilitySize ? [GridItem(.flexible())] : [GridItem(.flexible(), spacing: Spacing.s), GridItem(.flexible(), spacing: Spacing.s)]
        LazyVGrid(columns: columns, alignment: .leading, spacing: Spacing.s) { content }
    }
}

/// A row with a leading label and trailing value (for card bodies, not `List`).
struct ValueRow<Value: View>: View {
    let label: String
    var detail: String?
    @ViewBuilder var value: Value

    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: Spacing.m) {
            VStack(alignment: .leading, spacing: Spacing.xxs) {
                Text(label).font(AppFont.body)
                if let detail { Text(detail).font(AppFont.caption).foregroundStyle(Palette.textSecondary) }
            }
            Spacer(minLength: Spacing.s)
            value.font(AppFont.number).multilineTextAlignment(.trailing)
        }
        .accessibilityElement(children: .combine)
    }
}

/// A full-width themed scroll page of cards, constrained to a readable width on iPad and Mac.
struct CardPage<Content: View>: View {
    @ViewBuilder var content: Content

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: Spacing.l) { content }
                .padding(.horizontal, Layout.screenPadding)
                .padding(.bottom, Spacing.xl)
                .frame(maxWidth: Layout.readableWidth)
                .frame(maxWidth: .infinity)
        }
        .background(Palette.background.ignoresSafeArea())
    }
}

extension View {
    /// Native lists and forms on the design system's page colour.
    func themedList() -> some View {
        scrollContentBackground(.hidden)
            .background(Palette.background.ignoresSafeArea())
    }
}
