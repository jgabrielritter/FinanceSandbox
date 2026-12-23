import Foundation
import Testing
import FinanceDomain
@testable import FinancePresentation

@Suite("Charts")
struct ChartTests {
    static func weekdays(from start: SimDate, through end: SimDate, value: (Int) -> Double = { Double($0) }) -> [ChartPoint] {
        var points: [ChartPoint] = []
        var d = start, i = 0
        while d <= end {
            if MarketData.isTradingDay(d) { points.append(ChartPoint(date: d, value: value(i))); i += 1 }
            d = d.adding(days: 1)
        }
        return points
    }

    @Test func oneDayIsNeverOfferedForDailyCloses() {
        let points = Self.weekdays(from: "2025-12-01", through: "2026-12-01")
        let ranges = ChartRange.available(dates: points.map(\.date), today: "2026-12-01")
        #expect(!ranges.contains(.oneDay))
        #expect(ranges == [.oneWeek, .oneMonth, .threeMonths, .oneYear, .all])
    }

    @Test func rangesLongerThanTheHistoryAreNotOffered() {
        // Six weeks of history: 1W and 1M are covered, 3M and 1Y are not.
        let points = Self.weekdays(from: "2026-10-20", through: "2026-12-01")
        let ranges = ChartRange.available(dates: points.map(\.date), today: "2026-12-01")
        #expect(ranges == [.oneWeek, .oneMonth, .all])
        #expect(ChartRange.resolve(.oneYear, available: ranges) == .all)
        #expect(ChartRange.resolve(.oneWeek, available: ranges) == .oneWeek)
        #expect(ChartRange.available(dates: ["2026-12-01"], today: "2026-12-01").isEmpty)
    }

    @Test func sliceAndChange() {
        let points = Self.weekdays(from: "2026-11-01", through: "2026-12-01") { 100 + Double($0) }
        let week = ChartSeries.slice(points, range: .oneWeek, today: "2026-12-01")
        #expect(week.first!.date >= "2026-11-24" && week.last!.date == "2026-12-01")
        let change = ChartSeries.change(week)!
        #expect(change.direction == .up)
        #expect(change.amount == week.last!.value - week.first!.value)
        let down = ChartSeries.change([ChartPoint(date: "2026-11-02", value: 200), ChartPoint(date: "2026-11-03", value: 150)])!
        #expect(down.direction == .down && down.bps == -2500)
    }

    @Test func nearestPointForScrubbing() {
        let points = [ChartPoint(date: "2026-11-02", value: 1), ChartPoint(date: "2026-11-03", value: 2), ChartPoint(date: "2026-11-06", value: 3)]
        #expect(ChartSeries.nearest(points, toX: SimDate(stringLiteral: "2026-11-04").dayNumber)?.value == 2)
        #expect(ChartSeries.nearest(points, toX: SimDate(stringLiteral: "2026-11-05").dayNumber)?.value == 3)
        #expect(ChartSeries.nearest(points, toX: 0)?.value == 1)
        #expect(ChartSeries.nearest([], toX: 0) == nil)
    }

    @Test func movingAverageUsesOnlyRealCloses() {
        let points = (0..<5).map { ChartPoint(date: SimDate(dayNumber: 20_000 + $0), value: Double($0 + 1)) }
        let ma = ChartSeries.movingAverage(points, window: 3)
        #expect(ma.map(\.value) == [2, 3, 4])
        #expect(ma.first!.date == points[2].date)
        #expect(ChartSeries.movingAverage(points, window: 6).isEmpty)
        let averages = ChartSeries.movingAverages(points, visible: Array(points.suffix(3)), windows: [2, 50])
        #expect(averages.map(\.window) == [2])
    }
}

@Suite("Trading input and confirmation")
struct TradingTests {
    @Test func dollarsBecomeWholeShareUnitsThatTheAmountCovers() {
        // $100 at $33.33 a share: 3.0003 shares cost $100.00 (rounded), 3.0004 would cost more.
        let units = TradeAmount.shares(forDollars: 100_00, price: 33_33)
        #expect(Holdings.extendedValue(quantityUnits: units, priceCents: 33_33) <= 100_00)
        #expect(Holdings.extendedValue(quantityUnits: units + 1, priceCents: 33_33) > 100_00)
        #expect(TradeAmount.shares(forDollars: 0, price: 100) == 0)
    }

    @Test func inputValidationUsesStandardCopy() {
        #expect(TradeAmount.units("", mode: .shares, price: nil) == .failure(.empty))
        #expect(TradeAmount.units("abc", mode: .shares, price: nil) == .failure(.invalidShares))
        #expect(TradeAmount.units("1.5", mode: .shares, price: nil) == .success(15_000))
        #expect(TradeAmount.units("50", mode: .dollars, price: nil) == .failure(.noPrice))
        #expect(TradeAmount.units("0.0001", mode: .dollars, price: 500_00) == .failure(.invalidDollars) || TradeAmount.units("0.0001", mode: .dollars, price: 500_00) == .failure(.tooSmall))
        #expect(TradeAmount.Problem.invalidShares.message == "Enter a valid quantity to continue.")
        #expect(TradeAmount.precheck(side: .buy, units: 10_000, estimate: 500_00, buyingPower: 100_00, sharesAvailable: 0, sharesHeld: 0, isMarketOrder: true)
                == .insufficientBuyingPower(available: 100_00))
        #expect(TradeAmount.Problem.insufficientBuyingPower(available: 100_00).message.hasPrefix("You don’t have enough available buying power for this transaction."))
        #expect(TradeAmount.precheck(side: .sell, units: 20_000, estimate: nil, buyingPower: 0, sharesAvailable: 10_000, sharesHeld: 10_000, isMarketOrder: true)
                == .insufficientShares(available: 10_000, held: 10_000))
        #expect(TradeAmount.precheck(side: .buy, units: 10_000, estimate: 50_00, buyingPower: 100_00, sharesAvailable: 0, sharesHeld: 0, isMarketOrder: true) == nil)
    }

    @Test func swipeMustTravelFarEnoughAndFiresOnce() {
        var swipe = SwipeConfirmation()
        swipe.drag(to: 0.5)
        #expect(swipe.release() == false)
        #expect(swipe.progress == 0)
        #expect(swipe.drag(to: 0.9) == true)   // crossing the threshold ticks once
        #expect(swipe.drag(to: 0.95) == false)
        #expect(swipe.release() == true)
        #expect(swipe.isLocked)
        // A second release, a second drag, or the button cannot submit again.
        #expect(swipe.release() == false)
        #expect(swipe.drag(to: 1) == false)
        #expect(swipe.confirmWithoutGesture() == false)
        swipe.reset()
        #expect(swipe.confirmWithoutGesture() == true)
        #expect(swipe.confirmWithoutGesture() == false)
    }

    @Test func performanceTextNeverReliesOnColour() {
        #expect(PerformanceText.money(12_30) == "+$12.30")
        #expect(PerformanceText.money(-4_10) == "−$4.10")
        #expect(PerformanceText.money(0) == "$0.00")
        #expect(PerformanceText.percent(bps: 125) == "+1.25%")
        #expect(PerformanceText.change(-4_10, bps: -40) == "−$4.10 (−0.40%)")
        #expect(PerformanceText.spoken(12_30, bps: 125) == "up $12.30, 1.25 percent")
        #expect(PerformanceDirection(bps: 0) == .flat)
    }
}
