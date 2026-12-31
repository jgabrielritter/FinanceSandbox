import Foundation

/// The bundled scenario library. Content lives here (not in views) so it is versioned with the
/// engine, tested on Linux and replayed exactly from a saved run. Every amount is illustrative and
/// stated in the scenario; none is market data.
public enum ScenarioLibrary {
    typealias E = ScenarioEngine.Effect
    typealias O = ScenarioEngine.Option
    typealias S = ScenarioEngine.Step
    typealias C = ScenarioEngine.Criterion
    typealias X = ScenarioEngine.Expense

    public static let all: [ScenarioEngine.Definition] = [
        firstJob, firstApartment, buyingCar, marketDownturn, unexpectedExpense,
        payingOffDebt, buyingHome, retirementPlanning, startingBusiness, financialIndependence,
    ]

    public static func definition(_ id: String) -> ScenarioEngine.Definition? { all.first { $0.id == id } }

    // A. First Job
    static let firstJob = ScenarioEngine.Definition(
        id: "first-job", title: "First Job", summary: "Your first salaried offer: $52,000 a year. Set up your paycheck, budget and retirement plan, then live with it for a year.",
        difficulty: .beginner, teaches: ["Salary", "Payroll", "Benefits", "Taxes", "Budgeting", "Savings", "Retirement contributions"],
        objectives: ["Keep every bill paid for a year", "Build at least one month of spending in savings", "Start retirement savings"],
        assumptions: .init(investmentReturnBps: 600, savingsApyBps: 350),
        start: .init(cash: 120_000, expenses: [X(id: "rent", name: "Rent (shared)", monthly: 95_000), X(id: "food", name: "Groceries", monthly: 40_000),
                                                X(id: "transport", name: "Transit", monthly: 10_000), X(id: "phone", name: "Phone", monthly: 5_000)]),
        steps: [
            S(id: "retirement", title: "Your benefits form", event: "HR asks how much of your $52,000 salary to put in the 401(k). The company matches 50% of what you contribute, up to 6% of pay.",
              prompt: "How much will you contribute before tax?",
              options: [
                O(id: "none", label: "Nothing for now", detail: "Largest paycheck today",
                  effects: [.salary(gross: 5_200_000, pretaxRetirementBps: 0, matchRateBps: 5_000, matchCapBps: 600)],
                  explanation: "Your take-home is highest, but you leave the employer match unclaimed: that’s part of your pay you don’t collect."),
                O(id: "match", label: "6% to get the full match", detail: "The employer adds 3% of pay",
                  effects: [.salary(gross: 5_200_000, pretaxRetirementBps: 600, matchRateBps: 5_000, matchCapBps: 600)],
                  explanation: "Pre-tax contributions lower your income tax, so take-home falls by less than you save. The match adds 50 cents for every dollar."),
                O(id: "high", label: "12%", detail: "Save aggressively",
                  effects: [.salary(gross: 5_200_000, pretaxRetirementBps: 1_200, matchRateBps: 5_000, matchCapBps: 600)],
                  explanation: "You save a lot early, giving compound growth decades to work. Check that the smaller paycheck still covers your bills."),
              ]),
            S(id: "budget", title: "Your first budget", event: "Your first paycheck arrives. Fun spending is tempting.",
              prompt: "How will you plan each month?",
              options: [
                O(id: "spend", label: "Spend freely ($600 fun)", detail: "No savings plan",
                  effects: [.setExpense(X(id: "fun", name: "Eating out and fun", monthly: 60_000))],
                  explanation: "Without a plan, money tends to disappear. Variable expenses are the easiest to let creep up."),
                O(id: "balanced", label: "Balanced ($250 fun, $400 to savings)", detail: "Pay yourself first",
                  effects: [.setExpense(X(id: "fun", name: "Eating out and fun", monthly: 25_000)), .monthlySavingsTransfer(40_000)],
                  explanation: "Moving savings out right after payday (pay yourself first) makes saving the default instead of whatever is left."),
                O(id: "frugal", label: "Frugal ($100 fun, $700 to savings)", detail: "Maximum savings",
                  effects: [.setExpense(X(id: "fun", name: "Eating out and fun", monthly: 10_000)), .monthlySavingsTransfer(70_000)],
                  explanation: "A high savings rate builds security fast. A budget you can keep up matters more than a perfect one."),
              ]),
            S(id: "year", title: "A year later", event: "Twelve months pass on your plan.", eventEffects: [.advance(months: 12)],
              prompt: "Your manager offers a $500 bonus or an extra week of paid training. What do you do with the bonus option?",
              options: [
                O(id: "save", label: "Take the bonus and save it", detail: "+$500 to savings", effects: [.cash(50_000), .toSavings(50_000)],
                  explanation: "Windfalls are a painless way to build savings because you weren’t counting on them."),
                O(id: "spend", label: "Take the bonus and spend it", detail: "+$500 spent", effects: [],
                  explanation: "Enjoying some of a windfall is fine; just notice it didn’t change your financial position."),
              ]),
        ],
        criteria: [
            C(id: "bills", label: "Every bill paid", measure: .noShortfalls, explanation: "Cash flow has to cover spending each month."),
            C(id: "cushion", label: "One month of spending saved", measure: .emergencyMonthsAtLeast(1), explanation: "A starter emergency fund covers small surprises."),
            C(id: "retire", label: "Retirement savings started", measure: .retirementAtLeast(100_000), explanation: "Even small early contributions grow for decades."),
        ],
        relatedLessonIds: [], relatedTools: ["paycheck", "budget", "retirement"], symbol: "briefcase")

