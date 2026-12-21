/**
 * Curriculum catalogue. Divisions and their topic lists follow
 * docs/finance-sandbox/03-Financial-Domains-and-Curriculum.md. Only the
 * Personal Finance MVP modules are authored; the rest are marked planned with
 * the roadmap phase in which they are expected.
 *
 * This is the catalogue (titles, order, objectives) and ships with the
 * dashboard. Lesson text and knowledge checks live in ./lessons/, one file per
 * module, loaded when a lesson opens (lessonContent.ts).
 */
import type { Division, Lesson, LearningModule } from './types';

export const FIRST_PAYCHECK_MODULE_ID = 'pf-first-paycheck';
export const EVERYDAY_BANKING_MODULE_ID = 'pf-everyday-banking';
export const FIRST_PAYCHECK_EXERCISE_ID = 'pf-first-paycheck-exercise';
export const CREDIT_CARDS_MODULE_ID = 'pf-credit-cards';
export const CARD_PAYDOWN_EXERCISE_ID = 'pf-card-paydown-exercise';
export const INVESTING_FOUNDATIONS_MODULE_ID = 'inv-foundations';
export const PORTFOLIO_MODULE_ID = 'inv-portfolio';
export const PORTFOLIO_EXERCISE_ID = 'inv-portfolio-exercise';

