/**
 * Lesson text and knowledge checks for the Managing Your First Paycheck module. Loaded
 * when one of the module's lessons opens (see ../lessonContent.ts), so lesson
 * text stays out of the main bundle. Titles, objectives and order live in
 * ../curriculum.ts.
 */
import type { LessonContent } from '../types';

export const CONTENT: Record<string, LessonContent> = {
  'pf-gross-vs-net': {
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
      question: 'Jordan earns $65,000 per year. Which monthly amount should Jordan use as the starting point for a budget?',
      options: [
        { id: 'a', label: '$5,417 — the annual salary divided by 12', correct: false, feedback: 'That is monthly gross pay. Taxes and deductions are withheld before Jordan receives it.' },
        { id: 'b', label: 'About $4,359 — estimated monthly take-home pay', correct: true, feedback: 'Right. A budget should be built from the money that actually arrives.' },
        { id: 'c', label: '$6,500 — salary plus an expected bonus', correct: false, feedback: 'Uncertain income like a possible bonus should not be counted on in a baseline budget.' },
      ],
    },
  },
  'pf-monthly-budget': {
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
      question: 'Take-home pay is $4,359 and planned outflows total $4,610. What does this tell you?',
      options: [
        { id: 'a', label: 'The plan has a $251 monthly deficit that must come from savings or debt', correct: true, feedback: 'Correct. A deficit is funded by drawing down savings or borrowing — neither is sustainable month after month.' },
        { id: 'b', label: 'The plan is fine because it is close to income', correct: false, feedback: 'Even small deficits compound over time. Adjust the plan until outflows fit income.' },
        { id: 'c', label: 'The plan has a $251 surplus', correct: false, feedback: 'Outflows are larger than income, so this is a deficit, not a surplus.' },
      ],
    },
  },
  'pf-emergency-fund': {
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
      question: 'Essential expenses are $2,000/month and you save $500/month. Roughly how long until you reach a 3-month emergency fund from zero?',
      options: [
        { id: 'a', label: '4 months', correct: false, feedback: '$500 × 4 = $2,000, which is only one month of essentials.' },
        { id: 'b', label: '12 months', correct: true, feedback: 'Right: $6,000 ÷ $500 per month = 12 months.' },
        { id: 'c', label: '36 months', correct: false, feedback: 'That would be the time to reach $18,000, a 9-month fund.' },
      ],
    },
  },
  'pf-tradeoffs': {
    blocks: [
      { type: 'text', body: 'Every budgeting choice is a trade-off. A larger apartment may mean a shorter commute — and less money for savings. Paying extra on a loan saves interest — but delays your emergency fund.' },
      { type: 'definition', term: 'Opportunity cost', body: 'The value of the next-best thing you give up when you choose how to use money.' },
      { type: 'callout', tone: 'caution', title: 'Minimum payments are not optional', body: 'Missing a required debt payment can bring late fees, penalty interest and damage to your credit history. Budget minimum payments as a need.' },
      { type: 'text', body: 'A common affordability benchmark keeps housing near 30% of gross income. For a $65,000 salary that is about $1,625 a month — roughly 37% of estimated take-home pay. Above that, the remaining budget gets tight quickly.' },
      { type: 'explain', conceptId: 'principal-vs-interest' },
      { type: 'takeaways', items: ['Cover needs and minimum payments first.', 'Build at least a starter emergency fund before aggressive extra debt payments, unless the debt carries very high interest.', 'Write down why you chose a trade-off — you will make better adjustments later.'] },
    ],
    check: {
      question: 'You have a 5.5% student loan and no savings. Which plan reflects sound prioritization?',
      options: [
        { id: 'a', label: 'Skip loan payments for a few months to build savings faster', correct: false, feedback: 'Missing required payments creates fees and credit damage. Minimums come first.' },
        { id: 'b', label: 'Make the minimum loan payment and build a starter emergency fund, then reassess extra payments', correct: true, feedback: 'This protects you from surprises while keeping the loan in good standing.' },
        { id: 'c', label: 'Put every spare dollar toward the loan and use a credit card for emergencies', correct: false, feedback: 'Credit card interest is usually far higher than 5.5%, so a surprise bill could cost more than you save.' },
      ],
    },
  },
};
