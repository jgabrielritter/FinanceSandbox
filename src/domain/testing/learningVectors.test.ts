/// <reference types="node" />
/**
 * Golden vectors for the native Swift learning engine (lessons, progress,
 * exercises), plus the learning catalogue the Swift app bundles.
 *
 * The catalogue (curriculum, lesson text, knowledge checks, explanations,
 * focus options and exercise definitions) is content, not logic, so the Swift
 * app reads it from apple/Sources/FinanceDomain/Resources/LearningCatalog.json,
 * generated here. There is one copy of the content to edit: the TypeScript
 * files. The scoring and simulation rules are ported to Swift and checked
 * against the vectors below.
 *
 * Regenerate after an intended change:
 *   WRITE_SWIFT_VECTORS=1 npx vitest run src/domain/testing/learningVectors.test.ts
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { DIVISIONS, LESSONS, CARD_PAYDOWN_EXERCISE_ID, FIRST_PAYCHECK_EXERCISE_ID, PORTFOLIO_EXERCISE_ID } from '../learning/curriculum';
import { CONTENT as FIRST_PAYCHECK_CONTENT } from '../learning/lessons/firstPaycheck';
import { CONTENT as BANKING_CONTENT } from '../learning/lessons/everydayBanking';
import { CONTENT as CREDIT_CONTENT } from '../learning/lessons/creditCards';
import { CONTENT as INVESTING_CONTENT } from '../learning/lessons/investingFoundations';
import { CONTENT as PORTFOLIO_CONTENT } from '../learning/lessons/portfolio';
import { EXPLANATIONS } from '../learning/explanations';
import { FOCUS_OPTIONS, type FocusArea } from '../learning/focus';
import { MASTERY_LABELS } from '../learning/exercises/mastery';
import { SKILLS, computeAchievements, computeRecommendations, computeSkillMastery, completedLessonCount, divisionProgress, emptyLearningState, type ExerciseAttempt, type LearningState } from '../learning/progress';
import { FIRST_PAYCHECK, emptySubmission, summarizePlan, type FirstPaycheckSubmission } from '../learning/exercises/firstPaycheck';
import { validateFirstPaycheckSubmission } from '../learning/exercises/validateSubmission';
import { simulateFirstPaycheckMonth } from '../learning/exercises/simulateMonth';
import { evaluateFirstPaycheck } from '../learning/exercises/evaluateFirstPaycheck';
import { CARD_PAYDOWN, emptyCardPaydownSubmission, validateCardPaydownSubmission, type CardPaydownSubmission } from '../learning/exercises/cardPaydown';
import { previewCardPlan, simulateCardPaydown } from '../learning/exercises/simulateCardPaydown';
import { evaluateCardPaydown, minimumOnlyBaseline } from '../learning/exercises/evaluateCardPaydown';
import { DROP_RESPONSE_LABELS, PORTFOLIO_CHALLENGE, emptyPortfolioSubmission, validatePortfolioSubmission, type PortfolioSubmission } from '../learning/exercises/portfolioChallenge';
import { portfolioMix } from '../learning/exercises/portfolioMix';
import { compareDropResponses, previewPortfolio, simulatePortfolio } from '../learning/exercises/simulatePortfolio';
import { evaluatePortfolio } from '../learning/exercises/evaluatePortfolio';
import { scratchLedger } from '../learning/exercises/scratchLedger';
import { buildDraft, sanitizeDrafts } from '../learning/drafts';
import { ASSET_CLASS_LABELS } from '../scenarios/marketData';
import { formatPercentFromBps } from '../core/money';
import type { LedgerState } from '../ledger/types';

const OUT_DIR = resolve(process.cwd(), 'apple/Tests/ConformanceTests/Vectors') + '/';
const CATALOG_DIR = resolve(process.cwd(), 'apple/Sources/FinanceDomain/Resources') + '/';
const WRITE = process.env.WRITE_SWIFT_VECTORS === '1';
const NOW = '2026-12-14T12:00:00.000Z';

function check(name: string, value: unknown, dir: string = OUT_DIR): void {
  const text = `${JSON.stringify(value, null, 1)}\n`;
  const path = `${dir}${name}.json`;
  if (WRITE) {
    mkdirSync(dir, { recursive: true });
    writeFileSync(path, text);
    return;
  }
  expect(readFileSync(path, 'utf8'), `${name}.json is out of date: regenerate the Swift vectors`).toBe(text);
}

// ----- Catalogue ------------------------------------------------------------------

function catalog() {
  return {
    divisions: DIVISIONS,
    lessons: LESSONS,
    content: { ...FIRST_PAYCHECK_CONTENT, ...BANKING_CONTENT, ...CREDIT_CONTENT, ...INVESTING_CONTENT, ...PORTFOLIO_CONTENT },
    explanations: EXPLANATIONS,
    focusOptions: FOCUS_OPTIONS,
    skills: Object.entries(SKILLS).map(([id, s]) => ({ id, ...s })),
    masteryLabels: MASTERY_LABELS,
    assetClassLabels: ASSET_CLASS_LABELS,
    exercises: {
      firstPaycheck: FIRST_PAYCHECK,
      cardPaydown: CARD_PAYDOWN,
      portfolio: PORTFOLIO_CHALLENGE,
      dropResponseLabels: DROP_RESPONSE_LABELS,
    },
  };
}

// ----- First paycheck ---------------------------------------------------------------

const RATIONALE = 'I chose the studio so I could save 10% each month and still pay the loan minimum on time.';
const minimum = FIRST_PAYCHECK.studentLoan.minimumPayment;

const PAYCHECK_PLANS: Array<{ name: string; submission: FirstPaycheckSubmission }> = [
  { name: 'strong', submission: { allocations: { housing: 1_250_00, utilities: 180_00, groceries: 400_00, transportation: 95_00, debt: minimum, emergency: 500_00, discretionary: 1_600_00 }, customLines: [], emergencyTargetMonths: 3, answers: { 'housing-tradeoff': 'b', 'surprise-expense': 'a', 'gross-net': 'b' }, rationale: RATIONALE, hintsUsed: 0 } },
  { name: 'deficit', submission: { allocations: { housing: 1_550_00, utilities: 250_00, groceries: 500_00, transportation: 540_00, debt: minimum, emergency: 0, discretionary: 1_400_00 }, customLines: [{ id: 'gym', name: 'Gym', group: 'wants', amount: 60_00 }], emergencyTargetMonths: 6, answers: { 'housing-tradeoff': 'a', 'gross-net': 'c' }, rationale: 'Too short', hintsUsed: 2 } },
  { name: 'partial-loan-custom', submission: { allocations: { housing: 950_00, utilities: 150_00, groceries: 333_33, transportation: 60_00, debt: 100_00, emergency: 250_00, discretionary: 900_00 }, customLines: [{ id: 'pet', name: 'Pet care', group: 'needs', amount: 75_50 }, { id: 'stream', name: 'Streaming', group: 'wants', amount: 22_99 }], emergencyTargetMonths: 1, answers: { 'surprise-expense': 'a' }, rationale: RATIONALE, hintsUsed: 1 } },
  { name: 'overspend', submission: { allocations: { housing: 3_000_00, utilities: 300_00, groceries: 900_00, transportation: 540_00, debt: minimum, emergency: 0, discretionary: 1_000_00 }, customLines: [], emergencyTargetMonths: 2, answers: {}, rationale: '', hintsUsed: 3 } },
  { name: 'empty', submission: emptySubmission() },
  { name: 'savings-cover', submission: { allocations: { housing: 950_00, utilities: 160_00, groceries: 350_00, transportation: 95_00, debt: minimum + 100_00, emergency: 900_00, discretionary: 1_300_00 }, customLines: [], emergencyTargetMonths: 4, answers: { 'housing-tradeoff': 'b', 'surprise-expense': 'a', 'gross-net': 'a' }, rationale: RATIONALE, hintsUsed: 0 } },
  { name: 'checking-covers', submission: { allocations: { housing: 950_00, utilities: 150_00, groceries: 300_00, transportation: 60_00, debt: minimum, emergency: 0, discretionary: 500_00 }, customLines: [], emergencyTargetMonths: 3, answers: {}, rationale: RATIONALE, hintsUsed: 0 } },
  { name: 'card-covers', submission: { allocations: { housing: 1_550_00, utilities: 200_00, groceries: 450_00, transportation: 540_00, debt: minimum, emergency: 0, discretionary: 1_350_00 }, customLines: [], emergencyTargetMonths: 3, answers: {}, rationale: '', hintsUsed: 0 } },
  { name: 'unpaid', submission: { allocations: { housing: 1_550_00, utilities: 200_00, groceries: 450_00, transportation: 540_00, debt: minimum, emergency: 0, discretionary: 4_000_00 }, customLines: [{ id: 'trip', name: 'Weekend trip', group: 'wants', amount: 900_00 }], emergencyTargetMonths: 3, answers: {}, rationale: '', hintsUsed: 0 } },
  { name: 'tiny-savings', submission: { allocations: { housing: 1_250_00, utilities: 200_00, groceries: 420_00, transportation: 95_00, debt: minimum, emergency: 12_00, discretionary: 2_000_00 }, customLines: [], emergencyTargetMonths: 5, answers: { 'housing-tradeoff': 'b', 'surprise-expense': 'b', 'gross-net': 'b' }, rationale: RATIONALE, hintsUsed: 0 } },
];

const INVALID_PAYCHECK: unknown[] = [
  null,
  { allocations: 5 },
  { ...emptySubmission(), allocations: { ...emptySubmission().allocations, housing: -1 } },
  { ...emptySubmission(), allocations: { ...emptySubmission().allocations, housing: 12.5 } },
  { ...emptySubmission(), allocations: { ...emptySubmission().allocations, pets: 10 } },
  { ...emptySubmission(), customLines: 'x' },
  { ...emptySubmission(), customLines: [{ id: 'a', name: 'X', group: 'needs', amount: 1 }] },
  { ...emptySubmission(), customLines: [{ id: 'a', name: 'Gym', group: 'luxury', amount: 1 }] },
  { ...emptySubmission(), customLines: [{ id: 'a', name: 'Gym', group: 'wants', amount: 1 }, { id: 'b', name: 'gym', group: 'wants', amount: 2 }] },
  { ...emptySubmission(), customLines: Array.from({ length: 13 }, (_, i) => ({ id: `l${i}`, name: `Line ${i}`, group: 'wants', amount: 1 })) },
  { ...emptySubmission(), emergencyTargetMonths: 0 },
  { ...emptySubmission(), emergencyTargetMonths: 2.5 },
  { ...emptySubmission(), answers: { nope: 'a' } },
  { ...emptySubmission(), answers: { 'gross-net': 'd' } },
  { ...emptySubmission(), rationale: 5 },
  { ...emptySubmission(), rationale: 'x'.repeat(2001) },
  { ...emptySubmission(), hintsUsed: 4 },
  { ...emptySubmission(), customLines: [{ id: 'a', name: '  Pet care  ', group: 'needs', amount: 1_000 }] },
];

function paycheckVectors() {
  const plans = PAYCHECK_PLANS.map(({ name, submission }, i) => {
    const valid = validateFirstPaycheckSubmission(submission);
    if (!valid.ok) throw new Error(`plan ${name} invalid`);
    const ledger = scratchLedger('2026-12-01')!;
    const challengeId = `ch-${i + 1}-${FIRST_PAYCHECK_EXERCISE_ID}`;
    const simulated = simulateFirstPaycheckMonth(ledger, valid.value, { challengeId, recordedAt: NOW });
    if (!simulated.ok) throw new Error(simulated.error.message);
    return {
      name, challengeId, submission: valid.value, summary: summarizePlan(valid.value),
      outcome: simulated.value.outcome, evaluation: evaluateFirstPaycheck(valid.value, simulated.value.outcome),
      evaluationWithoutOutcome: evaluateFirstPaycheck(valid.value, undefined),
      ledger: simulated.value.ledger,
    };
  });
  return { now: NOW, plans, validation: INVALID_PAYCHECK.map((input) => ({ input, result: validateFirstPaycheckSubmission(input) })) };
}

// ----- Card paydown ----------------------------------------------------------------

const CARD_PLANS: Array<{ name: string; submission: CardPaydownSubmission }> = [
  { name: 'minimum-due-card', submission: { ...emptyCardPaydownSubmission(), answers: { grace: 'a', timing: 'c', utilization: 'a' } } },
  { name: 'fixed-early-debit', submission: { plan: 'fixed', fixedAmount: 300_00, timing: 'after_statement', everyday: 'debit', buffer: 200_00, answers: { grace: 'b', timing: 'a', utilization: 'b' }, rationale: RATIONALE, hintsUsed: 1 } },
  { name: 'statement-early-debit', submission: { plan: 'statement', fixedAmount: 0, timing: 'after_statement', everyday: 'debit', buffer: 0, answers: { grace: 'b', timing: 'a', utilization: 'b' }, rationale: RATIONALE, hintsUsed: 0 } },
  { name: 'statement-due-card', submission: { plan: 'statement', fixedAmount: 0, timing: 'due_date', everyday: 'card', buffer: 500_00, answers: { grace: 'b' }, rationale: '', hintsUsed: 0 } },
  { name: 'fixed-below-minimum', submission: { plan: 'fixed', fixedAmount: 10_00, timing: 'due_date', everyday: 'card', buffer: 0, answers: {}, rationale: RATIONALE, hintsUsed: 3 } },
  { name: 'huge-buffer', submission: { plan: 'statement', fixedAmount: 0, timing: 'after_statement', everyday: 'debit', buffer: 50_000_00, answers: { utilization: 'b' }, rationale: RATIONALE, hintsUsed: 2 } },
  { name: 'fixed-600', submission: { plan: 'fixed', fixedAmount: 600_00, timing: 'after_statement', everyday: 'card', buffer: 300_00, answers: { grace: 'b', timing: 'a', utilization: 'b' }, rationale: RATIONALE, hintsUsed: 0 } },
];

const INVALID_CARD: unknown[] = [
  [], { ...emptyCardPaydownSubmission(), plan: 'all' }, { ...emptyCardPaydownSubmission(), fixedAmount: -5 },
  { ...emptyCardPaydownSubmission(), plan: 'fixed', fixedAmount: 0 }, { ...emptyCardPaydownSubmission(), timing: 'now' },
  { ...emptyCardPaydownSubmission(), everyday: 'cash' }, { ...emptyCardPaydownSubmission(), buffer: 100_000_01 },
  { ...emptyCardPaydownSubmission(), answers: [] }, { ...emptyCardPaydownSubmission(), answers: { grace: 'z' } },
  { ...emptyCardPaydownSubmission(), answers: { other: 'a' } }, { ...emptyCardPaydownSubmission(), rationale: 'y'.repeat(2001) },
  { ...emptyCardPaydownSubmission(), hintsUsed: -1 },
];

function cardVectors() {
  const plans = CARD_PLANS.map(({ name, submission }, i) => {
    const valid = validateCardPaydownSubmission(submission);
    if (!valid.ok) throw new Error(`plan ${name} invalid`);
    const challengeId = `ch-${i + 1}-${CARD_PAYDOWN_EXERCISE_ID}`;
    const simulated = simulateCardPaydown(scratchLedger(CARD_PAYDOWN.startDate)!, valid.value, { challengeId, recordedAt: NOW });
    if (!simulated.ok) throw new Error(simulated.error.message);
    return {
      name, challengeId, submission: valid.value, outcome: simulated.value.outcome,
      evaluation: evaluateCardPaydown(valid.value, simulated.value.outcome), preview: previewCardPlan(valid.value), ledger: simulated.value.ledger,
    };
  });
  return { now: NOW, baseline: minimumOnlyBaseline(), plans, validation: INVALID_CARD.map((input) => ({ input, result: validateCardPaydownSubmission(input) })) };
}

// ----- Portfolio --------------------------------------------------------------------

/** Allocations are written in the scenario's instrument order, which is the order the Swift port uses. */
const PORTFOLIO_PLANS: Array<{ name: string; submission: PortfolioSubmission }> = [
  { name: 'balanced-hold', submission: { allocations: { SBXT: 10_000_00, SBXI: 5_000_00, SBXB: 8_000_00, SBXM: 2_000_00 }, dropResponse: 'hold', answers: { diversify: 'a', panic: 'b', rebalance: 'a' }, rationale: RATIONALE, hintsUsed: 0 } },
  { name: 'balanced-rebalance', submission: { allocations: { SBXT: 9_000_00, SBXL: 2_000_00, SBXI: 4_000_00, SBXB: 9_000_00, MDWB: 1_000_00 }, dropResponse: 'rebalance', answers: { diversify: 'a', panic: 'b', rebalance: 'a' }, rationale: RATIONALE, hintsUsed: 1 } },
  { name: 'panic-sell', submission: { allocations: { SBXT: 15_000_00, SBXI: 5_000_00, SBXB: 5_000_00 }, dropResponse: 'sell_to_cash', answers: { panic: 'a' }, rationale: '', hintsUsed: 0 } },
  { name: 'concentrated', submission: { allocations: { SBXB: 2_000_00, LRKS: 15_000_00, MDWB: 5_000_00 }, dropResponse: 'hold', answers: {}, rationale: RATIONALE, hintsUsed: 3 } },
  { name: 'all-bonds', submission: { allocations: { SBXB: 25_000_00 }, dropResponse: 'rebalance', answers: { diversify: 'a', panic: 'b', rebalance: 'b' }, rationale: RATIONALE, hintsUsed: 0 } },
  { name: 'mostly-cash', submission: { allocations: { SBXT: 3_000_00, SBXB: 1_000_00 }, dropResponse: 'rebalance', answers: { diversify: 'c' }, rationale: RATIONALE, hintsUsed: 2 } },
  { name: 'empty', submission: emptyPortfolioSubmission() },
  { name: 'aggressive-sell', submission: { allocations: { SBXT: 12_000_00, SBXL: 4_000_00, SBXI: 4_000_00, LRKS: 2_600_00, MDWB: 2_400_00 }, dropResponse: 'sell_to_cash', answers: { diversify: 'a', panic: 'b', rebalance: 'a' }, rationale: RATIONALE, hintsUsed: 0 } },
];

