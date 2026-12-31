import Foundation
import Testing
@testable import FinanceDomain

@Suite("Life events on what-if models")
struct LifeEventTests {
    /// Take-home mode with no growth anywhere, so every effect can be checked by hand.
    func flat(_ events: [LifeEvent] = []) -> WhatIf.Assumptions {
        WhatIf.Assumptions(currentAge: 30, retirementAge: 65, years: 3, incomeMode: .takeHome, monthlyTakeHome: 400_000, salaryGrowthBps: 0,
                           retirementContributionBps: 0, matchRateBps: 0, matchCapBps: 0, monthlyLivingExpenses: 200_000, monthlyHousing: 100_000,
                           monthlyInvesting: .zero, startingCash: 100_000, cashYieldBps: 0, investmentReturnBps: 0, inflationBps: 0, spreadBps: 0,
                           events: events)
    }

    @Test func noEventsMatchesTheModelWithoutThem() throws {
        let base = try WhatIf.project(flat()).get()
        // $1,000 + 36 × ($4,000 − $3,000)
        #expect(base.finalNetWorth == Cents(3_700_000))
        let impact = try LifeEvents.impact(flat()).get()
        #expect(impact.netWorthDifference == .zero)
    }

    @Test func eachKindHasTheHandCheckedEffect() throws {
        let jobLoss = try LifeEvents.impact(flat([LifeEvent(id: "a", name: "Layoff", year: 2, kind: .jobLoss(months: 3))])).get()
        #expect(jobLoss.netWorthDifference == Cents(-1_200_000), "three months of $4,000 pay")
        let raise = try LifeEvents.impact(flat([LifeEvent(id: "b", name: "Raise", year: 2, kind: .payChange(bps: 1_000))])).get()
        #expect(raise.netWorthDifference == Cents(960_000), "24 months of $400 more")
        let child = try LifeEvents.impact(flat([LifeEvent(id: "c", name: "Child", year: 3, kind: .recurringCost(monthly: 50_000, months: 240))])).get()
        #expect(child.netWorthDifference == Cents(-600_000), "12 months of $500 inside the horizon")
        let bill = try LifeEvents.impact(flat([LifeEvent(id: "d", name: "Bill", year: 1, kind: .oneTimeExpense(amount: 250_000))])).get()
        #expect(bill.netWorthDifference == Cents(-250_000))
        #expect(bill.withEvents.rows[0].spending == Cents(3_600_000 + 250_000))
        let gift = try LifeEvents.impact(flat([LifeEvent(id: "e", name: "Gift", year: 3, kind: .windfall(amount: 1_000_000))])).get()
        #expect(gift.netWorthDifference == Cents(1_000_000))
    }

    @Test func aBigBillWithNoCushionShowsShortfalls() throws {
        var a = flat([LifeEvent(id: "a", name: "Layoff", year: 1, kind: .jobLoss(months: 6))])
        a.startingCash = .zero
        let impact = try LifeEvents.impact(a).get()
        #expect(impact.extraShortfallMonths > 0)
        #expect(impact.withoutEvents.shortfallMonths == 0)
    }

    @Test func jobLossStopsRetirementContributionsInSalaryMode() throws {
        let a = WhatIf.Assumptions(years: 2, events: [LifeEvent(id: "a", name: "Layoff", year: 1, kind: .jobLoss(months: 12))])
        let impact = try LifeEvents.impact(a).get()
        #expect(impact.withEvents.rows[0].takeHome == .zero)
        #expect(impact.withEvents.totalContributions < impact.withoutEvents.totalContributions)
        #expect(impact.retirementDifference < .zero)
    }

    @Test func eventsAreValidated() {
        #expect(WhatIf.validate(flat([LifeEvent(id: "a", name: "Late", year: 4, kind: .windfall(amount: 100))]))?.field == "events")
        #expect(WhatIf.validate(flat([LifeEvent(id: "a", name: " ", year: 1, kind: .windfall(amount: 100))]))?.field == "events")
        #expect(WhatIf.validate(flat([LifeEvent(id: "a", name: "Long", year: 1, kind: .jobLoss(months: 0))]))?.field == "events")
        #expect(WhatIf.validate(flat([LifeEvent(id: "a", name: "Cut", year: 1, kind: .payChange(bps: -9_500))]))?.field == "events")
        #expect(WhatIf.validate(flat(Array(repeating: LifeEvent(id: "a", name: "x", year: 1, kind: .windfall(amount: 1)), count: 13)))?.field == "events")
        for template in LifeEvent.templates {
            #expect(LifeEvents.validate([template], years: 30) == nil, "\(template.name)")
            #expect(!template.summary.isEmpty)
        }
    }

    @Test func modelsSavedBeforeEventsStillDecode() throws {
        var json = try JSONSerialization.jsonObject(with: JSONEncoder().encode(WhatIf.Assumptions())) as! [String: Any]
        #expect(json["events"] != nil)
        json.removeValue(forKey: "events")
        let old = try JSONDecoder().decode(WhatIf.Assumptions.self, from: JSONSerialization.data(withJSONObject: json))
        #expect(old.events.isEmpty && old == WhatIf.Assumptions())
        let withEvents = WhatIf.Assumptions(events: [LifeEvent.templates[0]])
        let round = try JSONDecoder().decode(WhatIf.Assumptions.self, from: JSONEncoder().encode(withEvents))
        #expect(round == withEvents)
    }
}