    // B. First Apartment
    static let firstApartment = ScenarioEngine.Definition(
        id: "first-apartment", title: "First Apartment", summary: "You take home $3,400 a month and have $4,000 saved. Choose an apartment you can afford and keep an emergency fund.",
        difficulty: .beginner, teaches: ["Rent affordability", "Security deposits", "Utilities", "Insurance", "Recurring expenses", "Emergency savings"],
        objectives: ["Cover move-in costs without debt", "Keep at least two months of spending saved after six months", "Stay cash-flow positive"],
        assumptions: .init(),
        start: .init(cash: 400_000, monthlyTakeHome: 340_000, expenses: [X(id: "food", name: "Groceries", monthly: 45_000), X(id: "transport", name: "Transport", monthly: 20_000), X(id: "phone", name: "Phone", monthly: 5_000)]),
        steps: [
            S(id: "unit", title: "Choose an apartment", event: "Landlords ask for first month’s rent plus a security deposit equal to one month.",
              prompt: "Which apartment do you sign for?",
              options: [
                O(id: "luxury", label: "Downtown studio, $1,700", detail: "50% of take-home",
                  effects: [.cash(-340_000), .setExpense(X(id: "rent", name: "Rent", monthly: 170_000))],
                  explanation: "A common guideline is rent at or under 30% of gross income. At half of take-home, any surprise strains your budget."),
                O(id: "middle", label: "One-bedroom, $1,150", detail: "About 34% of take-home",
                  effects: [.cash(-230_000), .setExpense(X(id: "rent", name: "Rent", monthly: 115_000))],
                  explanation: "Close to the 30% guideline, leaving room for utilities, insurance and saving."),
                O(id: "roommate", label: "Room with a roommate, $800", detail: "About 24% of take-home",
                  effects: [.cash(-160_000), .setExpense(X(id: "rent", name: "Rent", monthly: 80_000))],
                  explanation: "Lower housing cost is the biggest lever on your budget; you trade privacy for savings capacity."),
              ]),
            S(id: "extras", title: "Utilities and insurance", event: "Utilities average $150 a month. Renters insurance costs $18 a month.",
              prompt: "Do you buy renters insurance?",
              options: [
                O(id: "insure", label: "Yes, $18 a month", detail: "Covers belongings and liability",
                  effects: [.setExpense(X(id: "utilities", name: "Utilities", monthly: 15_000)), .setExpense(X(id: "insurance", name: "Renters insurance", monthly: 1_800)), .monthlySavingsTransfer(30_000)],
                  explanation: "Insurance swaps a small certain cost for protection against a large uncertain one."),
                O(id: "skip", label: "Skip it", detail: "Save $18 a month",
                  effects: [.setExpense(X(id: "utilities", name: "Utilities", monthly: 15_000)), .monthlySavingsTransfer(30_000)],
                  explanation: "You save a little each month but carry the full risk of theft or damage yourself."),
              ]),
            S(id: "leak", title: "Six months in", event: "Six months pass. Then a pipe leak ruins $1,200 of your belongings.",
              eventEffects: [.advance(months: 6)],
              prompt: "How do you replace them?",
              options: [
                O(id: "claim", label: "Claim on insurance if you have it, otherwise pay", detail: "$120 deductible if insured; $1,200 if not",
                  effects: [.insuredLoss(insuranceExpenseId: "insurance", loss: 120_000, deductible: 12_000)],
                  explanation: "With renters insurance you pay the deductible (about $120 here). Without it, the full cost comes from your savings."),
                O(id: "card", label: "Put it on a credit card", detail: "22.99% APR",
                  effects: [.cardBalance(id: "card", name: "Credit card", balance: 120_000, aprBps: 2_299, minimum: 3_500), .advance(months: 1)],
                  explanation: "Borrowing for emergencies is expensive; that’s what an emergency fund is for."),
              ]),
        ],
        criteria: [
            C(id: "bills", label: "Every bill paid", measure: .noShortfalls, explanation: "Rent and bills must fit your take-home pay."),
            C(id: "cushion", label: "Two months of spending saved", measure: .emergencyMonthsAtLeast(2), explanation: "Renters especially need a cushion for moves and surprises."),
            C(id: "flow", label: "Positive monthly cash flow", measure: .monthlyCashFlowAtLeast(1), explanation: "Money left over each month is your savings capacity."),
        ],
        relatedLessonIds: [], relatedTools: ["budget", "savingsGoal"], symbol: "building.2")

