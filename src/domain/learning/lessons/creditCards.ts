/**
 * Lesson text and knowledge checks for the Credit Cards & Utilization module. Loaded
 * when one of the module's lessons opens (see ../lessonContent.ts), so lesson
 * text stays out of the main bundle. Titles, objectives and order live in
 * ../curriculum.ts.
 */
import type { LessonContent } from '../types';

export const CONTENT: Record<string, LessonContent> = {
  'pf-card-statements': {
    blocks: [
      { type: 'text', body: 'A credit card lends you money each time you buy something. Once a month the issuer closes a billing cycle and sends a statement: a snapshot of what you owed on the closing date, and what you must pay by the due date.' },
      { type: 'definition', term: 'Billing cycle', body: 'The period a statement covers, usually about a month. In Finance Sandbox each cycle is a calendar month and payment is due 25 days after it closes.' },
      { type: 'definition', term: 'Statement balance', body: 'What you owed when the cycle closed. Your current balance also includes anything charged or paid since then.' },
      {
        type: 'example',
        title: 'Worked example: a November statement',
        rows: [
          ['Previous statement balance', '$412.37'],
          ['Payments received', '−$412.37'],
          ['Purchases', '+$180.82'],
          ['Interest (previous statement was paid in full)', '$0.00'],
          ['Minimum payment, due December 25', '$35.00'],
          ['New statement balance, due in full December 25 to avoid interest', '$180.82'],
        ],
        note: 'These are the figures on your own simulated Sandbox Rewards Card. Open it in the banking simulator to see the statement.',
      },
      { type: 'explain', conceptId: 'statement-balance' },
      { type: 'callout', tone: 'caution', title: 'Pay at least the minimum, on time', body: 'Missing the minimum brings a late fee and, on a real card, can be reported to credit bureaus. Setting up an automatic minimum payment is a common safety net.' },
      { type: 'explain', conceptId: 'grace-period' },
      { type: 'takeaways', items: ['Pay the statement balance in full by the due date and purchases cost nothing in interest.', 'The minimum avoids a late fee, not interest.', 'Charges made after the statement closed belong to the next statement.'] },
    ],
    check: {
      question: 'Your statement closed with a $600 balance, a $35 minimum and a due date of December 25. You have made $150 of new purchases since. How much must you pay by December 25 to avoid interest?',
      options: [
        { id: 'a', label: '$35', correct: false, feedback: 'The minimum avoids a late fee, but the unpaid $565 would lose the grace period and be charged interest.' },
        { id: 'b', label: '$600', correct: true, feedback: 'Right. Paying the statement balance in full keeps the grace period. The $150 of new purchases is due with the next statement.' },
        { id: 'c', label: '$750', correct: false, feedback: 'Paying it all is fine, but not required: purchases made after the statement closed are due with the next one.' },
      ],
    },
  },
  'pf-card-interest': {
    blocks: [
      { type: 'definition', term: 'APR (annual percentage rate)', body: 'The yearly interest rate on a balance. Cards charge a daily rate, APR ÷ 365, on each day’s balance.' },
      { type: 'text', body: 'When the grace period is lost, interest is charged on the average daily balance: the balance at the end of each day of the cycle, averaged. A purchase made early in the cycle costs more interest than the same purchase made late.' },
      {
        type: 'example',
        title: 'Worked example: 28-day cycle at 24% APR, only the minimum paid last month',
        rows: [
          ['Days 1–9: $1,000.00 × 9', '$9,000.00'],
          ['Days 10–24, after a $200 purchase: $1,200.00 × 15', '$18,000.00'],
          ['Days 25–28, after a $35 payment: $1,165.00 × 4', '$4,660.00'],
          ['Sum of daily balances', '$31,660.00'],
          ['× 24% ÷ 365 (daily rate 0.0658%)', '$20.82 interest'],
        ],
        note: 'Average daily balance = $31,660 ÷ 28 = $1,130.71. $1,130.71 × 0.0658% × 28 days gives the same $20.82.',
      },
      { type: 'explain', conceptId: 'minimum-payment' },
      { type: 'payoff-demo', balanceCents: 1_000_00, aprBps: 2400, minimumFloorCents: 35_00, fixedPaymentCents: 100_00 },
      { type: 'callout', tone: 'info', title: 'Where extra payments go first', body: 'When you carry balances on several cards, paying extra on the highest APR first (the “avalanche” method) costs the least interest. Paying the smallest balance first (the “snowball” method) gives quicker wins. Both beat paying only minimums.' },
      { type: 'takeaways', items: ['Interest is charged daily on what you owe, so paying earlier in the cycle helps.', 'Minimum payments are designed to keep the account current, not to pay the debt off quickly.', 'A fixed payment well above the minimum cuts both time and interest dramatically.'] },
    ],
    check: {
      question: 'A $2,000 balance at 24% APR stays the same for a 30-day cycle and the grace period does not apply. About how much interest is charged?',
      options: [
        { id: 'a', label: '$480.00', correct: false, feedback: 'That is a full year of interest: $2,000 × 24%. A cycle is about a month.' },
        { id: 'b', label: '$39.45', correct: true, feedback: 'Right: $2,000 × 24% ÷ 365 × 30 days = $39.45.' },
        { id: 'c', label: '$4.80', correct: false, feedback: 'That uses 0.24% instead of 24%. The daily rate is 24% ÷ 365 ≈ 0.0658%.' },
      ],
    },
  },
  'pf-credit-utilization': {
    blocks: [
      { type: 'definition', term: 'Credit utilization', body: 'Balance ÷ credit limit. $500 owed on a $2,000 limit is 25% utilization.' },
      {
        type: 'example',
        title: 'Worked example: two cards',
        rows: [
          ['Card A: $900 of a $3,000 limit', '30%'],
          ['Card B: $100 of a $2,000 limit', '5%'],
          ['Overall: $1,000 of $5,000', '20%'],
        ],
        note: 'Scoring models can look at each card and at the overall figure.',
      },
      { type: 'explain', conceptId: 'credit-utilization' },
      { type: 'text', body: 'Issuers usually report the statement balance. If you pay a large purchase before the statement closes rather than after, the reported balance, and so the reported utilization, is lower, even though you spent the same.' },
      { type: 'callout', tone: 'info', title: 'No credit score here', body: 'Credit scores are calculated by private scoring models from many factors; payment history is usually the largest. Finance Sandbox shows utilization and on-time payments, but never invents a score.' },
      { type: 'takeaways', items: ['Utilization = balance ÷ limit, per card and overall.', 'Lower is generally better; under about 30% is a common rule of thumb.', 'Paying before the statement closes lowers the balance that gets reported.'] },
    ],
    check: {
      question: 'Your credit limit is $2,500 and your statement balance is $1,000. What is your utilization?',
      options: [
        { id: 'a', label: '4%', correct: false, feedback: 'Check the division: $1,000 ÷ $2,500 = 0.40.' },
        { id: 'b', label: '25%', correct: false, feedback: 'That would be $625 of $2,500.' },
        { id: 'c', label: '40%', correct: true, feedback: 'Right: $1,000 ÷ $2,500 = 40%, above the common 30% rule of thumb.' },
      ],
    },
  },
};