const INVALID_PORTFOLIO: Array<{ input: unknown; draft?: boolean }> = [
  { input: 'x' }, { input: { ...emptyPortfolioSubmission(), allocations: [] } }, { input: { ...emptyPortfolioSubmission(), allocations: { NOPE: 5 } } },
  { input: { ...emptyPortfolioSubmission(), allocations: { SBXT: 25_000_01 } } }, { input: { ...emptyPortfolioSubmission(), allocations: { SBXT: 25_000_01 } }, draft: true },
  { input: { ...emptyPortfolioSubmission(), allocations: { SBXT: 20_000_00, SBXB: 6_000_00 } } }, { input: { ...emptyPortfolioSubmission(), allocations: { SBXT: 20_000_00, SBXB: 6_000_00 } }, draft: true },
  { input: { ...emptyPortfolioSubmission(), allocations: { SBXT: 0, SBXB: 100 } } }, { input: { ...emptyPortfolioSubmission(), dropResponse: 'panic' } },
  { input: { ...emptyPortfolioSubmission(), answers: { panic: 'q' } } }, { input: { ...emptyPortfolioSubmission(), hintsUsed: 9 } },
  { input: { ...emptyPortfolioSubmission(), allocations: { SBXT: 1_000_000_01 } }, draft: true },
];