    // C. Buying a Car
    static let buyingCar = ScenarioEngine.Definition(
        id: "buying-car", title: "Buying a Car", summary: "You need a car for a new commute. Compare used and new, cash and financing, and see the total cost of ownership over two years.",
        difficulty: .intermediate, teaches: ["Financing", "Down payments", "Interest rates", "Insurance", "Maintenance", "Total ownership costs"],
        objectives: ["Keep at least $3,000 in cash and savings", "Pay under $2,000 in interest over two years", "Stay cash-flow positive"],
        assumptions: .init(),
        start: .init(cash: 300_000, savings: 600_000, monthlyTakeHome: 420_000,
                     expenses: [X(id: "rent", name: "Rent", monthly: 140_000), X(id: "food", name: "Groceries", monthly: 50_000), X(id: "other", name: "Other living costs", monthly: 60_000)]),
        steps: [
            S(id: "car", title: "Pick a car", prompt: "Which car do you buy?",
              options: [
                O(id: "new", label: "New sedan, $32,000, $2,000 down, 6 years at 7.5%", detail: "Lowest maintenance, highest price",
                  effects: [.cash(-200_000), .loan(id: "auto", name: "Auto loan", principal: 3_000_000, aprBps: 750, termMonths: 72),
                            .asset(.init(id: "car", name: "New sedan", value: 3_200_000, annualChangeBps: -1_500)),
                            .setExpense(X(id: "insurance", name: "Car insurance", monthly: 17_000)), .setExpense(X(id: "maintenance", name: "Maintenance", monthly: 4_000))],
                  explanation: "Longer loans lower the payment but raise total interest, and a new car loses value fastest in its first years."),
                O(id: "used", label: "Used compact, $16,000, $4,000 down, 4 years at 8.5%", detail: "Balanced",
                  effects: [.cash(-300_000), .toSavings(-100_000), .cash(-100_000),
                            .loan(id: "auto", name: "Auto loan", principal: 1_200_000, aprBps: 850, termMonths: 48),
                            .asset(.init(id: "car", name: "Used compact", value: 1_600_000, annualChangeBps: -1_000)),
                            .setExpense(X(id: "insurance", name: "Car insurance", monthly: 12_000)), .setExpense(X(id: "maintenance", name: "Maintenance", monthly: 8_000))],
                  explanation: "A smaller loan over a shorter term means far less interest, at the cost of some extra maintenance."),
                O(id: "cash", label: "Older car, $7,000 cash", detail: "No loan",
                  effects: [.cash(-300_000), .toSavings(-400_000), .cash(-400_000),
                            .asset(.init(id: "car", name: "Older hatchback", value: 700_000, annualChangeBps: -800)),
                            .setExpense(X(id: "insurance", name: "Car insurance", monthly: 9_000)), .setExpense(X(id: "maintenance", name: "Maintenance", monthly: 15_000))],
                  explanation: "Paying cash avoids interest entirely but drains savings and an older car costs more to keep running."),
              ]),
            S(id: "repair", title: "Eighteen months later", event: "A year and a half passes. Then the car needs an $1,100 repair.",
              eventEffects: [.advance(months: 18), .cash(-110_000)],
              prompt: "Your payment is due again. Do you add an extra $100 a month to the loan?",
              options: [
                O(id: "extra", label: "Pay $100 extra", detail: "Applied to principal", effects: [.extraDebtPayment(10_000), .advance(months: 6)],
                  explanation: "Extra principal payments cut the balance that interest is charged on."),
                O(id: "minimum", label: "Keep the minimum", detail: "Keep cash free", effects: [.advance(months: 6)],
                  explanation: "Keeping cash flexible is reasonable when your emergency fund is thin."),
              ]),
        ],
        criteria: [
            C(id: "cushion", label: "$3,000 in cash and savings", measure: .cashAndSavingsAtLeast(300_000), explanation: "A car shouldn’t wipe out your safety net."),
            C(id: "interest", label: "Under $2,000 interest", measure: .interestAtMost(200_000), explanation: "Borrowing cost is part of what a car really costs."),
            C(id: "flow", label: "Positive monthly cash flow", measure: .monthlyCashFlowAtLeast(1), explanation: "Payment, insurance and upkeep must fit the budget."),
        ],
        relatedLessonIds: [], relatedTools: ["loan"], symbol: "car")

