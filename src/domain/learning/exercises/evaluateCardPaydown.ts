/**
 * Evaluation for "Pay Down a Credit Card". Every criterion is measured on the
 * simulated outcome (real postings in the challenge ledger) and explains why
 * it scored the way it did. Thresholds are teaching guidelines, labelled so.
 */
import { formatDate } from '../../core/dates';
import { formatMoney, formatPercentFromBps, type Cents } from '../../core/money';
import { UTILIZATION_GUIDELINE_BPS } from '../../credit/statements';
import { CARD_PAYDOWN, emptyCardPaydownSubmission, type CardPaydownDefinition, type CardPaydownSubmission } from './cardPaydown';
import type { CriterionResult, MasteryLevel, ReasoningResult } from './evaluateFirstPaycheck';
import { scratchLedger, simulateCardPaydown, type CardPaydownOutcome } from './simulateCardPaydown';

export interface CardPaydownEvaluation {
  exerciseId: string;
  exerciseVersion: number;
  score: number;
  maxScore: number;
  level: MasteryLevel;
  passed: boolean;
  headline: string;
  criteria: CriterionResult[];
  reasoning: ReasoningResult[];
  /** Interest the same three months would have cost paying only the minimum and using the card for groceries. */
  baselineInterest: Cents;
  consequences: string[];
  nextSteps: string[];
}

/** Guideline bands, in cents of total interest over the scenario. */
export const INTEREST_BANDS: ReadonlyArray<{ upTo: Cents; points: number }> = [
  { upTo: 0, points: 25 },
  { upTo: 15_00, points: 22 },
  { upTo: 50_00, points: 16 },
  { upTo: 90_00, points: 10 },
  { upTo: 130_00, points: 5 },
];
/** Lowest checking balance bands: a cushion for the unexpected. */
export const CUSHION_BANDS: ReadonlyArray<{ atLeast: Cents; points: number }> = [
  { atLeast: 400_00, points: 15 },
  { atLeast: 200_00, points: 10 },
  { atLeast: 50_00, points: 5 },
];

const verdict = (score: number, max: number): CriterionResult['verdict'] => (score >= max * 0.85 ? 'strong' : score >= max * 0.4 ? 'partial' : 'needs_work');
const money = (c: Cents) => formatMoney(c);
const pct = (bps: number) => formatPercentFromBps(bps, 0);

/**
 * The comparison plan, simulated on a scratch ledger that is thrown away:
 * minimum payment on the due date, groceries on the card.
 */
export function minimumOnlyBaseline(definition: CardPaydownDefinition = CARD_PAYDOWN): CardPaydownOutcome | null {
  const ledger = scratchLedger(definition.startDate);
  if (!ledger) return null;
  const result = simulateCardPaydown(ledger, { ...emptyCardPaydownSubmission(), plan: 'minimum', timing: 'due_date', everyday: 'card', buffer: 0 }, { challengeId: 'baseline', recordedAt: `${definition.startDate}T00:00:00.000Z` }, definition);
  return result.ok ? result.value.outcome : null;
}

