import Foundation
import Testing
@testable import FinanceDomain

@Suite("Learning routes")
struct LearningRouteTests {
    @Test func everyLinkInTheCatalogueHasANativeDestination() {
        let c = LearningCatalog.standard
        let links = c.lessons.compactMap { $0.practice?.to } + c.focusOptions.map(\.start.to) + c.explanations.values.compactMap { $0.tryIt?.to }
        #expect(links.count >= 20)
        for link in links { #expect(LearningRoute.parse(link) != nil, "\(link)") }
    }

    @Test func parsesEachKind() {
        #expect(LearningRoute.parse("/learn/lesson/pf-gross-vs-net") == .lesson("pf-gross-vs-net"))
        #expect(LearningRoute.parse("/challenges/portfolio") == .challenge(PortfolioChallenge.exerciseId))
        #expect(LearningRoute.parse("/simulations/banking?account=pf:card") == .banking(accountId: "pf:card"))
        #expect(LearningRoute.parse("/simulations/banking") == .banking(accountId: nil))
        #expect(LearningRoute.parse("/simulations/budget") == .budget)
        #expect(LearningRoute.parse("/challenges/unknown") == nil)
        #expect(LearningRoute.parse("/somewhere") == nil)
    }
}


@Suite("Decimal text for amount fields")
struct DecimalStringTests {
    @Test func matchesTypeScript() {
        #expect(MoneyMath.toDecimalString(Cents(0)) == "0.00")
        #expect(MoneyMath.toDecimalString(Cents(5)) == "0.05")
        #expect(MoneyMath.toDecimalString(Cents(125050)) == "1250.50")
        #expect(MoneyMath.toDecimalString(Cents(-1999)) == "-19.99")
        for cents in [0, 1, 99, 100, 123_456_78] { #expect(MoneyMath.parse(MoneyMath.toDecimalString(Cents(cents))) == Cents(cents)) }
    }
}