    // D. Market Downturn
    static let marketDownturn = ScenarioEngine.Definition(
        id: "market-downturn", title: "Market Downturn", summary: "Your $40,000 diversified portfolio falls 30% in a few months (an illustrative decline, not a specific historical crash). What do you do?",
        difficulty: .intermediate, teaches: ["Volatility", "Portfolio risk", "Diversification", "Market behavior", "Time horizons", "Emotional decisions"],
        objectives: ["End with investments worth at least $40,000", "Keep an emergency fund so you never have to sell", "Keep investing through the decline"],
        assumptions: .init(investmentReturnBps: 0, savingsApyBps: 300),
        start: .init(cash: 200_000, savings: 900_000, investments: 4_000_000, monthlyTakeHome: 450_000, monthlyInvesting: 50_000,
                     expenses: [X(id: "living", name: "Living costs", monthly: 330_000)]),
        steps: [
            S(id: "drop", title: "The decline", event: "Over four months your portfolio falls 30%. Headlines are alarming.",
              eventEffects: [.advance(months: 4), .marketMove(bps: -3_000)],
              prompt: "What do you do with your investments?",
              options: [
                O(id: "sell", label: "Sell everything to stop the losses", detail: "Move to cash", effects: [.sellInvestments(bps: 10_000), .monthlyInvesting(.zero)],
                  explanation: "Selling turns a paper loss into a realized one. Missing the recovery is how many investors lose the most."),
                O(id: "hold", label: "Hold and keep investing $500 a month", detail: "Stay the course", effects: [],
                  explanation: "Regular investing buys more shares when prices are low (dollar-cost averaging)."),
                O(id: "more", label: "Invest $3,000 of savings now", detail: "Buy while prices are low", effects: [.toSavings(-300_000), .invest(300_000)],
                  explanation: "Buying more in a decline can pay off, but only with money you won’t need soon. Your emergency fund still matters."),
              ]),
            S(id: "recovery", title: "Two years later", event: "In this illustrative scenario, prices recover 45% from the low over the next two years.",
              eventEffects: [.advance(months: 24), .marketMove(bps: 4_500)],
              prompt: "Looking back, what will you do next time?",
              options: [
                O(id: "plan", label: "Write an investment plan now", detail: "Decide rules before the next drop", effects: [],
                  explanation: "Deciding your allocation and rules in calm times makes it easier to follow them in a panic."),
                O(id: "nothing", label: "Nothing changes", detail: "", effects: [],
                  explanation: "Every market cycle is different; the lesson is that time horizon and diversification matter more than timing."),
              ]),
        ],
        criteria: [
            C(id: "recovered", label: "Investments at least $40,000", measure: .investmentsAtLeast(4_000_000), explanation: "Staying invested lets you take part in recoveries."),
            C(id: "bills", label: "Never short of cash", measure: .noShortfalls, explanation: "An emergency fund means you never have to sell at a low."),
            C(id: "cushion", label: "Two months of spending saved", measure: .emergencyMonthsAtLeast(2), explanation: "Keep short-term money out of the market."),
        ],
        relatedLessonIds: [], relatedTools: ["investmentReturn", "compound"], symbol: "chart.line.downtrend.xyaxis")

    // E. Unexpected Expense
    static let unexpectedExpense = ScenarioEngine.Definition(
        id: "unexpected-expense", title: "Unexpected Expense", summary: "A $2,800 emergency dental bill arrives. See how your emergency fund, cash flow and borrowing choices play out over a year.",
        difficulty: .beginner, teaches: ["Emergency funds", "Cash flow", "Savings", "Debt", "Financial resilience"],
        objectives: ["Pay no more than $150 in interest", "End the year with debt under $500", "Never miss a bill"],
        assumptions: .init(),
        start: .init(cash: 80_000, savings: 200_000, monthlyTakeHome: 330_000,
                     expenses: [X(id: "rent", name: "Rent", monthly: 120_000), X(id: "food", name: "Groceries", monthly: 45_000), X(id: "other", name: "Other living costs", monthly: 105_000)]),
        steps: [
            S(id: "bill", title: "The bill", event: "The dentist needs $2,800 within 30 days. You have $800 in checking and $2,000 in savings.",
              prompt: "How do you pay?",
              options: [
                O(id: "savings", label: "Savings plus $800 from checking", detail: "No debt", effects: [.toSavings(-200_000), .cash(-280_000)],
                  explanation: "This is exactly what an emergency fund is for. Now rebuild it."),
                O(id: "card", label: "Credit card at 24.99%", detail: "Keep savings untouched", effects: [.cardBalance(id: "card", name: "Credit card", balance: 280_000, aprBps: 2_499, minimum: 8_400)],
                  explanation: "Keeping savings feels safe, but card interest costs far more than savings earn."),
                O(id: "plan", label: "Dentist’s 12-month plan at 0%", detail: "$234 a month", effects: [.loan(id: "plan", name: "Payment plan", principal: 280_000, aprBps: 0, termMonths: 12)],
                  explanation: "A true 0% plan costs nothing extra if every payment is on time. Read the terms: some charge deferred interest if you miss one."),
              ]),
            S(id: "rebuild", title: "Rebuild", prompt: "How much do you set aside each month for the next year?",
              options: [
                O(id: "300", label: "$300 a month", detail: "", effects: [.monthlySavingsTransfer(30_000), .advance(months: 12)],
                  explanation: "Steady saving rebuilds resilience; automation makes it stick."),
                O(id: "debt", label: "$300 extra toward any debt", detail: "", effects: [.extraDebtPayment(30_000), .advance(months: 12)],
                  explanation: "Paying high-interest debt is a guaranteed return equal to its rate."),
                O(id: "none", label: "Nothing extra", detail: "", effects: [.advance(months: 12)],
                  explanation: "Without a plan, the next surprise lands on a credit card."),
              ]),
        ],
        criteria: [
            C(id: "interest", label: "Interest under $150", measure: .interestAtMost(15_000), explanation: "Avoid paying for emergencies twice."),
            C(id: "debt", label: "Debt under $500", measure: .debtAtMost(50_000), explanation: "Clear emergency borrowing quickly."),
            C(id: "bills", label: "No missed bills", measure: .noShortfalls, explanation: "Cash flow must survive the shock."),
        ],
        relatedLessonIds: [], relatedTools: ["savingsGoal", "debtPayoff"], symbol: "cross.case")

