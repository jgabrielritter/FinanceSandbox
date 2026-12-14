/**
 * Evaluation for "Managing Your First Paycheck". Scores process and reasoning,
 * not lifestyle: guideline thresholds are labelled as guidelines, and every
 * criterion returns an explanation of *why* it scored the way it did.
 */
import { formatMoney, ratioBps, type Cents } from '../../core/money';
import type { SkillId } from '../types';
import { FIRST_PAYCHECK, summarizePlan, type FirstPaycheckDefinition, type FirstPaycheckSubmission, type PlanSummary } from './firstPaycheck';
import type { MonthOutcome } from './simulateMonth';

export type CriterionId =
  | 'completeness' | 'cash_flow' | 'savings' | 'prioritization' | 'emergency_plan' | 'reasoning'
  // Pay Down a Credit Card
  | 'on_time' | 'interest' | 'utilization' | 'cushion';

export type MasteryLevel = 'not_yet' | 'developing' | 'proficient' | 'mastered';

export interface CriterionResult {
  id: CriterionId;
  label: string;
  skill: SkillId;
  score: number;
  max: number;
  verdict: 'strong' | 'partial' | 'needs_work';
  feedback: string[];
}

export interface ReasoningResult {
  questionId: string;
  selected?: string;
  correct: boolean;
  feedback: string;
}

export interface Evaluation {
  exerciseId: string;
  exerciseVersion: number;
  score: number;
  maxScore: number;
  level: MasteryLevel;
  passed: boolean;
  headline: string;
  criteria: CriterionResult[];
  reasoning: ReasoningResult[];
  plan: PlanSummary;
  consequences: string[];
  nextSteps: string[];
}

export const MASTERY_LABELS: Record<MasteryLevel, string> = {
  not_yet: 'Not yet demonstrated',
  developing: 'Developing',
  proficient: 'Proficient',
  mastered: 'Mastered',
};

const verdict = (score: number, max: number): CriterionResult['verdict'] => (score >= max * 0.85 ? 'strong' : score >= max * 0.4 ? 'partial' : 'needs_work');
const money = (c: Cents) => formatMoney(c, { compact: true });

