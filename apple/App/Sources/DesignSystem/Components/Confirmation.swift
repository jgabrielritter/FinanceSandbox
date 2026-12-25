import SwiftUI
import FinancePresentation

/// Swipe up to confirm, with a button that does the same thing for anyone who can't or doesn't
/// want to swipe (and for VoiceOver, Switch Control and Voice Control). The gesture must travel
/// most of the track; `SwipeConfirmation` locks after the first confirmation, so neither a second
/// swipe nor a tap can submit twice.
struct SwipeToConfirm: View {
    let title: String
    let buttonTitle: String
    var allowsSwipe = true
    var isEnabled = true
    let onConfirm: () -> Void

    @State private var state = SwipeConfirmation()
    /// Nudges the chevron once when the control appears, to show which way to swipe.
    @State private var hinted = false
    @Environment(\.reducedMotion) private var reducedMotion
    private let trackHeight: CGFloat = 132
    private let knob: CGFloat = 56

    var body: some View {
        VStack(spacing: Spacing.m) {
            if allowsSwipe {
                track
            }
            if allowsSwipe {
                confirmButton.buttonStyle(SecondaryButtonStyle())
            } else {
                confirmButton.buttonStyle(PrimaryButtonStyle())
            }
        }
        // No success haptic here: the order is not placed yet. The result screen plays success or
        // error once the engine has decided.
    }

    private var confirmButton: some View {
        Button(buttonTitle) { if state.confirmWithoutGesture() { onConfirm() } }
            .disabled(!isEnabled || state.isLocked)
            .accessibilityIdentifier("confirm.button")
    }

    private var track: some View {
        GeometryReader { geo in
            let travel = geo.size.height - knob - Spacing.s * 2
            ZStack(alignment: .bottom) {
                RoundedRectangle(cornerRadius: knob / 2 + Spacing.s, style: .continuous)
                    .fill(Palette.accent.opacity(0.1))
                VStack(spacing: Spacing.xs) {
                    Image(systemName: "chevron.up").font(.caption.weight(.bold))
                        .symbolEffect(.bounce.up, options: .repeat(2), value: hinted)
                    Text(state.isLocked ? "Submitting" : title).font(AppFont.label)
                }
                .foregroundStyle(Palette.accent)
                .opacity(state.isLocked ? 1 : 1 - state.progress)
                .frame(maxHeight: .infinity, alignment: .top)
                .padding(.top, Spacing.m)
                Circle()
                    .fill(Palette.accent)
                    .frame(width: knob, height: knob)
                    .overlay(
                        Image(systemName: state.isLocked ? "checkmark" : "arrow.up")
                            .font(.title3.weight(.bold))
                            .foregroundStyle(Palette.onAccent)
                            .contentTransition(.symbolEffect(.replace))
                    )
                    .shadow(color: Palette.accent.opacity(state.progress > 0 ? 0.35 : 0), radius: 8, y: 2)
                    .padding(.bottom, Spacing.s)
                    .offset(y: -travel * state.progress)
                    .gesture(
                        DragGesture(minimumDistance: 4)
                            .onChanged { value in
                                guard isEnabled else { return }
                                // Follows the finger directly; no easing while dragging.
                                withAnimation(reducedMotion ? nil : Motion.interactive) {
                                    _ = state.drag(to: Double(-value.translation.height / max(travel, 1)))
                                }
                            }
                            .onEnded { _ in
                                guard isEnabled else { return }
                                // Short of the threshold the knob springs back; past it, it settles at the top.
                                let fired = withMotion(Motion.card, reduced: reducedMotion) { state.release() }
                                if fired { onConfirm() }
                            }
                    )
            }
            .onAppear { if !reducedMotion { hinted = true } }
        }
        .frame(height: trackHeight)
        .frame(maxWidth: 160)
        .frame(maxWidth: .infinity)
        .opacity(isEnabled ? 1 : 0.4)
        .haptic(.importantConfirmation, trigger: state.progress >= SwipeConfirmation.threshold) { _, new in new }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(buttonTitle)
        .accessibilityAddTraits(.isButton)
        .accessibilityAction { if isEnabled, state.confirmWithoutGesture() { onConfirm() } }
    }
}

/// A full-screen result: an animated mark, what happened, the details, and where to go next.
struct ResultStateView: View {
    enum Outcome { case success, pending, failure }
    let outcome: Outcome
    let title: String
    let message: String
    var details: [(String, String)] = []
    var primaryTitle: String
    var primary: () -> Void
    var secondaryTitle: String?
    var secondary: (() -> Void)?

    @Environment(\.reducedMotion) private var reducedMotion
    @State private var appeared = false
    @ScaledMetric(relativeTo: .largeTitle) private var iconSize: CGFloat = 72

    var body: some View {
        VStack(spacing: Spacing.xl) {
            Spacer(minLength: Spacing.l)
            Image(systemName: symbol)
                .font(.system(size: iconSize, weight: .semibold))
                .foregroundStyle(color)
                .symbolEffect(.bounce, value: appeared && !reducedMotion)
                .scaleEffect(appeared || reducedMotion ? 1 : 0.6)
                .opacity(appeared ? 1 : 0)
                .accessibilityHidden(true)
            VStack(spacing: Spacing.s) {
                Text(title).font(AppFont.title).multilineTextAlignment(.center).accessibilityAddTraits(.isHeader)
                Text(message).font(AppFont.body).foregroundStyle(Palette.textSecondary).multilineTextAlignment(.center)
            }
            if !details.isEmpty {
                VStack(spacing: Spacing.s) {
                    ForEach(Array(details.enumerated()), id: \.offset) { _, row in
                        HStack {
                            Text(row.0).foregroundStyle(Palette.textSecondary)
                            Spacer()
                            Text(row.1).font(AppFont.number).multilineTextAlignment(.trailing)
                        }
                        .font(AppFont.body)
                        .accessibilityElement(children: .combine)
                    }
                }
                .padding(Spacing.l)
                .cardSurface()
                // The summary follows the mark up, on the same spring.
                .opacity(appeared ? 1 : 0)
                .offset(y: appeared || reducedMotion ? 0 : CGFloat(MotionScale.entranceOffset) * 2)
            }
            Spacer()
            VStack(spacing: Spacing.s) {
                Button(primaryTitle, action: primary).buttonStyle(PrimaryButtonStyle())
                if let secondaryTitle, let secondary {
                    Button(secondaryTitle, action: secondary).buttonStyle(SecondaryButtonStyle())
                }
            }
        }
        .padding(Spacing.xl)
        .frame(maxWidth: Layout.readableWidth)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(Palette.background.ignoresSafeArea())
        // Shown only after the engine has decided, so the haptic never claims success early.
        .haptic(outcome == .failure ? .transactionFailure : .transactionSuccess, trigger: appeared) { _, new in new }
        .onAppear {
            withMotion(Motion.success, reduced: reducedMotion) { appeared = true }
            AccessibilityAnnouncer.announce("\(title). \(message)")
        }
    }

    private var symbol: String {
        switch outcome {
        case .success: return "checkmark.circle.fill"
        case .pending: return "clock.fill"
        case .failure: return "exclamationmark.triangle.fill"
        }
    }

    private var color: Color {
        switch outcome {
        case .success: return Palette.positive
        case .pending: return Palette.accent
        case .failure: return Palette.negative
        }
    }
}