    // F. Paying Off Debt
    static let payingOffDebt = ScenarioEngine.Definition(
        id: "paying-off-debt", title: "Paying Off Debt", summary: "Three debts, $350 a month to spare. Choose a strategy and watch two years of payments.",
        difficulty: .intermediate, teaches: ["Interest", "Minimum payments", "Debt snowball", "Debt avalanche", "Repayment schedules"],
        objectives: ["Cut total debt below $8,000 in two years", "Keep interest under $2,600", "Never miss a payment"],
        assumptions: .init(),
        start: .init(cash: 150_000, savings: 200_000, monthlyTakeHome: 400_000,
                     expenses: [X(id: "rent", name: "Rent", monthly: 140_000), X(id: "living", name: "Living costs", monthly: 120_000)],
                     debts: [DebtPayoff.Debt(id: "store", name: "Store card", balance: 90_000, aprBps: 2_699, minimumPayment: 3_500),
                             DebtPayoff.Debt(id: "visa", name: "Visa card", balance: 520_000, aprBps: 2_199, minimumPayment: 13_000),
                             DebtPayoff.Debt(id: "personal", name: "Personal loan", balance: 900_000, aprBps: 1_100, minimumPayment: 29_500)]),
        steps: [
            S(id: "strategy", title: "Choose a strategy", event: "Your minimums total $460. You can afford $350 more each month.",
              prompt: "Where does the extra $350 go?",
              options: [
                O(id: "minimum", label: "Nowhere: pay minimums only", detail: "", effects: [.extraDebtPayment(.zero), .monthlySavingsTransfer(35_000)],
                  explanation: "Minimum payments keep you current but most of each payment on cards goes to interest."),
                O(id: "snowball", label: "Snowball: smallest balance first", detail: "", effects: [.debtStrategy(.snowball), .extraDebtPayment(35_000)],
                  explanation: "Clearing the store card fast gives a motivating early win; each paid-off minimum rolls to the next debt."),
                O(id: "avalanche", label: "Avalanche: highest rate first", detail: "", effects: [.debtStrategy(.avalanche), .extraDebtPayment(35_000)],
                  explanation: "Paying the highest rate first minimizes total interest. Here the highest rate is also the smallest balance, so both agree at first."),
              ]),
            S(id: "year", title: "A year in", event: "Twelve months pass.", eventEffects: [.advance(months: 12)],
              prompt: "You get a $1,500 tax refund. What do you do?",
              options: [
                O(id: "debt", label: "Put it toward the Visa card", detail: "Any amount the card no longer owes stays in cash", effects: [.cash(150_000), .payDebt(id: "visa", amount: 150_000), .advance(months: 12)],
                  explanation: "A lump sum on a 22% balance is like earning 22% on it, guaranteed."),
                O(id: "save", label: "Save it", detail: "", effects: [.cash(150_000), .toSavings(150_000), .advance(months: 12)],
                  explanation: "Savings protect you from new debt; with a thin emergency fund this is reasonable."),
              ]),
        ],
        criteria: [
            C(id: "debt", label: "Debt below $8,000", measure: .debtAtMost(800_000), explanation: "Steady extra payments shrink balances quickly."),
            C(id: "interest", label: "Interest under $2,600", measure: .interestAtMost(260_000), explanation: "Strategy order changes total interest."),
            C(id: "bills", label: "No missed payments", measure: .noShortfalls, explanation: "Late payments add fees and penalty rates."),
        ],
        relatedLessonIds: [], relatedTools: ["debtPayoff", "loan"], symbol: "creditcard.and.123")