export function evaluateFirstPaycheck(
  submission: FirstPaycheckSubmission,
  outcome: MonthOutcome | undefined,
  definition: FirstPaycheckDefinition = FIRST_PAYCHECK,
): Evaluation {
  const plan = summarizePlan(submission, definition);
  const a = submission.allocations;
  const minimum = definition.studentLoan.minimumPayment;
  const criteria: CriterionResult[] = [];

  // 1. Completeness
  {
    const feedback: string[] = [];
    const essentials: Array<[keyof typeof a, string]> = [['housing', 'housing'], ['utilities', 'utilities'], ['groceries', 'groceries'], ['transportation', 'transportation']];
    const funded = essentials.filter(([k]) => a[k] > 0);
    let score = funded.length * 3;
    const missing = essentials.filter(([k]) => a[k] <= 0).map(([, l]) => l);
    if (missing.length) feedback.push(`No amount planned for ${missing.join(', ')}. Every essential category needs a realistic estimate, even if it is small.`);
    else feedback.push('Every essential category has a planned amount.');
    const slack = ratioBps(Math.abs(plan.surplus), plan.takeHome);
    if (plan.surplus < 0) {
      feedback.push('The plan spends more than take-home pay, so not every dollar can be covered.');
    } else if (slack <= 250) {
      score += 8;
      feedback.push('Nearly every dollar of take-home pay has a job.');
    } else {
      score += 4;
      feedback.push(`${money(plan.surplus)} is left unassigned. Unassigned money tends to be spent without a decision; consider directing it to savings, extra debt payments or a named spending goal.`);
    }
    criteria.push({ id: 'completeness', label: 'Budget completeness', skill: 'budget-construction', score, max: 20, verdict: verdict(score, 20), feedback });
  }

  // 2. Cash flow
  {
    const feedback: string[] = [];
    let score: number;
    if (plan.surplus >= 0) {
      score = 20;
      feedback.push(`Planned outflows of ${money(plan.totalPlanned)} fit within ${money(plan.takeHome)} of take-home pay.`);
    } else if (plan.surplus >= -100_00) {
      score = 8;
      feedback.push(`The plan runs a ${money(-plan.surplus)} monthly deficit. Small deficits still have to be funded by savings or debt every month.`);
    } else {
      score = 0;
      feedback.push(`The plan runs a ${money(-plan.surplus)} monthly deficit — about ${money(-plan.surplus * 12)} a year that would have to be borrowed or drawn from savings.`);
    }
    criteria.push({ id: 'cash_flow', label: 'Cash flow', skill: 'cash-flow', score, max: 20, verdict: verdict(score, 20), feedback });
  }

  // 3. Savings allocation
  {
    const feedback: string[] = [];
    const rate = ratioBps(plan.savings, plan.takeHome);
    let score = 0;
    if (rate >= 1000) score = 20;
    else if (rate >= 500) score = 14;
    else if (plan.savings > 0) score = 8;
    feedback.push(plan.savings > 0
      ? `You plan to save ${money(plan.savings)} a month — ${(rate / 100).toFixed(1)}% of take-home pay.`
      : 'No money is directed to savings, so the next surprise expense will have to be paid from leftovers or debt.');
    if (rate < 1000) feedback.push('This scenario uses 10% of take-home pay as a guideline for a strong start. Your own circumstances may justify a different rate.');
    criteria.push({ id: 'savings', label: 'Savings allocation', skill: 'saving', score, max: 20, verdict: verdict(score, 20), feedback });
  }

  // 4. Expense prioritization
  {
    const feedback: string[] = [];
    let score = 0;
    if (a.debt >= minimum) {
      score += 10;
      feedback.push(a.debt > minimum ? `The minimum loan payment is covered, plus ${money(a.debt - minimum)} extra toward principal.` : 'The required minimum loan payment is covered.');
    } else {
      feedback.push(`The student loan requires at least ${money(minimum)}. Paying less risks late fees and credit damage.`);
    }
    const housingShare = ratioBps(a.housing, plan.takeHome);
    if (a.housing > 0 && housingShare <= 3500) {
      score += 5;
      feedback.push(`Housing is ${(housingShare / 100).toFixed(0)}% of take-home pay, leaving room for other priorities.`);
    } else if (a.housing > 0 && housingShare <= 4500) {
      score += 3;
      feedback.push(`Housing is ${(housingShare / 100).toFixed(0)}% of take-home pay. That can work, but it narrows what is left for savings and surprises.`);
    } else if (a.housing > 0) {
      feedback.push(`Housing is ${(housingShare / 100).toFixed(0)}% of take-home pay, well above common affordability guidelines. A change in income or a surprise bill would be hard to absorb.`);
    }
    if (plan.surplus < 0 && plan.wants > 0) {
      feedback.push(`The plan is in deficit while funding ${money(plan.wants)} of wants. Needs and obligations should be covered before discretionary spending.`);
    } else {
      score += 5;
      if (plan.surplus >= 0) feedback.push('Needs and obligations are covered before discretionary spending.');
    }
    criteria.push({ id: 'prioritization', label: 'Expense prioritization', skill: 'debt-prioritization', score, max: 20, verdict: verdict(score, 20), feedback });
  }

  // 5. Emergency-fund plan
  {
    const feedback: string[] = [];
    let score = 0;
    const months = submission.emergencyTargetMonths;
    if (months >= 3 && months <= 6) {
      score += 6;
      feedback.push(`A ${months}-month target (${money(plan.emergencyTarget)}) is within the common 3–6 month guideline for essential expenses.`);
    } else if (months > 6) {
      score += 5;
      feedback.push(`A ${months}-month target is cautious. That can suit unstable income, but money beyond your needs may be better used elsewhere.`);
    } else if (months >= 1) {
      score += 3;
      feedback.push(`A ${months}-month target is a reasonable starter goal; consider growing it toward 3 months over time.`);
    } else {
      feedback.push('No emergency-fund target was set.');
    }
    if (plan.monthsToTarget === null) {
      feedback.push('At this savings rate the target would never be reached.');
    } else if (plan.monthsToTarget <= 24) {
      score += 4;
      feedback.push(`At ${money(plan.savings)} a month you would reach it in about ${plan.monthsToTarget} month${plan.monthsToTarget === 1 ? '' : 's'}.`);
    } else if (plan.monthsToTarget <= 48) {
      score += 2;
      feedback.push(`At this rate the target takes about ${plan.monthsToTarget} months. Small increases in monthly savings shorten that noticeably.`);
    } else {
      feedback.push(`At this rate the target takes about ${plan.monthsToTarget} months — over four years.`);
    }
    criteria.push({ id: 'emergency_plan', label: 'Emergency-fund plan', skill: 'saving', score, max: 10, verdict: verdict(score, 10), feedback });
  }

  // 6. Trade-off reasoning
  const reasoning: ReasoningResult[] = definition.reasoning.map((q) => {
    const selected = submission.answers[q.id];
    const option = q.options.find((o) => o.id === selected);
    return { questionId: q.id, ...(selected ? { selected } : {}), correct: Boolean(option?.correct), feedback: option ? option.feedback : 'Not answered.' };
  });
  {
    const feedback: string[] = [];
    const correct = reasoning.filter((r) => r.correct).length;
    let score = correct * 3;
    feedback.push(`${correct} of ${reasoning.length} trade-off questions answered correctly.`);
    if (submission.rationale.trim().length >= definition.rationaleMinLength) {
      score += 1;
      feedback.push('You explained your plan in your own words. Your explanation is saved with this attempt for review; it is not graded automatically.');
    } else {
      feedback.push(`Write at least ${definition.rationaleMinLength} characters explaining your biggest trade-off.`);
    }
    criteria.push({ id: 'reasoning', label: 'Trade-off reasoning', skill: 'financial-reasoning', score, max: 10, verdict: verdict(score, 10), feedback });
  }

  const score = criteria.reduce((t, c) => t + c.score, 0);
  const maxScore = criteria.reduce((t, c) => t + c.max, 0);
  const gateFailed = plan.surplus < 0 || a.debt < minimum;
  let level: MasteryLevel = score >= 92 ? 'mastered' : score >= 80 ? 'proficient' : score >= 60 ? 'developing' : 'not_yet';
  if (gateFailed && (level === 'mastered' || level === 'proficient')) level = 'developing';
  const passed = level === 'proficient' || level === 'mastered';

  const consequences: string[] = [];
  if (outcome) {
    const surprise = {
      savings: 'Your emergency savings absorbed the $650 surprise without new debt.',
      checking: 'Leftover checking money covered the $650 surprise — it worked this time, but the money was not set aside on purpose.',
      credit_card: `The $650 surprise went on the credit card. Carried for a month at ${definition.creditCard.aprBps / 100}% APR, that costs about ${money(outcome.cardInterestProjection)} in interest.`,
      mixed: `The $650 surprise was covered by a mix of savings${outcome.ending.card > 0 ? ', checking and the credit card' : ' and checking'}.`,
      unpaid: 'Part of the $650 surprise could not be paid at all.',
    }[outcome.surpriseCoveredBy];
    consequences.push(surprise);
    if (outcome.ending.card > 0 && outcome.surpriseCoveredBy !== 'credit_card') {
      consequences.push(`You ended the month owing ${money(outcome.ending.card)} on the credit card (≈ ${money(outcome.cardInterestProjection)} interest next month if unpaid).`);
    }
    if (outcome.loanPrincipalPaid > 0) {
      consequences.push(`Your loan payment split into ${money(outcome.loanInterestPaid)} of interest and ${money(outcome.loanPrincipalPaid)} of principal.`);
    }
    for (const missed of outcome.missedObligations) consequences.push(`Missed: ${missed}.`);
    consequences.push(`Month-end balances (simulated): checking ${money(outcome.ending.checking)}, savings ${money(outcome.ending.savings)}, credit card ${money(outcome.ending.card)} owed.`);
  }

  const weakest = [...criteria].sort((x, y) => x.score / x.max - y.score / y.max)[0]!;
  const nextSteps: string[] = [];
  if (!passed) nextSteps.push(`Focus on “${weakest.label}” first, then retry. Your previous attempts stay saved for comparison.`);
  else nextSteps.push('Try an alternative plan (for example, a different housing choice) and compare the outcomes.');
  if (submission.hintsUsed === 0 && !passed) nextSteps.push('Hints are available in each step if you get stuck.');

  const headline = passed
    ? level === 'mastered' ? 'Excellent — a complete, resilient plan with clear reasoning.' : 'Solid plan. You have demonstrated the core skills.'
    : gateFailed ? 'Not there yet: the plan needs to cover required payments within take-home pay.' : 'Good start. A few adjustments will make this plan more resilient.';

  return { exerciseId: definition.id, exerciseVersion: definition.version, score, maxScore, level, passed, headline, criteria, reasoning, plan, consequences, nextSteps };
}
