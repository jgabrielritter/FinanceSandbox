/**
 * Exercise: Managing Your First Paycheck (data-driven definition).
 * Scenario mode: controlled hypothetical. Every figure below is fictional
 * scenario data chosen for teaching and is displayed with its assumptions.
 */
import type { SimDate } from '../../core/dates';
import type { Cents } from '../../core/money';
import { estimateTakeHome } from '../../paycheck/takeHome';
import { levelPayment } from '../../lending/amortization';
import { FIRST_PAYCHECK_EXERCISE_ID, FIRST_PAYCHECK_MODULE_ID } from '../curriculum';
import type { KnowledgeCheckOption, SkillId } from '../types';
import { FIRST_PAYCHECK_TITLE, FIRST_PAYCHECK_VERSION } from './firstPaycheckRules';

export type AllocationCategoryId = 'housing' | 'utilities' | 'groceries' | 'transportation' | 'debt' | 'emergency' | 'discretionary';

export interface AllocationOption {
  label: string;
  amount: Cents;
  note: string;
}

export interface AllocationCategory {
  id: AllocationCategoryId;
  label: string;
  group: 'needs' | 'debt' | 'savings' | 'wants';
  description: string;
  hint: string;
  options?: AllocationOption[];
}

export interface ReasoningQuestion {
  id: string;
  prompt: string;
  skill: SkillId;
  options: KnowledgeCheckOption[];
}

export interface FirstPaycheckDefinition {
  id: string;
  version: number;
  moduleId: string;
  title: string;
  difficulty: 'beginner';
  objectives: string[];
  prerequisites: string[];
  scenarioMode: 'hypothetical';
  persona: { name: string; description: string };
  grossAnnual: Cents;
  month: string;
  startDate: SimDate;
  assumptions: string[];
  startingSavings: Cents;
  studentLoan: { balance: Cents; aprBps: number; termMonths: number; minimumPayment: Cents; interestPaidThrough: SimDate };
  creditCard: { limit: Cents; aprBps: number };
  surpriseExpense: { day: number; amount: Cents; description: string };
  categories: AllocationCategory[];
  reasoning: ReasoningQuestion[];
  rationaleMinLength: number;
  hints: string[];
}

const GROSS = 65_000_00;
const LOAN_BALANCE = 22_000_00;
const LOAN_APR = 550;

