/**
 * Unsubmitted exercise work. A draft holds the learner's plan and where they
 * were in the exercise so they can leave and come back. Drafts never touch the
 * ledger: nothing is simulated or scored until the plan is submitted.
 */
import { fail, ok, type Result } from '../core/result';
import type { FirstPaycheckSubmission } from './exercises/firstPaycheck';
import { FIRST_PAYCHECK_VERSION } from './exercises/firstPaycheckRules';
import { FIRST_PAYCHECK_EXERCISE_ID } from './curriculum';
import { validateFirstPaycheckSubmission } from './exercises/validateSubmission';
import { CARD_PAYDOWN_VERSION, validateCardPaydownSubmission, type CardPaydownSubmission } from './exercises/cardPaydownRules';
import { PORTFOLIO_VERSION, validatePortfolioSubmission, type PortfolioSubmission } from './exercises/portfolioRules';
import { CARD_PAYDOWN_EXERCISE_ID, PORTFOLIO_EXERCISE_ID } from './curriculum';

export interface ExerciseDraft {
  exerciseId: string;
  /** Exercise definition version the plan was written against. */
  exerciseVersion: number;
  submission: FirstPaycheckSubmission | CardPaydownSubmission | PortfolioSubmission;
  /** Step the learner was on, and the furthest step reached. The page clamps both on restore. */
  step: number;
  maxStep: number;
  /** When the learner began this attempt; kept so the attempt records its real start. */
  startedAt: string;
  savedAt: string;
  /** Number of the earlier attempt this draft revises, if it started from "Revise this plan". */
  basedOnAttempt?: number;
}

export interface DraftInput {
  submission: unknown;
  step: number;
  maxStep: number;
  startedAt: string;
  basedOnAttempt?: number;
}

/** Generous bound on step positions; exercises have far fewer steps. */
export const MAX_DRAFT_STEP = 20;

/** Exercises that accept drafts, with the definition version a draft must match. */
const DRAFTABLE: Record<string, { version: number; validate: (submission: unknown) => Result<FirstPaycheckSubmission | CardPaydownSubmission | PortfolioSubmission> }> = {
  [FIRST_PAYCHECK_EXERCISE_ID]: { version: FIRST_PAYCHECK_VERSION, validate: (s) => validateFirstPaycheckSubmission(s) },
  [CARD_PAYDOWN_EXERCISE_ID]: { version: CARD_PAYDOWN_VERSION, validate: (s) => validateCardPaydownSubmission(s) },
  [PORTFOLIO_EXERCISE_ID]: { version: PORTFOLIO_VERSION, validate: (s) => validatePortfolioSubmission(s, { draft: true }) },
};

const isStep = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= MAX_DRAFT_STEP;
const isTimestamp = (v: unknown): v is string => typeof v === 'string' && v.length <= 40 && !Number.isNaN(Date.parse(v));

/** Validates draft input from the page and returns the draft to store. */
export function buildDraft(exerciseId: string, input: DraftInput, savedAt: string): Result<ExerciseDraft> {
  const exercise = DRAFTABLE[exerciseId];
  if (!exercise) return fail('NOT_FOUND', 'This exercise does not save drafts');
  if (!isStep(input.step) || !isStep(input.maxStep) || input.step > input.maxStep) return fail('VALIDATION', 'The exercise step is invalid', 'step');
  if (!isTimestamp(input.startedAt)) return fail('VALIDATION', 'The attempt start time is invalid', 'startedAt');
  if (input.basedOnAttempt !== undefined && (!Number.isInteger(input.basedOnAttempt) || input.basedOnAttempt < 1)) return fail('VALIDATION', 'The revised attempt number is invalid', 'basedOnAttempt');
  const submission = exercise.validate(input.submission);
  if (!submission.ok) return submission;
  return ok({
    exerciseId,
    exerciseVersion: exercise.version,
    submission: submission.value,
    step: input.step,
    maxStep: input.maxStep,
    startedAt: input.startedAt,
    savedAt,
    ...(input.basedOnAttempt !== undefined ? { basedOnAttempt: input.basedOnAttempt } : {}),
  });
}

/** True when two drafts hold the same work (ignoring when they were saved). */
export function sameDraftContent(a: ExerciseDraft, b: ExerciseDraft): boolean {
  const content = (d: ExerciseDraft) => JSON.stringify([d.exerciseId, d.exerciseVersion, d.submission, d.step, d.maxStep, d.startedAt, d.basedOnAttempt ?? null]);
  return content(a) === content(b);
}

/**
 * Re-checks stored drafts when saved data is loaded. Drafts written for an
 * older exercise version, or that no longer pass validation, are dropped: a
 * plan built against different rules would be scored unfairly.
 */
export function sanitizeDrafts(stored: unknown): { drafts: Record<string, ExerciseDraft>; dropped: string[] } {
  const drafts: Record<string, ExerciseDraft> = {};
  const dropped: string[] = [];
  if (typeof stored !== 'object' || stored === null || Array.isArray(stored)) return { drafts, dropped };
  for (const [exerciseId, value] of Object.entries(stored)) {
    const draft = value as Partial<ExerciseDraft> | null;
    const exercise = DRAFTABLE[exerciseId];
    if (!exercise || !draft || draft.exerciseVersion !== exercise.version || !isTimestamp(draft.savedAt)) {
      dropped.push(exerciseId);
      continue;
    }
    const rebuilt = buildDraft(exerciseId, { submission: draft.submission, step: draft.step as number, maxStep: draft.maxStep as number, startedAt: draft.startedAt as string, basedOnAttempt: draft.basedOnAttempt }, draft.savedAt);
    if (rebuilt.ok) drafts[exerciseId] = rebuilt.value;
    else dropped.push(exerciseId);
  }
  return { drafts, dropped };
}