function portfolioVectors() {
  const plans = PORTFOLIO_PLANS.map(({ name, submission }, i) => {
    const valid = validatePortfolioSubmission(submission);
    if (!valid.ok) throw new Error(`plan ${name} invalid`);
    const challengeId = `ch-${i + 1}-${PORTFOLIO_EXERCISE_ID}`;
    const simulated = simulatePortfolio(scratchLedger(PORTFOLIO_CHALLENGE.startDate)!, valid.value, { challengeId, recordedAt: NOW });
    if (!simulated.ok) throw new Error(simulated.error.message);
    return {
      name, challengeId, submission: valid.value, mix: portfolioMix(valid.value, PORTFOLIO_CHALLENGE), outcome: simulated.value.outcome,
      evaluation: evaluatePortfolio(valid.value, simulated.value.outcome), comparison: compareDropResponses(valid.value),
      preview: previewPortfolio(valid.value), ledger: simulated.value.ledger,
    };
  });
  return {
    now: NOW, plans,
    validation: INVALID_PORTFOLIO.map(({ input, draft }) => ({ input, draft: Boolean(draft), result: validatePortfolioSubmission(input, { draft }) })),
    percents: [0, 1, 5, 49, 50, 51, 125, 150, 175, 250, 1225, 1250, 3333, 6050, 6150, 9999].map((bps) => ({ bps, d0: formatPercentFromBps(bps, 0), d1: formatPercentFromBps(bps, 1), d2: formatPercentFromBps(bps, 2) })),
  };
}