    // G. Buying a Home
    static let buyingHome = ScenarioEngine.Definition(
        id: "buying-home", title: "Buying a Home", summary: "You have $70,000 saved and take home $7,200 a month. Choose a home, a down payment and a loan, then live there for three years.",
        difficulty: .advanced, teaches: ["Mortgage affordability", "Down payments", "Interest rates", "Closing costs", "Property taxes", "Insurance", "Maintenance"],
        objectives: ["Keep three months of spending saved", "Never miss a payment", "Grow net worth above $80,000"],
        assumptions: .init(investmentReturnBps: 600, savingsApyBps: 350),
        start: .init(cash: 500_000, savings: 6_500_000, monthlyTakeHome: 720_000, expenses: [X(id: "rent", name: "Rent", monthly: 200_000), X(id: "living", name: "Living costs", monthly: 250_000)]),
        steps: [
            S(id: "home", title: "Choose a home", event: "Closing costs are about 3% of the price. Property tax is about 1.1% a year. Mortgage rates in this scenario are 6.5% for 30 years.",
              prompt: "Which home and down payment?",
              options: [
                O(id: "stretch", label: "$450,000, 10% down", detail: "Pays PMI; thin cushion",
                  effects: [.removeExpense("rent"), .toSavings(-6_000_000), .cash(-4_500_000), .cash(-1_350_000),
                            .loan(id: "mortgage", name: "Mortgage", principal: 40_500_000, aprBps: 650, termMonths: 360),
                            .asset(.init(id: "home", name: "Home", value: 45_000_000, annualChangeBps: 300)),
                            .setExpense(X(id: "tax", name: "Property tax", monthly: 41_250)), .setExpense(X(id: "ins", name: "Homeowners insurance", monthly: 15_000)),
                            .setExpense(X(id: "pmi", name: "PMI", monthly: 16_900)), .setExpense(X(id: "upkeep", name: "Maintenance (1% a year)", monthly: 37_500))],
                  explanation: "A bigger home with less down means PMI, a larger payment and little left in savings for repairs."),
                O(id: "balanced", label: "$320,000, 15% down", detail: "Keeps reserves",
                  effects: [.removeExpense("rent"), .toSavings(-5_000_000), .cash(-4_800_000), .cash(-960_000),
                            .loan(id: "mortgage", name: "Mortgage", principal: 27_200_000, aprBps: 650, termMonths: 360),
                            .asset(.init(id: "home", name: "Home", value: 32_000_000, annualChangeBps: 300)),
                            .setExpense(X(id: "tax", name: "Property tax", monthly: 29_300)), .setExpense(X(id: "ins", name: "Homeowners insurance", monthly: 12_000)),
                            .setExpense(X(id: "pmi", name: "PMI", monthly: 11_300)), .setExpense(X(id: "upkeep", name: "Maintenance (1% a year)", monthly: 26_700))],
                  explanation: "A price well within your income keeps the payment manageable and leaves an emergency fund intact."),
                O(id: "rent", label: "Keep renting and invest $1,000 a month", detail: "No purchase",
                  effects: [.toSavings(-4_000_000), .invest(4_000_000), .monthlyInvesting(100_000)],
                  explanation: "Renting isn’t throwing money away: you avoid property tax, maintenance and closing costs and can invest the difference."),
              ]),
            S(id: "roof", title: "Three years later", event: "Three years pass. Then the water heater and part of the roof need $6,500 of work.",
              eventEffects: [.advance(months: 36), .cash(-650_000)],
              prompt: "After the repair, do you pay extra on the mortgage?",
              options: [
                O(id: "extra", label: "$200 a month extra principal", detail: "", effects: [.extraDebtPayment(20_000), .advance(months: 1)],
                  explanation: "Extra principal early in a mortgage saves the most interest."),
                O(id: "save", label: "Rebuild savings instead", detail: "", effects: [.monthlySavingsTransfer(30_000), .advance(months: 1)],
                  explanation: "Homeowners need bigger reserves; repairs are your responsibility now."),
              ]),
        ],
        criteria: [
            C(id: "cushion", label: "Three months of spending saved", measure: .emergencyMonthsAtLeast(3), explanation: "Repairs and job changes need reserves."),
            C(id: "bills", label: "No missed payments", measure: .noShortfalls, explanation: "Missing a mortgage payment risks the home."),
            C(id: "worth", label: "Net worth above $80,000", measure: .netWorthAtLeast(8_000_000), explanation: "Equity, savings and investments together."),
        ],
        relatedLessonIds: [], relatedTools: ["mortgage"], symbol: "house")