export const FIRST_PAYCHECK: FirstPaycheckDefinition = {
  id: FIRST_PAYCHECK_EXERCISE_ID,
  version: FIRST_PAYCHECK_VERSION,
  moduleId: FIRST_PAYCHECK_MODULE_ID,
  title: FIRST_PAYCHECK_TITLE,
  difficulty: 'beginner',
  objectives: [
    'Estimate take-home pay from a gross salary',
    'Allocate monthly income across needs, debt, savings and wants',
    'Plan an emergency fund and estimate how long it takes to build',
    'Explain the trade-offs behind your choices',
  ],
  prerequisites: ['pf-gross-vs-net', 'pf-monthly-budget', 'pf-emergency-fund', 'pf-tradeoffs'],
  scenarioMode: 'hypothetical',
  persona: {
    name: 'Jordan',
    description: 'Jordan (fictional) just started a first full-time job paying $65,000 a year, has a federal-style student loan, $300 in savings and a new credit card that has never been used.',
  },
  grossAnnual: GROSS,
  month: '2027-01',
  startDate: '2027-01-01',
  assumptions: [
    'Take-home pay uses the simplified single-filer estimate shown in the lesson (not tax advice).',
    'For simplicity, one month of take-home pay arrives on January 1 instead of two biweekly paychecks.',
    'Housing and transportation options are fictional quotes for a mid-sized city.',
    'The student loan accrues simple daily interest (actual/365). The credit card is only used if checking cannot cover a cost.',
    'A single unexpected expense occurs mid-month. Its timing and size are fixed so attempts can be compared fairly.',
    'This exercise uses isolated challenge accounts. Nothing here changes your persistent simulated profile.',
  ],
  startingSavings: 300_00,
  studentLoan: {
    balance: LOAN_BALANCE,
    aprBps: LOAN_APR,
    termMonths: 120,
    minimumPayment: levelPayment(LOAN_BALANCE, LOAN_APR, 120),
    interestPaidThrough: '2026-12-05',
  },
  creditCard: { limit: 2_000_00, aprBps: 2499 },
  surpriseExpense: { day: 18, amount: 650_00, description: 'Urgent dental visit (unexpected)' },
  categories: [
    {
      id: 'housing',
      label: 'Housing',
      group: 'needs',
      description: 'Rent including renter’s insurance.',
      hint: 'A common benchmark keeps housing near 30% of gross income (about $1,625 here). Lower housing costs free money for goals; higher costs may buy space, privacy or a shorter commute.',
      options: [
        { label: 'Shared two-bedroom (your half)', amount: 950_00, note: 'Lowest cost; less privacy.' },
        { label: 'Studio apartment', amount: 1_250_00, note: 'Your own space at a moderate cost.' },
        { label: 'One-bedroom near downtown', amount: 1_550_00, note: 'More space and a short commute.' },
      ],
    },
    { id: 'utilities', label: 'Utilities & phone', group: 'needs', description: 'Electricity, internet and mobile phone.', hint: 'Single renters often spend $150–$250 a month on utilities and phone, depending on the climate and plans.' },
    { id: 'groceries', label: 'Groceries', group: 'needs', description: 'Food and household basics cooked at home.', hint: 'Cooking at home is usually far cheaper than eating out. Many single adults spend $300–$500 a month.' },
    {
      id: 'transportation',
      label: 'Transportation',
      group: 'needs',
      description: 'Getting to work and around town.',
      hint: 'Car costs include more than a loan payment: insurance, fuel, parking and maintenance.',
      options: [
        { label: 'Transit pass', amount: 95_00, note: 'Cheapest; depends on routes.' },
        { label: 'Bike + occasional rideshare', amount: 60_00, note: 'Low cost; weather-dependent.' },
        { label: 'Used car (payment, insurance, fuel)', amount: 540_00, note: 'Flexible; most expensive.' },
      ],
    },
    { id: 'debt', label: 'Student loan payment', group: 'debt', description: 'Required minimum payment on the $22,000 loan at 5.50% APR.', hint: 'The minimum payment is required. Anything above it reduces principal faster and saves interest.' },
    { id: 'emergency', label: 'Emergency savings', group: 'savings', description: 'Transferred to savings at the start of the month (“pay yourself first”).', hint: 'Saving first makes it happen before discretionary spending absorbs it.' },
    { id: 'discretionary', label: 'Discretionary spending', group: 'wants', description: 'Dining out, entertainment, subscriptions, shopping, travel.', hint: 'Wants are important for a sustainable plan — just decide on them deliberately.' },
  ],
  reasoning: [
    {
      id: 'housing-tradeoff',
      skill: 'financial-reasoning',
      prompt: 'Jordan is choosing between the studio ($1,250) and the one-bedroom ($1,550). Which statement best describes the trade-off?',
      options: [
        { id: 'a', label: 'The one-bedroom is always the wrong choice because it costs more', correct: false, feedback: 'Not necessarily. Space and commute have real value — the question is what Jordan gives up to pay for them.' },
        { id: 'b', label: 'The extra $300 a month ($3,600 a year) has to come from savings, debt payoff or wants', correct: true, feedback: 'Exactly. Framing the difference as an annual opportunity cost makes the trade-off concrete.' },
        { id: 'c', label: 'Rent does not matter as long as Jordan earns $65,000', correct: false, feedback: 'Housing is usually the largest expense; it shapes everything else in the budget.' },
      ],
    },
    {
      id: 'surprise-expense',
      skill: 'saving',
      prompt: 'An unexpected $650 bill arrives and Jordan has no emergency savings. What is the most likely consequence?',
      options: [
        { id: 'a', label: 'It goes on the credit card, where it may accrue interest at about 25% APR', correct: true, feedback: 'Right. Without a cash buffer, surprises often become expensive debt.' },
        { id: 'b', label: 'Nothing — surprise bills can always be postponed', correct: false, feedback: 'Some bills can be negotiated, but many cannot be postponed without fees or consequences.' },
        { id: 'c', label: 'The student loan payment covers it', correct: false, feedback: 'Loan payments go to the lender; they cannot be redirected to other bills.' },
      ],
    },
    {
      id: 'gross-net',
      skill: 'income-literacy',
      prompt: 'Why can’t Jordan plan to spend $5,417 a month ($65,000 ÷ 12)?',
      options: [
        { id: 'a', label: 'Because some of the salary is paid as a year-end bonus', correct: false, feedback: 'The scenario has no bonus. The gap is due to withholding.' },
        { id: 'b', label: 'Because taxes and payroll deductions are withheld before pay arrives', correct: true, feedback: 'Correct. Jordan’s estimated take-home pay is about $4,359 a month.' },
        { id: 'c', label: 'Because the employer pays only 11 months per year', correct: false, feedback: 'Salaries are typically spread evenly across the year.' },
      ],
    },
  ],
  rationaleMinLength: 60,
  hints: [
    'Start with take-home pay, then fill in needs and the minimum loan payment before wants.',
    'Use the “left to assign” figure to see whether your plan fits your income.',
    'Essential expenses (housing, utilities, groceries, transportation and minimum debt payment) determine your emergency-fund target.',
  ],
};