export function evaluateCardPaydown(
  submission: CardPaydownSubmission,
  outcome: CardPaydownOutcome,
  definition: CardPaydownDefinition = CARD_PAYDOWN,
  baseline: CardPaydownOutcome | null = minimumOnlyBaseline(definition),
): CardPaydownEvaluation {
  const criteria: CriterionResult[] = [];
  const baselineInterest = baseline?.totals.interest ?? 0;

  // 1. On-time payments
  {
    const feedback: string[] = [];
    const late = outcome.missedPayments;
    const score = late === 0 && outcome.totals.fees === 0 ? 25 : 0;
    if (score) feedback.push('Every statement’s minimum payment arrived by its due date: no late fees.');
    else feedback.push(`${late} statement${late === 1 ? '' : 's'} missed the minimum payment, costing ${money(outcome.totals.fees)} in late fees. Late payments can also be reported to credit bureaus and may trigger a higher penalty rate on a real card.`);
    criteria.push({ id: 'on_time', label: 'On-time payments', skill: 'credit-management', score, max: 25, verdict: verdict(score, 25), feedback });
  }

  // 2. Interest cost
  {
    const feedback: string[] = [];
    const interest = outcome.totals.interest;
    const score = INTEREST_BANDS.find((b) => interest <= b.upTo)?.points ?? 2;
    if (interest === 0) feedback.push('No interest at all: the opening statement was paid in full by its due date, so the grace period never ended.');
    else feedback.push(`You paid ${money(interest)} in interest over three statement cycles.`);
    if (baseline && interest < baselineInterest) feedback.push(`Paying only the minimum on the due date, with groceries on the card, would have cost ${money(baselineInterest)}. Your plan saved ${money(baselineInterest - interest)}.`);
    if (interest > 0 && submission.timing === 'due_date' && submission.plan !== 'statement') feedback.push('While a balance is carried, paying soon after the statement arrives lowers the average daily balance, and so the interest.');
    if (interest > 0 && submission.everyday === 'card') feedback.push('While the grace period is lost, every grocery purchase on the card is charged interest from the day it is made.');
    criteria.push({ id: 'interest', label: 'Interest cost', skill: 'credit-management', score, max: 25, verdict: verdict(score, 25), feedback });
  }

  // 3. Utilization on the last statement
  {
    const feedback: string[] = [];
    const bps = outcome.finalUtilizationBps;
    const score = bps <= 1000 ? 15 : bps <= UTILIZATION_GUIDELINE_BPS ? 13 : bps <= 5000 ? 7 : bps <= 9000 ? 3 : 0;
    const last = outcome.statements.at(-1);
    feedback.push(`The final statement shows ${money(last?.closingBalance ?? 0)} on a ${money(definition.card.limit)} limit: ${pct(bps)} utilization, down from ${pct(outcome.statements[0]?.utilizationBps ?? 0)} at the start.`);
    if (bps > UTILIZATION_GUIDELINE_BPS) feedback.push('That is above the common 30% guideline. The statement balance is usually what gets reported, so lowering it before the statement closes is what counts.');
    else if (bps > 1000) feedback.push('Within the 30% guideline. Under 10% is often cited as better still.');
    feedback.push('Utilization is one factor in real credit scores. This sandbox does not calculate a score.');
    criteria.push({ id: 'utilization', label: 'Reported utilization', skill: 'credit-management', score, max: 15, verdict: verdict(score, 15), feedback });
  }

  // 4. Cash cushion
  {
    const feedback: string[] = [];
    const low = outcome.lowestChecking.amount;
    const score = CUSHION_BANDS.find((b) => low >= b.atLeast)?.points ?? 0;
    feedback.push(`Checking never fell below ${money(low)} (lowest on ${formatDate(outcome.lowestChecking.date)}).`);
    if (score < 15) feedback.push(`This exercise uses ${money(CUSHION_BANDS[0]!.atLeast)} as a guideline cushion. A payment that empties checking leaves nothing for a surprise, which can push the next expense onto the card. Remember that spending after the payment draws the cushion down too.`);
    criteria.push({ id: 'cushion', label: 'Cash cushion', skill: 'cash-flow', score, max: 15, verdict: verdict(score, 15), feedback });
  }

  // 5. Reasoning
  const reasoning: ReasoningResult[] = definition.reasoning.map((q) => {
    const selected = submission.answers[q.id];
    const option = q.options.find((o) => o.id === selected);
    return { questionId: q.id, ...(selected ? { selected } : {}), correct: Boolean(option?.correct), feedback: option ? option.feedback : 'Not answered.' };
  });
  {
    const feedback: string[] = [];
    const correct = reasoning.filter((r) => r.correct).length;
    let score = correct * 5;
    feedback.push(`${correct} of ${reasoning.length} questions answered correctly.`);
    if (submission.rationale.trim().length >= definition.rationaleMinLength) {
      score += 5;
      feedback.push('You explained your plan in your own words. Your explanation is saved with this attempt for review; it is not graded automatically.');
    } else {
      feedback.push(`Write at least ${definition.rationaleMinLength} characters explaining your plan.`);
    }
    criteria.push({ id: 'reasoning', label: 'Reasoning', skill: 'financial-reasoning', score, max: 20, verdict: verdict(score, 20), feedback });
  }

  const score = criteria.reduce((t, c) => t + c.score, 0);
  const maxScore = criteria.reduce((t, c) => t + c.max, 0);
  const gateFailed = outcome.missedPayments > 0;
  let level: MasteryLevel = score >= 92 ? 'mastered' : score >= 80 ? 'proficient' : score >= 60 ? 'developing' : 'not_yet';
  if (gateFailed && (level === 'mastered' || level === 'proficient')) level = 'developing';
  const passed = level === 'proficient' || level === 'mastered';

  const consequences: string[] = [];
  consequences.push(`Card balance: ${money(definition.card.balance)} at the start, ${money(outcome.ending.card)} after three months (simulated).`);
  consequences.push(`You paid ${money(outcome.totals.payments)} to the card; ${money(outcome.totals.interest)} of interest and ${money(outcome.totals.fees)} of fees were charged.`);
  if (outcome.totals.cardPurchases > 0) consequences.push(`${money(outcome.totals.cardPurchases)} of groceries and fuel went on the card.`);
  consequences.push(`Checking ended at ${money(outcome.ending.checking)}.`);

  const weakest = [...criteria].sort((x, y) => x.score / x.max - y.score / y.max)[0]!;
  const nextSteps: string[] = [];
  if (!passed) nextSteps.push(`Focus on “${weakest.label}” first, then retry. Your previous attempts stay saved for comparison.`);
  else nextSteps.push('Try a different plan, such as a different payment day or cushion, and compare the outcomes.');
  nextSteps.push('Use the same habits on your own simulated card: Banking shows its statement, minimum and due date.');

  const headline = passed
    ? level === 'mastered' ? 'Excellent: no fees, little or no interest, and a cushion to spare.' : 'Solid plan. You have shown the core card habits.'
    : gateFailed ? 'Not there yet: a minimum payment was missed.' : 'Good start. A few changes would cut interest or protect your cushion.';

  return { exerciseId: definition.id, exerciseVersion: definition.version, score, maxScore, level, passed, headline, criteria, reasoning, baselineInterest, consequences, nextSteps };
}