    // H. Retirement Planning
    static let retirementPlanning = ScenarioEngine.Definition(
        id: "retirement-planning", title: "Retirement Planning", summary: "At 30 with $15,000 saved, choose how much to contribute and see ten years of compound growth at an assumed 6% return.",
        difficulty: .intermediate, teaches: ["Compound growth", "Contribution rates", "Employer matching", "Investment returns", "Inflation", "Withdrawal assumptions"],
        objectives: ["Reach $100,000 in retirement savings in ten years", "Stay cash-flow positive", "Keep every bill paid"],
        assumptions: .init(investmentReturnBps: 600, savingsApyBps: 300),
        start: .init(cash: 300_000, savings: 800_000, retirement: 1_500_000, expenses: [X(id: "living", name: "Living costs", monthly: 330_000)]),
        steps: [
            S(id: "rate", title: "Your contribution", event: "Salary: $75,000. Your employer matches 100% of contributions up to 4% of pay.",
              prompt: "What share of pay do you contribute?",
              options: [
                O(id: "2", label: "2%", detail: "Half the match", effects: [.salary(gross: 7_500_000, pretaxRetirementBps: 200, matchRateBps: 10_000, matchCapBps: 400)],
                  explanation: "You leave half the match on the table."),
                O(id: "4", label: "4%", detail: "Full match", effects: [.salary(gross: 7_500_000, pretaxRetirementBps: 400, matchRateBps: 10_000, matchCapBps: 400)],
                  explanation: "Getting the full match doubles every dollar you put in up to the limit."),
                O(id: "10", label: "10%", detail: "Match plus extra", effects: [.salary(gross: 7_500_000, pretaxRetirementBps: 1_000, matchRateBps: 10_000, matchCapBps: 400)],
                  explanation: "The 15% total (with the match) is a common long-term target."),
              ]),
            S(id: "decade", title: "Ten years", event: "Ten years pass at the assumed 6% yearly return.", eventEffects: [.advance(months: 120)],
              prompt: "Your projection assumes 6% a year. Which assumption would you test next?",
              options: [
                O(id: "low", label: "A lower return", detail: "", effects: [], explanation: "Planning with a conservative return protects against a poor decade. Try the Retirement calculator’s pessimistic case."),
                O(id: "inflation", label: "Higher inflation", detail: "", effects: [], explanation: "Inflation shrinks what a future balance buys; look at the today’s-dollars figure."),
              ]),
        ],
        criteria: [
            C(id: "balance", label: "$100,000 for retirement", measure: .retirementAtLeast(10_000_000), explanation: "Contribution rate and the match drive this."),
            C(id: "flow", label: "Positive cash flow", measure: .monthlyCashFlowAtLeast(1), explanation: "Saving must fit your budget."),
            C(id: "bills", label: "No missed bills", measure: .noShortfalls, explanation: ""),
        ],
        relatedLessonIds: [], relatedTools: ["retirement", "compound", "inflation"], symbol: "figure.walk")