// ----- Progress, recommendations and drafts ------------------------------------------

function attemptFrom(exerciseId: string, number: number, plan: { challengeId: string; submission: unknown; evaluation: unknown; outcome: unknown }, submittedAt: string): ExerciseAttempt {
  return { id: `attempt-${exerciseId}-${number}`, exerciseId, exerciseVersion: 1, number, challengeId: plan.challengeId, startedAt: '2026-12-14T11:00:00.000Z', submittedAt, submission: plan.submission, evaluation: plan.evaluation, outcome: plan.outcome } as ExerciseAttempt;
}

function progressVectors(paycheck: ReturnType<typeof paycheckVectors>, card: ReturnType<typeof cardVectors>, portfolio: ReturnType<typeof portfolioVectors>) {
  const states: Array<{ name: string; state: LearningState; ledger?: LedgerState }> = [];
  let s: LearningState = emptyLearningState();
  states.push({ name: 'empty', state: s });
  const lesson = (id: string, correct: boolean | undefined, completedAt?: string) => {
    s = { ...s, lessons: { ...s.lessons, [id]: { status: completedAt ? 'completed' : 'in_progress', startedAt: '2026-12-14T10:00:00.000Z', ...(completedAt ? { completedAt } : {}), ...(correct === undefined ? {} : { checkAnswer: correct ? 'b' : 'a', checkCorrect: correct }) } } };
  };
  lesson('pf-gross-vs-net', true, '2026-12-14T10:05:00.000Z');
  lesson('pf-monthly-budget', false);
  states.push({ name: 'first-lessons', state: s });
  lesson('pf-monthly-budget', false, '2026-12-14T10:20:00.000Z');
  lesson('pf-emergency-fund', true, '2026-12-14T10:30:00.000Z');
  lesson('pf-tradeoffs', true, '2026-12-14T10:40:00.000Z');
  s = { ...s, milestones: { 'first-banking-transaction': '2026-12-14T10:41:00.000Z' } };
  states.push({ name: 'paycheck-module', state: s, ledger: scratchLedger('2026-12-01')! });
  s = { ...s, attempts: [attemptFrom(FIRST_PAYCHECK_EXERCISE_ID, 1, paycheck.plans[1]!, '2026-12-14T11:10:00.000Z')] };
  states.push({ name: 'failed-attempt', state: s });
  s = { ...s, drafts: { [FIRST_PAYCHECK_EXERCISE_ID]: { exerciseId: FIRST_PAYCHECK_EXERCISE_ID, exerciseVersion: 1, submission: paycheck.plans[0]!.submission, step: 2, maxStep: 3, startedAt: '2026-12-14T11:20:00.000Z', savedAt: '2026-12-14T11:25:00.000Z', basedOnAttempt: 1 } } };
  states.push({ name: 'draft', state: s });
  s = { ...s, drafts: {}, attempts: [...s.attempts, attemptFrom(FIRST_PAYCHECK_EXERCISE_ID, 2, paycheck.plans[0]!, '2026-12-14T11:30:00.000Z'), attemptFrom(FIRST_PAYCHECK_EXERCISE_ID, 3, paycheck.plans[5]!, '2026-12-14T11:35:00.000Z')] };
  s = { ...s, milestones: { ...s.milestones, 'viewed-ledger-entries': '2026-12-14T11:36:00.000Z', 'budget-planned': '2026-12-14T11:37:00.000Z' } };
  lesson('pf-accounts-ledger', true, '2026-12-14T11:40:00.000Z');
  states.push({ name: 'passed-paycheck', state: s, ledger: scratchLedger('2026-12-01')! });
  lesson('pf-card-statements', true, '2026-12-14T12:00:00.000Z');
  lesson('pf-card-interest', false, '2026-12-14T12:10:00.000Z');
  states.push({ name: 'card-interest-done', state: s });
  lesson('pf-credit-utilization', true, '2026-12-14T12:20:00.000Z');
  states.push({ name: 'credit-module', state: s });
  s = { ...s, attempts: [...s.attempts, attemptFrom(CARD_PAYDOWN_EXERCISE_ID, 1, card.plans[0]!, '2026-12-14T12:30:00.000Z'), attemptFrom(CARD_PAYDOWN_EXERCISE_ID, 2, card.plans[2]!, '2026-12-14T12:40:00.000Z')] };
  s = { ...s, drafts: { [CARD_PAYDOWN_EXERCISE_ID]: { exerciseId: CARD_PAYDOWN_EXERCISE_ID, exerciseVersion: 1, submission: card.plans[1]!.submission, step: 1, maxStep: 2, startedAt: '2026-12-14T12:45:00.000Z', savedAt: '2026-12-14T12:46:00.000Z' } } };
  states.push({ name: 'card-attempts', state: s });
  for (const [i, id] of ['inv-stocks-bonds', 'inv-funds-fees', 'inv-returns', 'inv-orders', 'inv-diversification', 'inv-allocation', 'inv-rebalancing'].entries()) lesson(id, i % 3 !== 1, `2026-12-14T13:${String(10 + i).padStart(2, '0')}:00.000Z`);
  s = { ...s, drafts: {}, milestones: { ...s.milestones, 'first-investment-order': '2026-12-14T13:30:00.000Z' } };
  states.push({ name: 'investing-lessons', state: s });
  s = { ...s, attempts: [...s.attempts, attemptFrom(PORTFOLIO_EXERCISE_ID, 1, portfolio.plans[2]!, '2026-12-14T13:40:00.000Z'), attemptFrom(PORTFOLIO_EXERCISE_ID, 2, portfolio.plans[1]!, '2026-12-14T13:50:00.000Z')] };
  s = { ...s, drafts: { [PORTFOLIO_EXERCISE_ID]: { exerciseId: PORTFOLIO_EXERCISE_ID, exerciseVersion: 1, submission: portfolio.plans[0]!.submission, step: 0, maxStep: 1, startedAt: '2026-12-14T13:55:00.000Z', savedAt: '2026-12-14T13:56:00.000Z', basedOnAttempt: 2 } } };
  states.push({ name: 'everything', state: s, ledger: scratchLedger('2026-12-01')! });

  const contexts: Array<{ hasBudgetThisMonth: boolean; focus?: FocusArea }> = [
    { hasBudgetThisMonth: false }, { hasBudgetThisMonth: true }, { hasBudgetThisMonth: false, focus: 'debt' }, { hasBudgetThisMonth: true, focus: 'investing' },
    { hasBudgetThisMonth: true, focus: 'paycheck' }, { hasBudgetThisMonth: false, focus: 'budget' }, { hasBudgetThisMonth: true, focus: 'emergency-fund' },
  ];
  return {
    states: states.map(({ name, state, ledger }) => ({
      name, state, withLedger: Boolean(ledger),
      mastery: computeSkillMastery(state, ledger),
      achievements: computeAchievements(state),
      recommendations: contexts.map((context) => ({ context, items: computeRecommendations(state, context) })),
      divisions: divisionProgress(state),
      completed: completedLessonCount(state),
    })),
  };
}

