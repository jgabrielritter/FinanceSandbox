import Foundation

/// Learning paths for the planning features: short lessons, each with one knowledge check, linked
/// to the calculators and scenarios that put the idea into practice.
///
/// These sit beside the TypeScript-generated `LearningCatalog` rather than inside it, so the
/// catalogue, its progress rules and the conformance vectors stay exactly as they were. Progress
/// on a path is derived from the records: a lesson counts once its check is answered correctly, a
/// tool once it has been used, a scenario once a run of it is finished.
///
/// Figures quoted in lessons are for the 2026 US tax year (IRS Rev. Proc. 2025-32) unless the text
/// says otherwise, and match `TaxRules.us2026`.
public enum PlanningPaths {
    public struct Check: Hashable, Sendable {
        public var question: String
        public var options: [String]
        public var correctIndex: Int
        public var explanation: String
    }

    public struct Lesson: Hashable, Sendable, Identifiable {
        public var id: String
        public var title: String
        public var minutes: Int
        public var paragraphs: [String]
        public var keyPoints: [String]
        public var check: Check
    }

    public enum Step: Hashable, Sendable {
        case lesson(Lesson)
        case tool(String)
        case scenario(String)

        public var id: String {
            switch self {
            case .lesson(let l): return "lesson:\(l.id)"
            case .tool(let t): return "tool:\(t)"
            case .scenario(let s): return "scenario:\(s)"
            }
        }
    }

    public struct Path: Hashable, Sendable, Identifiable {
        public var id: String
        public var title: String
        public var summary: String
        public var symbol: String
        public var steps: [Step]

        public var lessons: [Lesson] {
            steps.compactMap { if case .lesson(let l) = $0 { return l } else { return nil } }
        }
    }

    /// What the learner has done, as the path rules need it.
    public struct Record: Sendable {
        public var lessonsPassed: Set<String>
        public var toolsUsed: Set<String>
        public var scenariosCompleted: Set<String>
        public init(lessonsPassed: Set<String>, toolsUsed: Set<String>, scenariosCompleted: Set<String>) {
            self.lessonsPassed = lessonsPassed
            self.toolsUsed = toolsUsed
            self.scenariosCompleted = scenariosCompleted
        }
    }

    public struct Progress: Hashable, Sendable {
        public var done: Int
        public var total: Int
        /// The first step not yet done, if any.
        public var nextStepId: String?
        public var isComplete: Bool { done == total }
    }

    public static func isDone(_ step: Step, _ record: Record) -> Bool {
        switch step {
        case .lesson(let l): return record.lessonsPassed.contains(l.id)
        case .tool(let t): return record.toolsUsed.contains(t)
        case .scenario(let s): return record.scenariosCompleted.contains(s)
        }
    }

    public static func progress(_ path: Path, _ record: Record) -> Progress {
        let done = path.steps.filter { isDone($0, record) }.count
        return Progress(done: done, total: path.steps.count, nextStepId: path.steps.first { !isDone($0, record) }?.id)
    }

    public static func path(_ id: String) -> Path? { all.first { $0.id == id } }
    public static func lesson(_ id: String) -> Lesson? { all.lazy.flatMap(\.lessons).first { $0.id == id } }
    public static var allLessons: [Lesson] { all.flatMap(\.lessons) }

    /// Checks an answer. Only a correct answer completes a lesson.
    public static func isCorrect(lessonId: String, answer: Int) -> Bool {
        guard let lesson = lesson(lessonId) else { return false }
        return answer == lesson.check.correctIndex
    }

    // MARK: - Content

    public static let all: [Path] = [taxes, borrowing, growing, retirement, home]

