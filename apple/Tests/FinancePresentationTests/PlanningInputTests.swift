import Testing
@testable import FinancePresentation
@testable import FinanceDomain

@Suite("Planning form input")
struct PlanningInputTests {
    @Test func ratesParseToBasisPointsWithoutFloatingPoint() {
        #expect(PlanningInput.bps("5") == 500)
        #expect(PlanningInput.bps("5.5") == 550)
        #expect(PlanningInput.bps(" 6.25% ") == 625)
        #expect(PlanningInput.bps(".5") == 50)
        #expect(PlanningInput.bps("-3") == -300)
        #expect(PlanningInput.bps("−1.5") == -150)
        for bad in ["", "-", "abc", "1.234", "1.2.3", "123456"] { #expect(PlanningInput.bps(bad) == nil, "\(bad)") }
    }

    @Test func ratesRoundTripToText() {
        for bps in [0, 5, 50, 550, 600, 625, -125, 10_000] {
            #expect(PlanningInput.bps(PlanningInput.text(bps: bps)) == bps)
        }
        #expect(PlanningInput.text(bps: 550) == "5.5")
        #expect(PlanningInput.text(bps: 605) == "6.05")
    }

    @Test func amountsSharesAndIntegers() {
        #expect(PlanningInput.cents("1,234.5") == 1_234_50)
        #expect(PlanningInput.text(cents: 1_234_50) == "1234.50")
        #expect(PlanningInput.text(cents: 2_000_00) == "2000")
        #expect(PlanningInput.shareUnits("12.5") == 125_000)
        #expect(PlanningInput.shareUnits("1.23456") == nil)
        #expect(PlanningInput.integer("30", in: 1...50) == 30)
        #expect(PlanningInput.integer("70", in: 1...50) == nil)
    }

    @Test func durations() {
        #expect(PlanningInput.duration(months: 0) == "Now")
        #expect(PlanningInput.duration(months: 1) == "1 month")
        #expect(PlanningInput.duration(months: 24) == "2 years")
        #expect(PlanningInput.duration(months: 26) == "2 years, 2 months")
    }

    @Test func toolCatalogIsComplete() {
        #expect(ToolCatalog.all.count == 14)
        #expect(Set(ToolCatalog.all.map(\.id)).count == 14)
    }
}

@Suite("Planning paths link to real tools")
struct PlanningPathToolLinkTests {
    @Test func everyToolStepIsInTheCatalog() {
        for path in PlanningPaths.all {
            for step in path.steps {
                if case .tool(let id) = step { #expect(ToolCatalog.tool(id) != nil, "\(path.id): \(id)") }
            }
        }
    }
}
