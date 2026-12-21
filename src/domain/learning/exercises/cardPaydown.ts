/**
 * Exercise: Pay Down a Credit Card (data-driven definition).
 * Scenario mode: controlled hypothetical. Every figure is fictional scenario
 * data chosen for teaching and is shown to the learner with its assumptions.
 */
import type { SimDate } from '../../core/dates';
import type { Cents } from '../../core/money';
import { CARD_PAYDOWN_EXERCISE_ID, CREDIT_CARDS_MODULE_ID } from '../curriculum';
import type { KnowledgeCheckOption, SkillId } from '../types';
import { CARD_PAYDOWN_TITLE, CARD_PAYDOWN_VERSION } from './cardPaydownRules';

export {
  CARD_PAYDOWN_LIMITS,
  emptyCardPaydownSubmission,
  validateCardPaydownSubmission,
  type CardPaydownSubmission,
  type EverydaySpending,
  type PaymentPlan,
  type PaymentTiming,
} from './cardPaydownRules';

export interface CardPaydownDefinition {
  id: string;
  version: number;
  moduleId: string;
  title: string;
  difficulty: 'beginner';
  objectives: string[];
  persona: { name: string; description: string };
  assumptions: string[];
  /** First day of the scenario; the opening statement closed the day before. */
  startDate: SimDate;
  months: number;
  card: { balance: Cents; limit: Cents; aprBps: number; minimumFloor: Cents };
  startingChecking: Cents;
  monthlyTakeHome: Cents;
  /** Rent, utilities, phone, insurance and loan payments, paid from checking on day 3. */
  monthlyEssentials: Cents;
  /** Groceries and fuel, in three equal purchases on days 7, 14 and 21. */
  monthlyEveryday: Cents;
  reasoning: Array<{ id: string; prompt: string; skill: SkillId; options: KnowledgeCheckOption[] }>;
  rationaleMinLength: number;
  hints: string[];
}

export const CARD_PAYDOWN: CardPaydownDefinition = {
  id: CARD_PAYDOWN_EXERCISE_ID,
  version: CARD_PAYDOWN_VERSION,
  moduleId: CREDIT_CARDS_MODULE_ID,
  title: CARD_PAYDOWN_TITLE,
  difficulty: 'beginner',
  objectives: [
    'Never miss a minimum payment',
    'Keep interest costs low while carrying a balance',
    'Reduce the balance and the utilization that gets reported',
    'Keep a cash cushion for the unexpected',
  ],
  persona: {
    name: 'Alex',
    description: 'Alex (fictional) has $1,800 on a credit card after a costly move. The latest statement just arrived. Alex earns $3,400 a month after taxes and wants a plan for the next three months.',
  },
  assumptions: [
    'Controlled hypothetical scenario: February to April 2027, with fictional figures.',
    'Take-home pay of $3,400 arrives in checking on the 1st of each month.',
    'Essentials of $2,350 (rent, utilities, phone, insurance and a loan payment) are paid from checking on the 3rd.',
    'Groceries and fuel cost $450 a month, in three purchases on the 7th, 14th and 21st.',
    'The card follows the same statement rules as your own simulated card: calendar-month cycles, payment due 25 days after the statement closes, interest on the average daily balance unless the previous statement was paid in full, and a $30 late fee capped at the minimum due.',
    'No other surprises: this exercise isolates the card decision.',
  ],
  startDate: '2027-02-01',
  months: 3,
  card: { balance: 1_800_00, limit: 3_000_00, aprBps: 2499, minimumFloor: 35_00 },
  startingChecking: 1_200_00,
  monthlyTakeHome: 3_400_00,
  monthlyEssentials: 2_350_00,
  monthlyEveryday: 450_00,
  reasoning: [
    {
      id: 'grace',
      prompt: 'If Alex pays only part of a statement, why do new grocery purchases on the card start costing interest?',
      skill: 'credit-management',
      options: [
        { id: 'a', label: 'They don’t: new purchases are always interest-free until the next due date', correct: false, feedback: 'Only while the previous statement was paid in full. Leave part unpaid and the grace period ends.' },
        { id: 'b', label: 'Leaving part of the statement unpaid ends the grace period, so every day’s balance, purchases included, is charged interest', correct: true, feedback: 'Right. That is why carrying a balance makes everyday card spending more expensive.' },
        { id: 'c', label: 'Grocery purchases have a higher APR than other purchases', correct: false, feedback: 'The card has one purchase APR. The cost comes from losing the grace period.' },
      ],
    },
    {
      id: 'timing',
      prompt: 'When Alex is carrying a balance, why does paying soon after the statement arrives cost less than paying the same amount on the due date?',
      skill: 'credit-management',
      options: [
        { id: 'a', label: 'Interest is charged on the average daily balance, so a lower balance for more days of the cycle means less interest', correct: true, feedback: 'Exactly. The same dollars, paid 20 days earlier, sit on the balance for 20 fewer days.' },
        { id: 'b', label: 'Issuers give a discount for early payments', correct: false, feedback: 'There is no discount. The saving comes from the daily balance being lower for longer.' },
        { id: 'c', label: 'It doesn’t matter when you pay, only how much', correct: false, feedback: 'With a balance carried, timing changes the average daily balance and so the interest.' },
      ],
    },
    {
      id: 'utilization',
      prompt: 'Alex’s statement shows $1,800 owed on a $3,000 limit. What utilization is likely reported?',
      skill: 'credit-management',
      options: [
        { id: 'a', label: '18%', correct: false, feedback: '$1,800 ÷ $3,000 = 0.60, which is 60%.' },
        { id: 'b', label: '60%', correct: true, feedback: 'Right: well above the common 30% rule of thumb.' },
        { id: 'c', label: '30%', correct: false, feedback: 'That would be $900 of $3,000.' },
      ],
    },
  ],
  rationaleMinLength: 60,
  hints: [
    'Every payment must be at least the minimum on time. That alone avoids late fees, but not interest.',
    'Interest stops for good only once a full statement balance is paid by its due date.',
    'Alex has about $600 a month left after essentials and everyday spending, plus $1,200 already in checking. How much of that can go to the card while keeping a cushion?',
  ],
};