    static let taxes = Path(
        id: "taxes", title: "Taxes basics",
        summary: "How a paycheck is taxed, why your top bracket isn’t your tax rate, and how investments are taxed.",
        symbol: "doc.text", steps: [
            .lesson(Lesson(
                id: "tax-brackets", title: "Brackets, marginal and effective rates", minutes: 4,
                paragraphs: [
                    "US federal income tax is progressive: income is split into slices, and each slice is taxed at its own rate. In 2026 a single filer pays 10% on the first $12,400 of taxable income, 12% on the next slice up to $50,400, 22% up to $105,700, and so on up to 37%.",
                    "Taxable income is what’s left after deductions. Most people take the standard deduction, which is $16,100 for a single filer in 2026 ($32,200 for a married couple filing jointly).",
                    "Your marginal rate is the rate on your last dollar. Your effective rate is your total tax divided by your income, and it is always lower, because the lower slices are taxed at lower rates. A raise that moves you into a higher bracket only taxes the dollars above the line at the higher rate.",
                ],
                keyPoints: ["Each slice of income has its own rate.", "Deductions come off before the brackets.", "Effective rate < marginal rate."],
                check: Check(question: "A raise moves part of your income into the 22% bracket. What happens?",
                             options: ["All of your income is now taxed at 22%", "Only the dollars above the bracket line are taxed at 22%", "You take home less than before the raise"],
                             correctIndex: 1,
                             explanation: "Only the slice inside the 22% bracket is taxed at 22%. Everything below keeps its lower rate, so a raise always increases take-home pay."))),
            .lesson(Lesson(
                id: "tax-payroll", title: "What comes out of a paycheck", minutes: 4,
                paragraphs: [
                    "Besides income tax, employees pay FICA: 6.2% Social Security on wages up to the wage base ($184,500 in 2026) and 1.45% Medicare on all wages, plus an extra 0.9% Medicare on wages above $200,000 for a single filer.",
                    "Traditional 401(k) contributions are taken out before income tax, so they lower your federal and most state income tax, but not FICA. Roth contributions are taken after tax; they don’t lower today’s tax, but qualified withdrawals in retirement are tax-free.",
                    "Health insurance premiums paid through a cafeteria (Section 125) plan come out before both income tax and FICA.",
                ],
                keyPoints: ["FICA is 7.65% up to the wage base.", "Traditional 401(k) lowers income tax, not FICA.", "Roth: tax now, tax-free later."],
                check: Check(question: "You put $100 more into a traditional 401(k). How does your paycheck change?",
                             options: ["It drops by exactly $100", "It drops by less than $100, because income tax goes down", "It doesn’t change"],
                             correctIndex: 1,
                             explanation: "The $100 comes out before income tax, so you owe less tax and your paycheck falls by $100 minus that saving. FICA is still charged on it."))),
            .tool("paycheck"),
            .lesson(Lesson(
                id: "tax-capital-gains", title: "How investments are taxed", minutes: 3,
                paragraphs: [
                    "When you sell an investment for more than you paid, the profit is a capital gain. Held one year or less, it is short-term and taxed like wages. Held longer, it is long-term and taxed at 0%, 15% or 20%.",
                    "In 2026 a single filer pays 0% on long-term gains while taxable income stays under $49,450, and 20% only above $545,500. The long-term rate depends on your total taxable income, with gains stacked on top of your other income.",
                    "Gains inside a 401(k) or IRA aren’t taxed when you sell; traditional accounts are taxed on withdrawal and Roth accounts generally aren’t.",
                ],
                keyPoints: ["Hold over a year for long-term rates.", "Long-term rates: 0%, 15%, 20%.", "Retirement accounts defer or avoid the tax."],
                check: Check(question: "You sell a fund after 8 months at a profit, in a regular brokerage account. How is the gain taxed?",
                             options: ["At the long-term rate", "Like ordinary income", "It isn’t taxed"],
                             correctIndex: 1,
                             explanation: "Eight months is one year or less, so it is a short-term gain, taxed at your ordinary income rates."))),
            .scenario("first-job"),
        ])

