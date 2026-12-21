/**
 * The rules a card paydown plan must follow, kept apart from the scenario
 * text (./cardPaydown) so saving a draft can validate a plan without loading
 * the whole exercise. A test checks the two agree.
 */
import type { Cents } from '../../core/money';
import { fail, ok, type Result } from '../../core/result';

export const CARD_PAYDOWN_VERSION = 1;
export const CARD_PAYDOWN_TITLE = 'Pay Down a Credit Card';
/** Reasoning question ids and their option ids. */
export const CARD_PAYDOWN_QUESTIONS: Readonly<Record<string, readonly string[]>> = { grace: ['a', 'b', 'c'], timing: ['a', 'b', 'c'], utilization: ['a', 'b', 'c'] };
export const CARD_PAYDOWN_HINT_COUNT = 3;

export type PaymentPlan = 'minimum' | 'fixed' | 'statement';
export type PaymentTiming = 'after_statement' | 'due_date';
export type EverydaySpending = 'card' | 'debit';

export interface CardPaydownSubmission {
  plan: PaymentPlan;
  /** Monthly amount for the fixed plan (never less than the minimum is paid). */
  fixedAmount: Cents;
  timing: PaymentTiming;
  everyday: EverydaySpending;
  /** Checking balance to keep untouched; payments above the minimum only use money above it. */
  buffer: Cents;
  answers: Record<string, string>;
  rationale: string;
  hintsUsed: number;
}

export function emptyCardPaydownSubmission(): CardPaydownSubmission {
  return { plan: 'minimum', fixedAmount: 300_00, timing: 'due_date', everyday: 'card', buffer: 500_00, answers: {}, rationale: '', hintsUsed: 0 };
}

export const CARD_PAYDOWN_LIMITS = {
  maxAmount: 100_000_00 as Cents,
  rationaleMax: 2_000,
} as const;

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isAmount = (v: unknown): v is Cents => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 && v <= CARD_PAYDOWN_LIMITS.maxAmount;

/** Shape and bounds check; returns a clean copy. A risky plan is still a valid one. */
export function validateCardPaydownSubmission(input: unknown): Result<CardPaydownSubmission> {
  if (!isRecord(input)) return fail('VALIDATION', 'The plan is missing or unreadable');
  const { plan, timing, everyday } = input;
  if (plan !== 'minimum' && plan !== 'fixed' && plan !== 'statement') return fail('VALIDATION', 'Choose a payment plan', 'plan');
  if (!isAmount(input.fixedAmount)) return fail('INVALID_AMOUNT', 'Enter a monthly payment from $0 to $100,000', 'fixedAmount');
  if (plan === 'fixed' && input.fixedAmount <= 0) return fail('INVALID_AMOUNT', 'Enter the fixed monthly payment', 'fixedAmount');
  if (timing !== 'after_statement' && timing !== 'due_date') return fail('VALIDATION', 'Choose when to pay', 'timing');
  if (everyday !== 'card' && everyday !== 'debit') return fail('VALIDATION', 'Choose how to pay for groceries and fuel', 'everyday');
  if (!isAmount(input.buffer)) return fail('INVALID_AMOUNT', 'Enter a cushion from $0 to $100,000', 'buffer');
  if (!isRecord(input.answers)) return fail('VALIDATION', 'Reasoning answers are unreadable', 'answers');
  const answers: Record<string, string> = {};
  for (const [questionId, optionId] of Object.entries(input.answers)) {
    const options = CARD_PAYDOWN_QUESTIONS[questionId];
    if (!options) return fail('VALIDATION', 'An answer refers to an unknown question', 'answers');
    if (typeof optionId !== 'string' || !options.includes(optionId)) return fail('VALIDATION', 'An answer is not one of the listed options', questionId);
    answers[questionId] = optionId;
  }
  if (typeof input.rationale !== 'string') return fail('VALIDATION', 'The explanation is unreadable', 'rationale');
  if (input.rationale.length > CARD_PAYDOWN_LIMITS.rationaleMax) return fail('VALIDATION', 'Keep the explanation under 2,000 characters', 'rationale');
  const hints = input.hintsUsed;
  if (typeof hints !== 'number' || !Number.isInteger(hints) || hints < 0 || hints > CARD_PAYDOWN_HINT_COUNT) return fail('VALIDATION', 'The hint count is invalid', 'hintsUsed');
  return ok({ plan, fixedAmount: input.fixedAmount, timing, everyday, buffer: input.buffer, answers, rationale: input.rationale, hintsUsed: hints });
}
