/**
 * The rules a portfolio plan must follow, kept apart from the scenario text
 * (./portfolioChallenge) so saving a draft can validate a plan without
 * loading the whole exercise. A test checks the two agree.
 */
import { formatMoney, type Cents } from '../../core/money';
import { fail, ok, type Result } from '../../core/result';

export const PORTFOLIO_VERSION = 1;
export const PORTFOLIO_TITLE = 'Build a Diversified Portfolio';
export const PORTFOLIO_CAPITAL: Cents = 25_000_00;
export const PORTFOLIO_INSTRUMENT_IDS: readonly string[] = ['SBXT', 'SBXL', 'SBXI', 'SBXB', 'SBXM', 'LRKS', 'MDWB'];
/** Reasoning question ids and their option ids. */
export const PORTFOLIO_QUESTIONS: Readonly<Record<string, readonly string[]>> = { diversify: ['a', 'b', 'c'], panic: ['a', 'b', 'c'], rebalance: ['a', 'b', 'c'] };
export const PORTFOLIO_HINT_COUNT = 3;

/** What the investor does at the low point of the drop. */
export type DropResponse = 'hold' | 'rebalance' | 'sell_to_cash';

export interface PortfolioSubmission {
  /** Dollars to invest in each instrument, by instrument id. Anything not allocated stays as brokerage cash. */
  allocations: Record<string, Cents>;
  dropResponse: DropResponse;
  answers: Record<string, string>;
  rationale: string;
  hintsUsed: number;
}

export const PORTFOLIO_LIMITS = {
  rationaleMax: 2_000,
  /** Largest amount a saved draft may hold for one investment, while the learner is still adjusting. */
  draftLineMax: 1_000_000_00,
} as const;

export function emptyPortfolioSubmission(): PortfolioSubmission {
  return { allocations: {}, dropResponse: 'hold', answers: {}, rationale: '', hintsUsed: 0 };
}

/** Total dollars allocated across instruments. */
export function totalAllocated(submission: Pick<PortfolioSubmission, 'allocations'>): Cents {
  return Object.values(submission.allocations).reduce((t, v) => t + v, 0);
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/**
 * Shape and bounds check; returns a clean copy. A risky portfolio is still a
 * valid one. A draft may add up to more than the money available while the
 * learner is still adjusting; a submission may not.
 */
export function validatePortfolioSubmission(input: unknown, options: { draft?: boolean } = {}): Result<PortfolioSubmission> {
  const lineMax = options.draft ? PORTFOLIO_LIMITS.draftLineMax : PORTFOLIO_CAPITAL;
  if (!isRecord(input)) return fail('VALIDATION', 'The plan is missing or unreadable');
  if (!isRecord(input.allocations)) return fail('VALIDATION', 'The investments are unreadable', 'allocations');
  const allocations: Record<string, Cents> = {};
  for (const [instrumentId, amount] of Object.entries(input.allocations)) {
    if (!PORTFOLIO_INSTRUMENT_IDS.includes(instrumentId)) return fail('VALIDATION', 'An investment is not one of the listed choices', 'allocations');
    if (typeof amount !== 'number' || !Number.isSafeInteger(amount) || amount < 0 || amount > lineMax) return fail('INVALID_AMOUNT', `Enter an amount from $0 to ${formatMoney(lineMax)}`, instrumentId);
    if (amount > 0) allocations[instrumentId] = amount;
  }
  if (!options.draft && totalAllocated({ allocations }) > PORTFOLIO_CAPITAL) return fail('INVALID_AMOUNT', 'The amounts add up to more than the money available', 'allocations');
  const response = input.dropResponse;
  if (response !== 'hold' && response !== 'rebalance' && response !== 'sell_to_cash') return fail('VALIDATION', 'Choose what to do if the market drops', 'dropResponse');
  if (!isRecord(input.answers)) return fail('VALIDATION', 'Reasoning answers are unreadable', 'answers');
  const answers: Record<string, string> = {};
  for (const [questionId, optionId] of Object.entries(input.answers)) {
    const options = PORTFOLIO_QUESTIONS[questionId];
    if (!options) return fail('VALIDATION', 'An answer refers to an unknown question', 'answers');
    if (typeof optionId !== 'string' || !options.includes(optionId)) return fail('VALIDATION', 'An answer is not one of the listed options', questionId);
    answers[questionId] = optionId;
  }
  if (typeof input.rationale !== 'string') return fail('VALIDATION', 'The explanation is unreadable', 'rationale');
  if (input.rationale.length > PORTFOLIO_LIMITS.rationaleMax) return fail('VALIDATION', 'Keep the explanation under 2,000 characters', 'rationale');
  const hints = input.hintsUsed;
  if (typeof hints !== 'number' || !Number.isInteger(hints) || hints < 0 || hints > PORTFOLIO_HINT_COUNT) return fail('VALIDATION', 'The hint count is invalid', 'hintsUsed');
  return ok({ allocations, dropResponse: response, answers, rationale: input.rationale, hintsUsed: hints });
}