    static let borrowing = Path(
        id: "borrowing", title: "Borrowing and paying off debt",
        summary: "How loan payments split between interest and principal, and the fastest ways out of debt.",
        symbol: "creditcard", steps: [
            .lesson(Lesson(
                id: "debt-amortization", title: "How a loan payment works", minutes: 4,
                paragraphs: [
                    "A fixed-rate loan has a level payment: the same amount each month. Each payment first covers the interest that built up on the balance that month; the rest pays down principal.",
                    "Early on the balance is large, so most of the payment is interest. As the balance falls, more of each payment goes to principal. That schedule is called amortization.",
                    "Paying extra toward principal shortens the loan and cuts total interest, because every later month’s interest is charged on a smaller balance.",
                ],
                keyPoints: ["Interest is charged on the remaining balance.", "Early payments are mostly interest.", "Extra principal saves interest."],
                check: Check(question: "Why does an extra $100 payment early in a loan save more than the same payment near the end?",
                             options: ["Lenders give a bonus for early payments", "It removes balance that would have been charged interest for many more months", "It doesn’t; the saving is the same"],
                             correctIndex: 1,
                             explanation: "Interest is charged on the balance every month. Removing $100 early avoids interest on it for every remaining month."))),
            .tool("loan"),
            .lesson(Lesson(
                id: "debt-strategies", title: "Snowball or avalanche", minutes: 3,
                paragraphs: [
                    "With several debts, pay every minimum, then put any extra money toward one target debt. When it’s gone, roll its whole payment onto the next one.",
                    "The avalanche method targets the highest interest rate first. It always costs the least interest. The snowball method targets the smallest balance first; you pay somewhat more interest, but clear whole debts sooner, which keeps some people going.",
                    "Either way, the biggest lever is the size of the extra payment.",
                ],
                keyPoints: ["Pay all minimums, then target one debt.", "Avalanche: highest rate first, least interest.", "Snowball: smallest balance first, quick wins."],
                check: Check(question: "Which method pays the least total interest?",
                             options: ["Snowball (smallest balance first)", "Avalanche (highest rate first)", "Paying only the minimums"],
                             correctIndex: 1,
                             explanation: "Avalanche sends extra money to the debt that costs the most per dollar, so total interest is lowest."))),
            .tool("debtPayoff"),
            .scenario("paying-off-debt"),
            .scenario("buying-car"),
        ])

    static let growing = Path(
        id: "growing", title: "Growing your money",
        summary: "Compound growth, the cost of inflation, and setting a savings goal you can reach.",
        symbol: "chart.line.uptrend.xyaxis", steps: [
            .lesson(Lesson(
                id: "grow-compound", title: "Compound growth", minutes: 3,
                paragraphs: [
                    "Compounding means earning returns on earlier returns. $1,000 growing 6% a year becomes $1,060 after one year, then $1,123.60, because the second year’s 6% is also earned on the first year’s $60.",
                    "Over long periods, time matters more than almost anything else: money saved in your twenties has decades longer to compound than money saved in your forties.",
                    "Investment returns are not guaranteed. A projection with a fixed rate shows what happens if that rate holds; real markets go up and down along the way.",
                ],
                keyPoints: ["Returns earn returns.", "Starting early is the biggest advantage.", "Projections assume a rate; markets vary."],
                check: Check(question: "Two people invest the same monthly amount at the same return. One starts 10 years earlier and stops at the same age. Who likely ends with more?",
                             options: ["The one who started earlier", "The one who started later", "They end the same"],
                             correctIndex: 0,
                             explanation: "The earlier saver contributed for longer and each dollar had more years to compound."))),
            .tool("compound"),
            .lesson(Lesson(
                id: "grow-inflation", title: "Inflation and real returns", minutes: 3,
                paragraphs: [
                    "Inflation is the general rise in prices. At 3% a year, something that costs $100 today costs about $134 in ten years.",
                    "A real return is your return after inflation. Cash earning 1% while prices rise 3% loses about 2% of its buying power each year, even though the balance goes up.",
                    "That’s why long-term goals are best planned in today’s dollars, with growth assumptions that are realistic after inflation.",
                ],
                keyPoints: ["Inflation erodes buying power.", "Real return ≈ return − inflation.", "Plan long goals in today’s dollars."],
                check: Check(question: "Your savings earn 2% while inflation is 3%. What happens to your buying power?",
                             options: ["It grows by 2% a year", "It shrinks by about 1% a year", "It stays the same"],
                             correctIndex: 1,
                             explanation: "Prices rise faster than the balance, so each year the money buys about 1% less."))),
            .tool("inflation"),
            .tool("savingsGoal"),
            .scenario("market-downturn"),
        ])