export function firstPaycheckTakeHome() {
  return estimateTakeHome(FIRST_PAYCHECK.grossAnnual);
}

export interface CustomLine {
  id: string;
  name: string;
  group: 'needs' | 'wants';
  amount: Cents;
}

export interface FirstPaycheckSubmission {
  allocations: Record<AllocationCategoryId, Cents>;
  customLines: CustomLine[];
  emergencyTargetMonths: number;
  answers: Record<string, string>;
  rationale: string;
  hintsUsed: number;
}

export function emptySubmission(): FirstPaycheckSubmission {
  return {
    allocations: { housing: 0, utilities: 0, groceries: 0, transportation: 0, debt: FIRST_PAYCHECK.studentLoan.minimumPayment, emergency: 0, discretionary: 0 },
    customLines: [],
    emergencyTargetMonths: 3,
    answers: {},
    rationale: '',
    hintsUsed: 0,
  };
}

/** Plan arithmetic shared by the UI preview and the evaluator. */
export interface PlanSummary {
  takeHome: Cents;
  totalPlanned: Cents;
  surplus: Cents;
  essentials: Cents;
  needs: Cents;
  wants: Cents;
  savings: Cents;
  debt: Cents;
  emergencyTarget: Cents;
  /** Months to reach the emergency target from starting savings; null if never at this rate. */
  monthsToTarget: number | null;
}

export function summarizePlan(submission: FirstPaycheckSubmission, definition: FirstPaycheckDefinition = FIRST_PAYCHECK): PlanSummary {
  const a = submission.allocations;
  const customNeeds = submission.customLines.filter((l) => l.group === 'needs').reduce((t, l) => t + l.amount, 0);
  const customWants = submission.customLines.filter((l) => l.group === 'wants').reduce((t, l) => t + l.amount, 0);
  const needs = a.housing + a.utilities + a.groceries + a.transportation + customNeeds;
  const debt = a.debt;
  const savings = a.emergency;
  const wants = a.discretionary + customWants;
  const totalPlanned = needs + debt + savings + wants;
  const takeHome = estimateTakeHome(definition.grossAnnual).netMonthly;
  const essentials = needs + Math.min(debt, definition.studentLoan.minimumPayment);
  const emergencyTarget = essentials * Math.max(0, submission.emergencyTargetMonths);
  const remaining = Math.max(0, emergencyTarget - definition.startingSavings);
  const monthsToTarget = remaining === 0 ? 0 : savings > 0 ? Math.ceil(remaining / savings) : null;
  return { takeHome, totalPlanned, surplus: takeHome - totalPlanned, essentials, needs, wants, savings, debt, emergencyTarget, monthsToTarget };
}
