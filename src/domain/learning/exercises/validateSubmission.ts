/**
 * Structural validation for first-paycheck plans. Plans arrive from the UI,
 * from saved drafts and (later) from a network request, so every field is
 * checked and a clean copy is returned; nothing unknown is carried through.
 *
 * This checks shape and bounds only. Whether a plan is financially sensible
 * is the evaluator's job, and a weak plan is still a valid submission.
 */
import { fail, ok, type Result } from '../../core/result';
import type { Cents } from '../../core/money';
import type { AllocationCategoryId, CustomLine, FirstPaycheckSubmission } from './firstPaycheck';
import { FIRST_PAYCHECK_CATEGORIES, FIRST_PAYCHECK_HINT_COUNT, FIRST_PAYCHECK_QUESTIONS } from './firstPaycheckRules';

/** Upper bound for any single monthly plan line ($1,000,000), far above any sensible plan. */
export const MAX_PLAN_LINE: Cents = 1_000_000_00;
export const MAX_CUSTOM_LINES = 12;
export const CUSTOM_LINE_NAME_MAX = 40;
export const RATIONALE_MAX_LENGTH = 2_000;
export const EMERGENCY_MONTHS_MIN = 1;
export const EMERGENCY_MONTHS_MAX = 6;

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isAmount = (v: unknown): v is Cents => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 && v <= MAX_PLAN_LINE;

export function validateFirstPaycheckSubmission(input: unknown): Result<FirstPaycheckSubmission> {
  if (!isRecord(input)) return fail('VALIDATION', 'The plan is missing or unreadable');

  if (!isRecord(input.allocations)) return fail('VALIDATION', 'The plan has no budget amounts', 'allocations');
  const allocations = {} as Record<AllocationCategoryId, Cents>;
  for (const category of FIRST_PAYCHECK_CATEGORIES) {
    const amount = input.allocations[category.id];
    if (!isAmount(amount)) return fail('INVALID_AMOUNT', `${category.label} must be a whole number of cents from $0 to $1,000,000`, category.id);
    allocations[category.id] = amount;
  }
  if (Object.keys(input.allocations).some((key) => !FIRST_PAYCHECK_CATEGORIES.some((c) => c.id === key))) {
    return fail('VALIDATION', 'The plan contains an unknown budget category', 'allocations');
  }

  if (!Array.isArray(input.customLines)) return fail('VALIDATION', 'Other budget lines are unreadable', 'customLines');
  if (input.customLines.length > MAX_CUSTOM_LINES) return fail('VALIDATION', `Use at most ${MAX_CUSTOM_LINES} other budget lines`, 'customLines');
  const customLines: CustomLine[] = [];
  for (const line of input.customLines) {
    if (!isRecord(line) || typeof line.id !== 'string' || !line.id || typeof line.name !== 'string') return fail('VALIDATION', 'An other budget line is unreadable', 'customLines');
    const name = line.name.trim();
    if (name.length < 2 || name.length > CUSTOM_LINE_NAME_MAX) return fail('VALIDATION', `Budget line names must be 2–${CUSTOM_LINE_NAME_MAX} characters`, 'customLines');
    if (line.group !== 'needs' && line.group !== 'wants') return fail('VALIDATION', `“${name}” must be a need or a want`, 'customLines');
    if (!isAmount(line.amount)) return fail('INVALID_AMOUNT', `${name} must be a whole number of cents from $0 to $1,000,000`, 'customLines');
    if (customLines.some((l) => l.id === line.id || l.name.toLowerCase() === name.toLowerCase())) return fail('VALIDATION', `“${name}” appears more than once`, 'customLines');
    customLines.push({ id: line.id, name, group: line.group, amount: line.amount });
  }

  const months = input.emergencyTargetMonths;
  if (typeof months !== 'number' || !Number.isInteger(months) || months < EMERGENCY_MONTHS_MIN || months > EMERGENCY_MONTHS_MAX) {
    return fail('VALIDATION', `The emergency-fund target must be ${EMERGENCY_MONTHS_MIN}–${EMERGENCY_MONTHS_MAX} months`, 'emergencyTargetMonths');
  }

  if (!isRecord(input.answers)) return fail('VALIDATION', 'Reasoning answers are unreadable', 'answers');
  const answers: Record<string, string> = {};
  for (const [questionId, optionId] of Object.entries(input.answers)) {
    const options = Object.hasOwn(FIRST_PAYCHECK_QUESTIONS, questionId) ? FIRST_PAYCHECK_QUESTIONS[questionId] : undefined;
    if (!options) return fail('VALIDATION', 'An answer refers to an unknown question', 'answers');
    if (typeof optionId !== 'string' || !options.includes(optionId)) return fail('VALIDATION', 'An answer is not one of the listed options', questionId);
    answers[questionId] = optionId;
  }

  if (typeof input.rationale !== 'string') return fail('VALIDATION', 'The trade-off explanation is unreadable', 'rationale');
  if (input.rationale.length > RATIONALE_MAX_LENGTH) return fail('VALIDATION', `Keep the trade-off explanation under ${RATIONALE_MAX_LENGTH.toLocaleString('en-US')} characters`, 'rationale');

  const hints = input.hintsUsed;
  if (typeof hints !== 'number' || !Number.isInteger(hints) || hints < 0 || hints > FIRST_PAYCHECK_HINT_COUNT) return fail('VALIDATION', 'The hint count is invalid', 'hintsUsed');

  return ok({ allocations, customLines, emergencyTargetMonths: months, answers, rationale: input.rationale, hintsUsed: hints });
}