export const LESSONS: Lesson[] = [
  {
    id: 'pf-gross-vs-net',
    moduleId: FIRST_PAYCHECK_MODULE_ID,
    title: 'Gross pay vs. take-home pay',
    summary: 'Why a $65,000 salary does not mean $5,417 a month to spend.',
    objectives: ['Distinguish gross pay from net pay', 'Identify the main paycheck deductions', 'Explain why budgets start from take-home pay'],
    prerequisites: [],
    estimatedMinutes: 6,
    checkSkill: 'income-literacy',
  },
  {
    id: 'pf-monthly-budget',
    moduleId: FIRST_PAYCHECK_MODULE_ID,
    title: 'Building a monthly budget',
    summary: 'Give every dollar of take-home pay a job across needs, debt, savings and wants.',
    objectives: ['Group expenses into needs, wants, savings and debt', 'Distinguish fixed from variable expenses', 'Calculate a monthly surplus or deficit'],
    prerequisites: ['pf-gross-vs-net'],
    estimatedMinutes: 7,
    checkSkill: 'cash-flow',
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
    checkSkill: 'saving',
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
    checkSkill: 'debt-prioritization',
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
    checkSkill: 'banking-operations',
    practice: { label: 'Open the banking simulator', to: '/simulations/banking', description: 'Make a transfer, schedule a bill and inspect the ledger entries behind each transaction.' },
  },
  {
    id: 'pf-card-statements',
    moduleId: CREDIT_CARDS_MODULE_ID,
    title: 'Reading a credit card statement',
    summary: 'Billing cycles, statement balance, minimum payment and the due date.',
    objectives: ['Tell the statement balance from the current balance', 'Find the minimum payment and the due date', 'Explain how the grace period keeps purchases interest-free'],
    prerequisites: [],
    estimatedMinutes: 6,
    checkSkill: 'credit-management',
    practice: { label: 'Open your card’s statement', to: '/simulations/banking?account=pf:card', description: 'See your simulated card’s latest statement, then pay it and advance time to see what happens.' },
  },
  {
    id: 'pf-card-interest',
    moduleId: CREDIT_CARDS_MODULE_ID,
    title: 'Interest and the minimum-payment trap',
    summary: 'How card interest is calculated, and why minimum payments take so long.',
    objectives: ['Convert an APR to a daily rate', 'Calculate interest from daily balances', 'Compare paying the minimum with a fixed payment'],
    prerequisites: ['pf-card-statements'],
    estimatedMinutes: 8,
    checkSkill: 'credit-management',
    practice: { label: 'Try the paydown challenge', to: '/challenges/card-paydown', description: 'Choose a payment plan for a card balance and see three months of statements.' },
  },
  {
    id: 'pf-credit-utilization',
    moduleId: CREDIT_CARDS_MODULE_ID,
    title: 'Credit utilization',
    summary: 'How much of your credit you use, and why the statement date matters.',
    objectives: ['Calculate utilization for one card and across cards', 'Explain why the statement balance is usually what is reported', 'Use payment timing to lower reported utilization'],
    prerequisites: ['pf-card-statements'],
    estimatedMinutes: 5,
    checkSkill: 'credit-management',
    practice: { label: 'Check your card’s utilization', to: '/simulations/banking?account=pf:card', description: 'Compare current and statement utilization on your simulated card.' },
  },
  {
    id: 'inv-stocks-bonds',
    moduleId: INVESTING_FOUNDATIONS_MODULE_ID,
    title: 'Stocks, bonds and cash',
    summary: 'What you own with each, and why higher growth comes with bigger swings.',
    objectives: ['Explain what a share of stock represents', 'Describe a bond as a loan that pays interest', 'Match investments to how soon the money is needed'],
    prerequisites: [],
    estimatedMinutes: 6,
    checkSkill: 'investing-fundamentals',
  },
  {
    id: 'inv-funds-fees',
    moduleId: INVESTING_FOUNDATIONS_MODULE_ID,
    title: 'Funds, index funds and expense ratios',
    summary: 'How one fund share holds thousands of companies, and what it costs.',
    objectives: ['Distinguish mutual funds, ETFs and index funds', 'Calculate a fund’s yearly cost from its expense ratio', 'Explain how fees compound over time'],
    prerequisites: ['inv-stocks-bonds'],
    estimatedMinutes: 6,
    checkSkill: 'investing-fundamentals',
    practice: { label: 'Open the investing simulator', to: '/simulations/investing', description: 'Compare fictional funds and companies, then place orders with simulated money.' },
  },
  {
    id: 'inv-returns',
    moduleId: INVESTING_FOUNDATIONS_MODULE_ID,
    title: 'Returns, dividends and time',
    summary: 'Price changes plus dividends make total return; time does the compounding.',
    objectives: ['Calculate total return from price change and dividends', 'Distinguish realized from unrealized gains', 'Describe compounding'],
    prerequisites: ['inv-funds-fees'],
    estimatedMinutes: 6,
    checkSkill: 'investing-fundamentals',
  },
  {
    id: 'inv-orders',
    moduleId: INVESTING_FOUNDATIONS_MODULE_ID,
    title: 'Placing an order',
    summary: 'Brokerage accounts, market and limit orders, and fractional shares.',
    objectives: ['Explain how a brokerage account holds cash and investments', 'Choose between a market and a limit order', 'Predict when a limit order fills'],
    prerequisites: ['inv-returns'],
    estimatedMinutes: 5,
    checkSkill: 'investing-fundamentals',
    practice: { label: 'Place an order in the investing simulator', to: '/simulations/investing', description: 'Open a simulated brokerage account, add money and try a limit order.' },
  },
  {
    id: 'inv-diversification',
    moduleId: PORTFOLIO_MODULE_ID,
    title: 'Diversification and concentration risk',
    summary: 'Why owning many companies protects you from any one of them.',
    objectives: ['Explain what diversification can and cannot protect against', 'Spot concentration risk in a portfolio', 'Diversify across asset classes'],
    prerequisites: [],
    estimatedMinutes: 5,
    checkSkill: 'portfolio-construction',
  },
  {
    id: 'inv-allocation',
    moduleId: PORTFOLIO_MODULE_ID,
    title: 'Asset allocation and risk tolerance',
    summary: 'Choosing a stock and bond split you can hold through a bad year.',
    objectives: ['Define asset allocation', 'Match an allocation to a time horizon and risk tolerance', 'Explain why emergency savings come before investing'],
    prerequisites: ['inv-diversification'],
    estimatedMinutes: 6,
    checkSkill: 'portfolio-construction',
  },
  {
    id: 'inv-rebalancing',
    moduleId: PORTFOLIO_MODULE_ID,
    title: 'Rebalancing and riding out a drop',
    summary: 'Getting back to your target, and why panic selling locks in losses.',
    objectives: ['Calculate the trades that restore a target allocation', 'Explain the cost of selling after a drop', 'Set a simple rebalancing rule'],
    prerequisites: ['inv-allocation'],
    estimatedMinutes: 6,
    checkSkill: 'portfolio-construction',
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
      {
        id: CREDIT_CARDS_MODULE_ID,
        divisionId: 'personal-finance',
        title: 'Credit Cards & Utilization',
        summary: 'Statements, minimum payments, interest and utilization, on your own simulated card.',
        level: 'beginner',
        status: 'available',
        lessonIds: ['pf-card-statements', 'pf-card-interest', 'pf-credit-utilization'],
        exerciseId: CARD_PAYDOWN_EXERCISE_ID,
      },
      planned('personal-finance', 'pf-taxes', 'Taxes Basics', 'Basic tax-return concepts.', 5, ['Taxes and basic tax-return concepts']),
    ],
  },
  {
    id: 'investing',
    title: 'Investing',
    description: 'Stocks, ETFs, mutual funds, bonds, dividends, diversification and portfolio management.',
    environment: 'Brokerage account with portfolio, research, watchlist and order ticket',
    status: 'available',
    plannedPhase: 3,
    modules: [
      {
        id: INVESTING_FOUNDATIONS_MODULE_ID,
        divisionId: 'investing',
        title: 'What You Own When You Invest',
        summary: 'Stocks, bonds, funds, expense ratios, dividends and orders.',
        level: 'beginner',
        status: 'available',
        lessonIds: ['inv-stocks-bonds', 'inv-funds-fees', 'inv-returns', 'inv-orders'],
      },
      {
        id: PORTFOLIO_MODULE_ID,
        divisionId: 'investing',
        title: 'Build a Diversified Portfolio',
        summary: 'Allocate $25,000 of virtual capital to a stated risk profile, then ride out a market drop.',
        level: 'intermediate',
        status: 'available',
        lessonIds: ['inv-diversification', 'inv-allocation', 'inv-rebalancing'],
        exerciseId: PORTFOLIO_EXERCISE_ID,
      },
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