    static let retirement = Path(
        id: "retirement", title: "Planning for retirement",
        summary: "Employer matches, how much is enough, and what financial independence means.",
        symbol: "beach.umbrella", steps: [
            .lesson(Lesson(
                id: "retire-match", title: "The employer match", minutes: 3,
                paragraphs: [
                    "Many employers add money to your 401(k) when you contribute, for example 50% of what you put in, up to 6% of pay. Contributing 6% of a $52,000 salary ($3,120) brings an extra $1,560 a year.",
                    "That is an immediate 50% return on the matched dollars, before any investment growth, which is why getting the full match is usually the first savings priority after a small emergency fund.",
                    "Matches can come with a vesting schedule: you may need to stay a number of years before the employer’s money is fully yours.",
                ],
                keyPoints: ["A match is extra pay for saving.", "Contribute at least enough for the full match.", "Check the vesting schedule."],
                check: Check(question: "Your employer matches 50% up to 6% of pay. You contribute 3%. What do you miss out on?",
                             options: ["Nothing", "Matching money on the other 3% of pay", "Your whole match"],
                             correctIndex: 1,
                             explanation: "At 3% you get a match on 3% of pay. Contributing 6% would double the match."))),
            .tool("retirement"),
            .lesson(Lesson(
                id: "retire-enough", title: "How much is enough?", minutes: 4,
                paragraphs: [
                    "A common starting point is the 4% guideline: in historical US market data, withdrawing about 4% of a balanced portfolio in the first year, then adjusting for inflation, usually lasted 30 years. It is a rule of thumb, not a guarantee.",
                    "Turned around, it suggests a target of about 25 times the yearly spending your portfolio must cover. Spending $40,000 a year beyond Social Security points to about $1,000,000.",
                    "Financial independence means investments can cover your spending, so work becomes optional. Lowering spending helps twice: you save more, and you need less.",
                ],
                keyPoints: ["About 25× yearly spending as a rough target.", "4% is a guideline from history, not a promise.", "Lower spending shrinks the target."],
                check: Check(question: "Using the 25× rule of thumb, roughly what portfolio covers $30,000 a year of spending?",
                             options: ["$300,000", "$750,000", "$1,500,000"],
                             correctIndex: 1,
                             explanation: "25 × $30,000 = $750,000."))),
            .scenario("retirement-planning"),
            .scenario("financial-independence"),
        ])

    static let home = Path(
        id: "home", title: "Buying a home",
        summary: "What a mortgage really costs: down payment, PMI, closing costs and the full monthly payment.",
        symbol: "house", steps: [
            .lesson(Lesson(
                id: "home-mortgage", title: "The full cost of a mortgage", minutes: 4,
                paragraphs: [
                    "A mortgage payment is more than principal and interest. Most lenders also collect property tax and homeowners insurance each month, and some loans add private mortgage insurance (PMI).",
                    "On a conventional loan, PMI is usually charged when you put down less than 20% of the price. It ends automatically once the balance reaches 78% of the original value, and you can usually ask to cancel it at 80%.",
                    "Closing costs, often a few percent of the price, are due at signing on top of the down payment, so the cash you need is more than the down payment alone.",
                ],
                keyPoints: ["Payment = principal, interest, tax, insurance, maybe PMI.", "Under 20% down usually means PMI.", "Budget for closing costs too."],
                check: Check(question: "You put 10% down on a conventional loan. What usually applies?",
                             options: ["No extra cost", "Private mortgage insurance until the loan reaches about 78% of the home’s original value", "A higher interest rate for the whole loan, by law"],
                             correctIndex: 1,
                             explanation: "Less than 20% down usually means PMI, which ends automatically once the balance reaches 78% of the original value."))),
            .tool("mortgage"),
            .scenario("buying-home"),
            .scenario("first-apartment"),
        ])
}