    // I. Starting a Business
    static let startingBusiness = ScenarioEngine.Definition(
        id: "starting-business", title: "Starting a Business", summary: "You want to start a small bakery. Decide how to fund it and how fast to grow, then see 18 months of cash flow.",
        difficulty: .advanced, teaches: ["Startup capital", "Revenue", "Expenses", "Operating cash flow", "Profitability", "Business risk"],
        objectives: ["Never run out of cash", "Reach a positive monthly cash flow", "Keep debt under $20,000"],
        assumptions: .init(),
        start: .init(cash: 500_000, savings: 2_500_000, monthlyTakeHome: 0, expenses: [X(id: "living", name: "Personal living costs", monthly: 280_000)]),
        steps: [
            S(id: "fund", title: "Funding", event: "Equipment and setup cost $30,000. You’ll leave your job to run the bakery full-time.",
              prompt: "How do you fund the start-up costs?",
              options: [
                O(id: "savings", label: "All from savings", detail: "No debt, thin cushion", effects: [.toSavings(-2_500_000), .cash(-3_000_000)],
                  explanation: "No interest, but your personal safety net is gone while revenue ramps up."),
                O(id: "loan", label: "$20,000 small-business loan, 5 years at 10%", detail: "Keep most savings",
                  effects: [.toSavings(-1_000_000), .loan(id: "sba", name: "Business loan", principal: 2_000_000, aprBps: 1_000, termMonths: 60), .cash(2_000_000), .cash(-3_000_000)],
                  explanation: "Borrowing preserves cash but adds a fixed payment the business must cover from day one."),
              ]),
            S(id: "grow", title: "Opening", prompt: "How do you run the first year?",
              options: [
                O(id: "lean", label: "Lean: $9,000 revenue, $6,500 costs", detail: "Owner works the counter",
                  effects: [.business(revenue: 900_000, costs: 650_000), .advance(months: 6)],
                  explanation: "Low fixed costs lower your break-even point, the revenue needed to cover costs."),
                O(id: "big", label: "Expand: $14,000 revenue, $13,000 costs", detail: "Hire two staff",
                  effects: [.business(revenue: 1_400_000, costs: 1_300_000), .advance(months: 6)],
                  explanation: "Growth raises revenue but also fixed costs; profit margin is what pays you."),
              ]),
            S(id: "slow", title: "A slow season", event: "Six months in, a slow season costs you about $5,000 in lost sales.",
              eventEffects: [.cash(-500_000)],
              prompt: "How do you respond?",
              options: [
                O(id: "cut", label: "Cut hours and supplies for the slow months", detail: "Saves about $2,000", effects: [.cash(200_000), .advance(months: 12)],
                  explanation: "Adjusting costs to revenue protects operating cash flow."),
                O(id: "borrow", label: "Cover the gap with a credit card", detail: "",
                  effects: [.cardBalance(id: "card", name: "Business credit card", balance: 600_000, aprBps: 2_399, minimum: 18_000), .cash(600_000), .advance(months: 12)],
                  explanation: "Expensive short-term borrowing can bridge a gap but adds risk if sales don’t return."),
              ]),
        ],
        criteria: [
            C(id: "bills", label: "Never out of cash", measure: .noShortfalls, explanation: "Most small businesses fail from running out of cash, not lack of profit."),
            C(id: "flow", label: "Positive monthly cash flow", measure: .monthlyCashFlowAtLeast(1), explanation: "The business must pay you and its debts."),
            C(id: "debt", label: "Debt under $20,000", measure: .debtAtMost(2_000_000), explanation: "Leverage magnifies both success and failure."),
        ],
        relatedLessonIds: [], relatedTools: ["loan", "budget"], symbol: "storefront")

    // J. Financial Independence
    static let financialIndependence = ScenarioEngine.Definition(
        id: "financial-independence", title: "Financial Independence", summary: "Explore how savings rate decides when your investments could cover your spending, using an assumed 5% return and a 4% withdrawal rule of thumb.",
        difficulty: .advanced, teaches: ["Savings rates", "Portfolio growth", "Long-term expenses", "Retirement projections", "Withdrawal assumptions"],
        objectives: ["Build investments of at least $400,000 in 15 years", "Keep three months of spending saved", "Keep every bill paid"],
        assumptions: .init(investmentReturnBps: 500, savingsApyBps: 300),
        start: .init(cash: 400_000, savings: 1_200_000, investments: 3_000_000, monthlyTakeHome: 700_000, expenses: [X(id: "living", name: "Living costs", monthly: 400_000)]),
        steps: [
            S(id: "rate", title: "Your savings rate", event: "You take home $7,000 a month and spend $4,000.",
              prompt: "How much do you invest each month?",
              options: [
                O(id: "low", label: "$1,000 (14%)", detail: "", effects: [.monthlyInvesting(100_000)], explanation: "A modest rate builds wealth slowly; independence is decades away."),
                O(id: "mid", label: "$2,000 (29%)", detail: "", effects: [.monthlyInvesting(200_000)], explanation: "Doubling the rate shortens the timeline dramatically."),
                O(id: "high", label: "$2,800 (40%) and cut spending to $3,800", detail: "",
                  effects: [.monthlyInvesting(280_000), .setExpense(X(id: "living", name: "Living costs", monthly: 380_000))],
                  explanation: "Higher savings and lower spending both help: you need less, and you save more."),
              ]),
            S(id: "check", title: "Fifteen years", event: "Fifteen years pass at the assumed 5% return.", eventEffects: [.advance(months: 180)],
              prompt: "At a 4% withdrawal rate, a portfolio supports 4% of its value in the first year. Is that guaranteed?",
              options: [
                O(id: "no", label: "No, it’s a rule of thumb", detail: "", effects: [],
                  explanation: "Correct. The 4% rule comes from studies of past U.S. markets; future returns, inflation and your time horizon may differ."),
                O(id: "yes", label: "Yes", detail: "", effects: [],
                  explanation: "Not quite: it is a historical rule of thumb, not a promise. Plan for flexibility."),
              ]),
        ],
        criteria: [
            C(id: "invest", label: "$400,000 invested", measure: .investmentsAtLeast(40_000_000), explanation: "Savings rate is the biggest lever you control."),
            C(id: "cushion", label: "Three months saved", measure: .emergencyMonthsAtLeast(3), explanation: "Keep cash separate from long-term investments."),
            C(id: "bills", label: "No missed bills", measure: .noShortfalls, explanation: ""),
        ],
        relatedLessonIds: [], relatedTools: ["compound", "retirement"], symbol: "flag.checkered")
}
