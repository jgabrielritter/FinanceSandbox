/**
 * Curriculum catalogue. Divisions and their topic lists follow
 * docs/finance-sandbox/03-Financial-Domains-and-Curriculum.md. Only the
 * Personal Finance MVP modules are authored; the rest are marked planned with
 * the roadmap phase in which they are expected.
 */
import type { Division, Lesson, LearningModule } from './types';

export const FIRST_PAYCHECK_MODULE_ID = 'pf-first-paycheck';
export const EVERYDAY_BANKING_MODULE_ID = 'pf-everyday-banking';
export const FIRST_PAYCHECK_EXERCISE_ID = 'pf-first-paycheck-exercise';

export const LESSONS: Lesson[] = [
  {
    id: 'pf-gross-vs-net',
    moduleId: FIRST_PAYCHECK_MODULE_ID,
    title: 'Gross pay vs. take-home pay',
    summary: 'Why a $65,000 salary does not mean $5,417 a month to spend.',
    objectives: ['Distinguish gross pay from net pay', 'Identify the main paycheck deductions', 'Explain why budgets start from take-home pay'],
    prerequisites: [],
    estimatedMinutes: 6,
    blocks: [
      { type: 'text', body: 'Jordan, a fictional new graduate, has accepted a job paying $65,000 a year. The offer letter shows gross pay — the amount earned before anything is withheld. What arrives in Jordan’s checking account every two weeks is smaller.' },
      { type: 'definition', term: 'Gross pay', body: 'Total earnings before taxes and deductions. Salaries and job offers are quoted in gross terms.' },
      { type: 'definition', term: 'Net pay (take-home pay)', body: 'What remains after income taxes, payroll taxes and other deductions. This is the money you can actually budget.' },
      { type: 'take-home-demo', grossAnnualCents: 65_000_00 },
      { type: 'callout', tone: 'caution', title: 'This is an estimate, not tax advice', body: 'The calculator uses simplified, clearly stated assumptions. Real paychecks also depend on your state, filing status, W-4 elections and benefits such as health insurance or retirement contributions.' },
      { type: 'text', body: 'Notice that federal income tax is progressive: each rate applies only to the slice of taxable income that falls in its bracket. Moving into a higher bracket never reduces your take-home pay overall.' },
      { type: 'explain', conceptId: 'gross-vs-net' },
      { type: 'takeaways', items: ['Budget from net pay, not gross pay.', 'Taxes and payroll deductions can take 20–25% or more of gross pay.', 'Check your real pay stub once you have one and update your plan.'] },
    ],
    check: {
      skill: 'income-literacy',
      question: 'Jordan earns $65,000 per year. Which monthly amount should Jordan use as the starting point for a budget?',
      options: [
        { id: 'a', label: '$5,417 — the annual salary divided by 12', correct: false, feedback: 'That is monthly gross pay. Taxes and deductions are withheld before Jordan receives it.' },
        { id: 'b', label: 'About $4,359 — estimated monthly take-home pay', correct: true, feedback: 'Right. A budget should be built from the money that actually arrives.' },
        { id: 'c', label: '$6,500 — salary plus an expected bonus', correct: false, feedback: 'Uncertain income like a possible bonus should not be counted on in a baseline budget.' },
      ],
    },
  },
  {
    id: 'pf-monthly-budget',
    moduleId: FIRST_PAYCHECK_MODULE_ID,
    title: 'Building a monthly budget',
    summary: 'Give every dollar of take-home pay a job across needs, debt, savings and wants.',
    objectives: ['Group expenses into needs, wants, savings and debt', 'Distinguish fixed from variable expenses', 'Calculate a monthly surplus or deficit'],
    prerequisites: ['pf-gross-vs-net'],
    estimatedMinutes: 7,
    blocks: [
      { type: 'text', body: 'A budget is a plan for your take-home pay. It does not have to be restrictive; its job is to make trade-offs visible before money is spent.' },
      { type: 'definition', term: 'Needs', body: 'Costs you must cover to live and work: housing, utilities, groceries, transportation, insurance and minimum debt payments.' },
      { type: 'definition', term: 'Wants', body: 'Spending that improves your life but could be reduced if needed: dining out, entertainment, subscriptions, travel.' },
      { type: 'definition', term: 'Fixed vs. variable expenses', body: 'Fixed expenses (rent, loan payments) are the same each month. Variable expenses (groceries, fuel) change and need a realistic estimate.' },
      {
        type: 'example',
        title: 'Worked example: one possible plan for $4,359 take-home pay',
        rows: [
          ['Housing (shared apartment)', '$950'],
          ['Utilities & phone', '$180'],
          ['Groceries', '$400'],
          ['Transportation (transit pass)', '$95'],
          ['Student loan payment', '$239'],
          ['Emergency savings', '$600'],
          ['Wants (dining, fun, subscriptions)', '$650'],
          ['Total planned', '$3,114'],
          ['Left to assign', '$1,245'],
        ],
        note: 'This plan leaves $1,245 unassigned. Unassigned money tends to get spent without a decision; it could go to faster debt payoff, more savings, or a deliberate spending goal. There is no single correct plan.',
      },
      { type: 'callout', tone: 'info', title: 'Rules of thumb are starting points', body: 'Frameworks such as “50/30/20” (needs / wants / savings) are popular reference points. Your situation — local rents, debt, goals — may call for different proportions.' },
      { type: 'explain', conceptId: 'cash-flow' },
      { type: 'takeaways', items: ['Start with needs and required debt payments.', 'Decide on savings before discretionary spending (“pay yourself first”).', 'A plan that spends more than you earn has to be funded by savings or debt.'] },
    ],
    check: {
      skill: 'cash-flow',
      question: 'Take-home pay is $4,359 and planned outflows total $4,610. What does this tell you?',
      options: [
        { id: 'a', label: 'The plan has a $251 monthly deficit that must come from savings or debt', correct: true, feedback: 'Correct. A deficit is funded by drawing down savings or borrowing — neither is sustainable month after month.' },
        { id: 'b', label: 'The plan is fine because it is close to income', correct: false, feedback: 'Even small deficits compound over time. Adjust the plan until outflows fit income.' },
        { id: 'c', label: 'The plan has a $251 surplus', correct: false, feedback: 'Outflows are larger than income, so this is a deficit, not a surplus.' },
      ],
    },
    practice: { label: 'Open the budgeting simulator', to: '/simulations/budget', description: 'Set planned amounts for this month and compare them with your actual simulated spending.' },
  },
  {
    id: 'pf-emergency-fund',
    moduleId: FIRST_PAYCHECK_MODULE_ID,
    title: 'Emergency funds',
    summary: 'How much cash to keep for the unexpected, and where to keep it.',
    objectives: ['Define an emergency fund', 'Estimate a target from essential expenses', 'Calculate how long it takes to reach a target'],
    prerequisites: ['pf-monthly-budget'],
    estimatedMinutes: 6,
    blocks: [
      { type: 'text', body: 'Unexpected expenses are not a question of if, but when: a medical bill, a car repair, a gap between jobs. An emergency fund keeps those events from turning into high-interest debt.' },
      { type: 'definition', term: 'Essential monthly expenses', body: 'The minimum you need each month: housing, utilities, groceries, transportation, insurance and minimum debt payments. Wants are excluded.' },
      {
        type: 'example',
        title: 'Worked example: sizing a target',
        rows: [
          ['Essential expenses per month', '$2,100'],
          ['3-month target', '$6,300'],
          ['6-month target', '$12,600'],
          ['Saving $600 per month toward $6,300', '11 months'],
        ],
        note: 'Months to target = remaining amount ÷ monthly contribution, rounded up.',
      },
      { type: 'callout', tone: 'info', title: 'Where to keep it', body: 'Emergency money should be safe and quickly accessible, such as a savings account. Investments can fall in value exactly when you need the money.' },
      { type: 'explain', conceptId: 'emergency-fund' },
      { type: 'takeaways', items: ['Size the fund from essential expenses, not total spending.', 'A starter goal (e.g. one month) builds momentum.', 'Refill the fund after you use it.'] },
    ],
    check: {
      skill: 'saving',
      question: 'Essential expenses are $2,000/month and you save $500/month. Roughly how long until you reach a 3-month emergency fund from zero?',
      options: [
        { id: 'a', label: '4 months', correct: false, feedback: '$500 × 4 = $2,000, which is only one month of essentials.' },
        { id: 'b', label: '12 months', correct: true, feedback: 'Right: $6,000 ÷ $500 per month = 12 months.' },
        { id: 'c', label: '36 months', correct: false, feedback: 'That would be the time to reach $18,000, a 9-month fund.' },
      ],
    },
    practice: { label: 'View your savings in the banking simulator', to: '/simulations/banking', description: 'Transfer simulated money into savings and watch your emergency-fund goal update.' },
  },
  {
    id: 'pf-tradeoffs',
    moduleId: FIRST_PAYCHECK_MODULE_ID,
    title: 'Priorities and trade-offs',
    summary: 'Housing costs, debt and savings compete for the same dollars.',
    objectives: ['Explain why minimum debt payments come first', 'Weigh housing cost against savings capacity', 'Describe opportunity cost'],
    prerequisites: ['pf-emergency-fund'],
    estimatedMinutes: 6,
    blocks: [
      { type: 'text', body: 'Every budgeting choice is a trade-off. A larger apartment may mean a shorter commute — and less money for savings. Paying extra on a loan saves interest — but delays your emergency fund.' },
      { type: 'definition', term: 'Opportunity cost', body: 'The value of the next-best thing you give up when you choose how to use money.' },
      { type: 'callout', tone: 'caution', title: 'Minimum payments are not optional', body: 'Missing a required debt payment can bring late fees, penalty interest and damage to your credit history. Budget minimum payments as a need.' },
      { type: 'text', body: 'A common affordability benchmark keeps housing near 30% of gross income. For a $65,000 salary that is about $1,625 a month — roughly 37% of estimated take-home pay. Above that, the remaining budget gets tight quickly.' },
      { type: 'explain', conceptId: 'principal-vs-interest' },
      { type: 'takeaways', items: ['Cover needs and minimum payments first.', 'Build at least a starter emergency fund before aggressive extra debt payments, unless the debt carries very high interest.', 'Write down why you chose a trade-off — you will make better adjustments later.'] },
    ],
    check: {
      skill: 'debt-prioritization',
      question: 'You have a 5.5% student loan and no savings. Which plan reflects sound prioritization?',
      options: [
        { id: 'a', label: 'Skip loan payments for a few months to build savings faster', correct: false, feedback: 'Missing required payments creates fees and credit damage. Minimums come first.' },
        { id: 'b', label: 'Make the minimum loan payment and build a starter emergency fund, then reassess extra payments', correct: true, feedback: 'This protects you from surprises while keeping the loan in good standing.' },
        { id: 'c', label: 'Put every spare dollar toward the loan and use a credit card for emergencies', correct: false, feedback: 'Credit card interest is usually far higher than 5.5%, so a surprise bill could cost more than you save.' },
      ],
    },
    practice: { label: 'Start the challenge', to: '/challenges/first-paycheck', description: 'Apply everything in the “Managing Your First Paycheck” exercise.' },
  },
  {
    id: 'pf-accounts-ledger',
    moduleId: EVERYDAY_BANKING_MODULE_ID,
    title: 'Your accounts and the ledger',
    summary: 'Checking, savings, pending payments and how every transaction is recorded.',
    objectives: ['Compare checking and savings accounts', 'Read posted vs. available balances', 'Follow a transaction through a double-entry ledger'],
    prerequisites: [],
    estimatedMinutes: 6,
    blocks: [
      { type: 'definition', term: 'Checking account', body: 'An account for everyday spending: paychecks arrive here and bills are paid from here.' },
      { type: 'definition', term: 'Savings account', body: 'An account for money you are setting aside. It typically earns interest, expressed as an annual percentage yield (APY).' },
      { type: 'explain', conceptId: 'posted-vs-available' },
      { type: 'explain', conceptId: 'double-entry' },
      {
        type: 'example',
        title: 'Worked example: paying a $120 electric bill from checking',
        rows: [
          ['Debit — Utilities (expense)', '$120.00'],
          ['Credit — Checking (asset)', '$120.00'],
          ['Total debits = total credits', '✓ balanced'],
        ],
      },
      { type: 'takeaways', items: ['Watch the available balance, not just the posted balance.', 'Every simulated transaction has two balanced sides you can inspect.', 'Mistakes are corrected with reversals, never by erasing history.'] },
    ],
    check: {
      skill: 'banking-operations',
      question: 'Checking shows $1,200 posted and a $300 rent payment scheduled for next week. What is your available balance?',
      options: [
        { id: 'a', label: '$1,500', correct: false, feedback: 'Scheduled payments reduce what is available; they never add to it.' },
        { id: 'b', label: '$1,200', correct: false, feedback: 'That is the posted balance. It does not yet reflect the scheduled payment.' },
        { id: 'c', label: '$900', correct: true, feedback: 'Correct: $1,200 posted − $300 pending = $900 available.' },
      ],
    },
    practice: { label: 'Open the banking simulator', to: '/simulations/banking', description: 'Make a transfer, schedule a bill and inspect the ledger entries behind each transaction.' },
  },
];