function draftVectors(paycheck: ReturnType<typeof paycheckVectors>, card: ReturnType<typeof cardVectors>, portfolio: ReturnType<typeof portfolioVectors>) {
  const base = { step: 1, maxStep: 2, startedAt: '2026-12-14T11:00:00.000Z' };
  const builds: Array<{ exerciseId: string; input: unknown }> = [
    { exerciseId: FIRST_PAYCHECK_EXERCISE_ID, input: { ...base, submission: paycheck.plans[0]!.submission } },
    { exerciseId: FIRST_PAYCHECK_EXERCISE_ID, input: { ...base, submission: paycheck.plans[2]!.submission, basedOnAttempt: 2 } },
    { exerciseId: CARD_PAYDOWN_EXERCISE_ID, input: { ...base, submission: card.plans[1]!.submission } },
    { exerciseId: PORTFOLIO_EXERCISE_ID, input: { ...base, submission: { ...emptyPortfolioSubmission(), allocations: { SBXT: 20_000_00, SBXB: 9_000_00 } } } },
    { exerciseId: 'unknown-exercise', input: { ...base, submission: {} } },
    { exerciseId: FIRST_PAYCHECK_EXERCISE_ID, input: { ...base, step: 3, maxStep: 2, submission: paycheck.plans[0]!.submission } },
    { exerciseId: FIRST_PAYCHECK_EXERCISE_ID, input: { ...base, step: 21, maxStep: 21, submission: paycheck.plans[0]!.submission } },
    { exerciseId: FIRST_PAYCHECK_EXERCISE_ID, input: { ...base, startedAt: 'yesterday', submission: paycheck.plans[0]!.submission } },
    { exerciseId: FIRST_PAYCHECK_EXERCISE_ID, input: { ...base, basedOnAttempt: 0, submission: paycheck.plans[0]!.submission } },
    { exerciseId: FIRST_PAYCHECK_EXERCISE_ID, input: { ...base, submission: { ...paycheck.plans[0]!.submission, hintsUsed: 7 } } },
    { exerciseId: PORTFOLIO_EXERCISE_ID, input: { ...base, submission: portfolio.plans[0]!.submission } },
  ];
  const savedAt = '2026-12-14T11:05:00.000Z';
  const built = builds.map(({ exerciseId, input }) => ({ exerciseId, input, result: buildDraft(exerciseId, input as never, savedAt) }));
  const good = built.filter((b) => b.result.ok).map((b) => (b.result as { ok: true; value: unknown }).value);
  const stored = {
    [FIRST_PAYCHECK_EXERCISE_ID]: good[0],
    [CARD_PAYDOWN_EXERCISE_ID]: { ...(good[2] as object), exerciseVersion: 0 },
    [PORTFOLIO_EXERCISE_ID]: { ...(good[3] as object), savedAt: 'not a date' },
    'unknown-exercise': good[0],
  };
  return { savedAt, builds: built, sanitize: [{ stored, result: sanitizeDrafts(stored) }, { stored: { [CARD_PAYDOWN_EXERCISE_ID]: good[2], [PORTFOLIO_EXERCISE_ID]: good[3] }, result: sanitizeDrafts({ [CARD_PAYDOWN_EXERCISE_ID]: good[2], [PORTFOLIO_EXERCISE_ID]: good[3] }) }, { stored: null, result: sanitizeDrafts(null) }] };
}

describe('Swift learning vectors', () => {
  const paycheck = paycheckVectors();
  const card = cardVectors();
  const portfolio = portfolioVectors();
  it('learning catalogue (bundled by the Swift app)', () => check('LearningCatalog', catalog(), CATALOG_DIR));
  it('first paycheck', () => check('first-paycheck', paycheck));
  it('card paydown', () => check('card-paydown', card));
  it('portfolio', () => check('portfolio-challenge', portfolio));
  it('progress', () => check('learning-progress', progressVectors(paycheck, card, portfolio)));
  it('drafts', () => check('drafts', draftVectors(paycheck, card, portfolio)));
});
