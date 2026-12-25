import Testing
@testable import FinancePresentation

@Suite("Motion tokens")
struct MotionTokenTests {
    /// The brief's ranges, in seconds. Similar components must share a token, so these bound every animation.
    @Test func durationsStayInsideTheirRanges() throws {
        let ranges: [MotionToken: ClosedRange<Double>] = [
            .micro: 0.10...0.18,
            .press: 0.12...0.20,
            .card: 0.20...0.30,
            .navigation: 0.25...0.40,
            .chart: 0.30...0.60,
            .modal: 0.25...0.35,
            .success: 0.40...0.70,
            .value: 0.20...0.40,
            .loading: 0.20...0.35,
        ]
        for token in MotionToken.allCases {
            let range = try #require(ranges[token], "no range for \(token)")
            #expect(range.contains(token.duration), "\(token) is \(token.duration)s")
        }
    }

    @Test func fullMotionKeepsMovement() {
        for token in MotionToken.allCases {
            let resolved = token.resolved(reduceMotion: false)
            #expect(resolved == MotionToken.Resolved(duration: token.duration, curve: token.curve, movement: true))
        }
    }

    @Test func reduceMotionDropsMovementEverywhere() {
        for token in MotionToken.allCases {
            if let resolved = token.resolved(reduceMotion: true) {
                #expect(!resolved.movement)
                #expect(resolved.duration <= MotionToken.reducedFadeDuration)
                #expect(resolved.curve == .easeInOut, "no springs when motion is reduced")
            }
        }
    }

    @Test func reduceMotionMakesFeedbackAndFiguresInstant() {
        // No counting or sliding digits, and presses respond at once.
        #expect(MotionToken.value.resolved(reduceMotion: true) == nil)
        #expect(MotionToken.press.resolved(reduceMotion: true) == nil)
        #expect(MotionToken.micro.resolved(reduceMotion: true) == nil)
        // Content that appears still fades, so the change is not missed.
        #expect(MotionToken.navigation.resolved(reduceMotion: true)?.movement == false)
        #expect(MotionToken.chart.resolved(reduceMotion: true) != nil)
    }

    @Test func springsSettleWithoutLargeOvershoot() {
        for token in MotionToken.allCases {
            if case .spring(_, let damping) = token.curve { #expect(damping >= 0.7 && damping <= 1) }
        }
    }

    @Test func pressFeedbackIsSubtle() {
        #expect(MotionScale.buttonPressed >= 0.95 && MotionScale.buttonPressed < 1)
        #expect(MotionScale.cardPressed > MotionScale.buttonPressed && MotionScale.cardPressed < 1)
    }
}

@Suite("Haptics")
struct HapticTests {
    private func tick(_ haptics: inout ChartScrubHaptics, index: Int?, count: Int) -> Bool {
        haptics.select(index: index, count: count)
    }

    @Test func eventsUseTheAgreedFeedback() {
        #expect(HapticEvent.buttonPress.feedback == .lightImpact)
        #expect(HapticEvent.watchlistToggle.feedback == .lightImpact)
        #expect(HapticEvent.chartSelection.feedback == .selection)
        #expect(HapticEvent.transactionSuccess.feedback == .success)
        #expect(HapticEvent.transactionFailure.feedback == .error)
        #expect(HapticEvent.importantConfirmation.feedback == .mediumImpact)
        #expect(HapticEvent.exerciseCompletion.feedback == .success)
        #expect(HapticEvent.answerIncorrect.feedback != .error, "a wrong answer is not an error")
    }

    @Test func scrubbingTicksOnTouchAndOncePerStretch() {
        var haptics = ChartScrubHaptics()
        let count = 240
        var ticks = 0
        for index in 0..<count where haptics.select(index: index, count: count) { ticks += 1 }
        // Touch-down, about ticksAcross stretches, and the last close: never one per point.
        #expect(ticks >= ChartScrubHaptics.ticksAcross)
        #expect(ticks <= ChartScrubHaptics.ticksAcross + 2)
    }

    @Test func holdingStillDoesNotTick() {
        var haptics = ChartScrubHaptics()
        #expect(tick(&haptics, index: 50, count: 100))
        for _ in 0..<20 { #expect(!tick(&haptics, index: 50, count: 100)) }
        #expect(!tick(&haptics, index: 51, count: 100), "same stretch")
    }

    @Test func endsTickAndLiftingResets() {
        var haptics = ChartScrubHaptics()
        _ = haptics.select(index: 3, count: 100)
        #expect(tick(&haptics, index: 0, count: 100), "first close")
        #expect(!tick(&haptics, index: 0, count: 100))
        #expect(tick(&haptics, index: 99, count: 100), "latest close")
        #expect(!tick(&haptics, index: nil, count: 100))
        #expect(haptics.lastBucket == nil)
        #expect(tick(&haptics, index: 99, count: 100), "a new touch ticks again")
    }

    @Test func shortChartsTickPerPoint() {
        var haptics = ChartScrubHaptics()
        var ticks = 0
        for index in 0..<5 where haptics.select(index: index, count: 5) { ticks += 1 }
        #expect(ticks == 5)
    }

    @Test func emptyChartNeverTicks() {
        var haptics = ChartScrubHaptics()
        #expect(!tick(&haptics, index: 0, count: 0))
    }

    @Test func valueChangeDirection() {
        #expect(ValueChange(from: 100, to: 101) == .increased)
        #expect(ValueChange(from: 100, to: 99) == .decreased)
        #expect(ValueChange(from: 100, to: 100) == nil)
    }
}