const planned = (divisionId: Division['id'], id: string, title: string, summary: string, plannedPhase: number, topics: string[], level: LearningModule['level'] = 'beginner'): LearningModule => ({
  id, divisionId, title, summary, level, status: 'planned', lessonIds: [], plannedPhase, topics,
});

export const DIVISIONS: Division[] = [
  {
    id: 'personal-finance',
    title: 'Personal Finance',
    description: 'Budgeting, cash flow, banking, savings, credit, debt, taxes and net worth.',
    environment: 'Personal banking and money-management app',
    status: 'available',
    plannedPhase: 2,
    modules: [
      {
        id: FIRST_PAYCHECK_MODULE_ID,
        divisionId: 'personal-finance',
        title: 'Managing Your First Paycheck',
        summary: 'Turn a $65,000 salary into a realistic monthly plan with an emergency fund.',
        level: 'beginner',
        status: 'available',
        lessonIds: ['pf-gross-vs-net', 'pf-monthly-budget', 'pf-emergency-fund', 'pf-tradeoffs'],
        exerciseId: FIRST_PAYCHECK_EXERCISE_ID,
      },
      {
        id: EVERYDAY_BANKING_MODULE_ID,
        divisionId: 'personal-finance',
        title: 'Everyday Banking',
        summary: 'Checking, savings, pending payments and the double-entry ledger behind them.',
        level: 'beginner',
        status: 'available',
        lessonIds: ['pf-accounts-ledger'],
      },
      planned('personal-finance', 'pf-credit-cards', 'Credit Cards & Utilization', 'Statements, utilization, minimum payments and interest.', 2, ['Credit cards, statements, utilization, and interest']),
      planned('personal-finance', 'pf-taxes', 'Taxes Basics', 'Basic tax-return concepts.', 5, ['Taxes and basic tax-return concepts']),
    ],
  },
  {
    id: 'investing',
    title: 'Investing',
    description: 'Stocks, ETFs, mutual funds, bonds, dividends, diversification and portfolio management.',
    environment: 'Brokerage account with portfolio, research, watchlist and order ticket',
    status: 'planned',
    plannedPhase: 3,
    modules: [
      planned('investing', 'inv-foundations', 'What You Own When You Invest', 'Stocks, ETFs, index funds and expense ratios.', 3, ['What stocks represent', 'ETFs and index funds', 'Mutual funds and expense ratios']),
      planned('investing', 'inv-portfolio', 'Build a Diversified Portfolio', 'Allocate $25,000 of virtual capital to a stated risk profile.', 3, ['Diversification and concentration risk', 'Asset allocation and rebalancing'], 'intermediate'),
    ],
  },
  {
    id: 'trading',
    title: 'Trading',
    description: 'Order types, market mechanics, technical analysis, options, futures, margin and risk management.',
    environment: 'Professional trading workstation',
    status: 'planned',
    plannedPhase: 4,
    modules: [
      planned('trading', 'trd-orders', 'Orders & Market Mechanics', 'Bid/ask spreads and market, limit and stop orders.', 4, ['Market structure and bid/ask spreads', 'Market, limit, stop, and stop-limit orders'], 'intermediate'),
      planned('trading', 'trd-risk', 'Execute a Risk-Managed Trade', 'Position sizing within an explicit drawdown limit.', 4, ['Position sizing, drawdown, and risk management'], 'advanced'),
    ],
  },
  {
    id: 'real-estate',
    title: 'Real Estate',
    description: 'Home buying, mortgages, rental properties, cash flow, cap rates and REITs.',
    environment: 'Property discovery, mortgage comparison and rental-analysis workspace',
    status: 'planned',
    plannedPhase: 4,
    modules: [
      planned('real-estate', 're-mortgages', 'Mortgages & Home Buying', 'Down payments, rates, terms and amortization.', 4, ['Home purchase process and closing costs', 'Mortgage rates, terms, and amortization'], 'intermediate'),
      planned('real-estate', 're-compare', 'Compare Three Properties', 'Cash flow, vacancy and rate sensitivity with $50,000 in savings.', 4, ['Net operating income', 'Capitalization rate and cash-on-cash return'], 'advanced'),
    ],
  },
  {
    id: 'corporate-finance',
    title: 'Corporate Finance & Accounting',
    description: 'Financial statements, accounting, modeling, valuation, DCF and capital budgeting.',
    environment: 'Financial modeling workstation',
    status: 'planned',
    plannedPhase: 4,
    modules: [
      planned('corporate-finance', 'cf-statements', 'Accounting & Financial Statements', 'The accounting equation and the three statements.', 4, ['Accounting equation and double-entry fundamentals', 'Income statement, balance sheet, and cash-flow statement'], 'intermediate'),
      planned('corporate-finance', 'cf-dcf', 'Analyze a Fictional Company', 'Forecast, ratios and a basic DCF valuation.', 4, ['Forecasting and financial modeling', 'Discounted cash flow (DCF) valuation'], 'advanced'),
    ],
  },
  {
    id: 'banking-credit-retirement',
    title: 'Banking, Credit & Retirement',
    description: 'Consumer lending, credit scores, retirement accounts, compounding and insurance.',
    environment: 'Banking and long-term financial-planning interface',
    status: 'planned',
    plannedPhase: 4,
    modules: [
      planned('banking-credit-retirement', 'bcr-mortgage-offers', 'Compare Mortgage Offers', 'Total borrowing cost, points and cash at closing.', 4, ['Auto loans, personal loans, and mortgages'], 'intermediate'),
      planned('banking-credit-retirement', 'bcr-retirement', 'Retirement Accounts & Compounding', '401(k), IRAs, employer match and projections.', 4, ['401(k), traditional IRA, and Roth IRA fundamentals', 'Compounding and retirement projections']),
    ],
  },
];

export function getLesson(id: string): Lesson | undefined {
  return LESSONS.find((l) => l.id === id);
}

export function allModules(): LearningModule[] {
  return DIVISIONS.flatMap((d) => d.modules);
}

export function getModule(id: string): LearningModule | undefined {
  return allModules().find((m) => m.id === id);
}

export function getDivision(id: string): Division | undefined {
  return DIVISIONS.find((d) => d.id === id);
}

export function lessonsForModule(moduleId: string): Lesson[] {
  const mod = getModule(moduleId);
  return mod ? mod.lessonIds.map((id) => getLesson(id)).filter((l): l is Lesson => Boolean(l)) : [];
}
