import type { Explanation } from './types';

/** Contextual explanations following the five-part pattern from the UX direction (what / why / how / risks / try it). */
export const EXPLANATIONS: Record<string, Explanation> = {
  'gross-vs-net': {
    id: 'gross-vs-net',
    term: 'Gross vs. net pay',
    what: 'Gross pay is what you earn before anything is taken out. Net (take-home) pay is what actually lands in your account after taxes and other deductions.',
    why: 'You can only spend and save your net pay. Budgeting from gross pay overstates what you have and leads to shortfalls.',
    how: 'Net pay = gross pay − income taxes − payroll taxes (Social Security, Medicare) − other deductions such as retirement contributions or health insurance premiums.',
    risks: 'Withholding varies by state, filing status and benefits. Treat any estimate as a starting point and confirm with an actual pay stub.',
    tryIt: { label: 'Open the paycheck lesson', to: '/learn/lesson/pf-gross-vs-net' },
  },
  'cash-flow': {
    id: 'cash-flow',
    term: 'Cash flow',
    what: 'Cash flow is money coming in minus money going out over a period, usually a month.',
    why: 'Positive cash flow funds savings and goals. Negative cash flow has to be covered by savings or debt.',
    how: 'Monthly cash flow = take-home income − (spending + debt payments + savings transfers). In Finance Sandbox, actual cash flow is computed from your posted ledger transactions.',
    risks: 'Irregular expenses (annual insurance, repairs) make a month look better than it is. Average them into a monthly amount.',
    tryIt: { label: 'Review your budget', to: '/simulations/budget' },
  },
  'emergency-fund': {
    id: 'emergency-fund',
    term: 'Emergency fund',
    what: 'Cash set aside for unexpected, necessary expenses or a loss of income.',
    why: 'Without one, a surprise bill often ends up on a high-interest credit card.',
    how: 'A common guideline is 3–6 months of essential expenses, kept somewhere safe and easy to reach, like a savings account. Many people start with a smaller starter goal.',
    risks: 'Too little leaves you exposed; far more than you need may miss growth elsewhere. The right size depends on job stability, dependants and other resources.',
    tryIt: { label: 'See your savings account', to: '/simulations/banking' },
  },
  'posted-vs-available': {
    id: 'posted-vs-available',
    term: 'Posted vs. available balance',
    what: 'The posted balance includes only completed transactions. The available balance also subtracts pending payments that have been scheduled but not yet completed.',
    why: 'Spending against the posted balance can cause an overdraft when scheduled payments complete.',
    how: 'Available = posted − pending outflows. Pending deposits are not counted until they post.',
    risks: 'Real banks may place holds on deposits and reorder transactions. This simulation uses simple, documented rules.',
  },
  'double-entry': {
    id: 'double-entry',
    term: 'Double-entry ledger',
    what: 'Every transaction is recorded as equal debits and credits across at least two accounts.',
    why: 'Because each movement has two sides, money can never appear or disappear unexplained, and balances can always be reconciled.',
    how: 'Paying a $50 grocery bill from checking debits the Groceries expense account $50 and credits Checking $50. Asset and expense accounts grow with debits; liabilities and income grow with credits.',
    risks: 'Corrections are made with new reversing entries, never by editing history, so the audit trail stays intact.',
    tryIt: { label: 'Inspect a transaction', to: '/simulations/banking' },
  },
  'principal-vs-interest': {
    id: 'principal-vs-interest',
    term: 'Principal vs. interest',
    what: 'Principal is the amount you borrowed and still owe. Interest is the cost of borrowing, charged on the outstanding principal.',
    why: 'Only the principal part of a payment reduces what you owe. Early in a loan, a larger share of each payment goes to interest.',
    how: 'Here interest accrues daily: principal × APR × days ÷ 365. Your payment covers accrued interest first, and the rest reduces principal.',
    risks: 'Paying less than the accrued interest means the balance does not shrink. Missed payments can add fees and damage credit.',
  },
  'budget-utilization': {
    id: 'budget-utilization',
    term: 'Budget utilization',
    what: 'How much of a planned category amount you have actually spent so far.',
    why: 'Tracking utilization during the month lets you adjust before you overspend.',
    how: 'Utilization = actual ÷ planned. Actuals come from posted ledger transactions in that category.',
    risks: 'A category at 50% on the 5th of the month is a warning; at 50% on the 25th it is on track. Read utilization alongside the date.',
  },
  'net-worth': {
    id: 'net-worth',
    term: 'Net worth',
    what: 'Everything you own (assets) minus everything you owe (liabilities).',
    why: 'Net worth tracks overall financial progress better than any single balance.',
    how: 'Net worth = cash + investments + other assets − credit card balances − loan balances. Investments are valued at their latest simulated price.',
    risks: 'Investment values move. A single snapshot can mislead; watch the trend.',
  },
};

export function getExplanation(id: string): Explanation | undefined {
  return EXPLANATIONS[id];
}
