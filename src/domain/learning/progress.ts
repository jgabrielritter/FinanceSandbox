/**
 * Learning progress projections: skill mastery, achievements and
 * recommendations are derived from recorded lesson progress and attempts,
 * so they can never disagree with the learner's history.
 */
import type { LedgerState } from '../ledger/types';
import { CARD_PAYDOWN_EXERCISE_ID, CREDIT_CARDS_MODULE_ID, DIVISIONS, FIRST_PAYCHECK_EXERCISE_ID, FIRST_PAYCHECK_MODULE_ID, INVESTING_FOUNDATIONS_MODULE_ID, LESSONS, PORTFOLIO_EXERCISE_ID, PORTFOLIO_MODULE_ID, getLesson, lessonsForModule } from './curriculum';
import type { Evaluation } from './exercises/evaluateFirstPaycheck';
import type { MasteryLevel } from './exercises/mastery';
import type { CardPaydownEvaluation } from './exercises/evaluateCardPaydown';
import type { CardPaydownSubmission } from './exercises/cardPaydown';
import type { CardPaydownOutcome } from './exercises/simulateCardPaydown';
import type { PortfolioEvaluation } from './exercises/evaluatePortfolio';
import type { PortfolioSubmission } from './exercises/portfolioChallenge';
import type { PortfolioOutcome } from './exercises/simulatePortfolio';
import type { FirstPaycheckSubmission } from './exercises/firstPaycheck';
import type { ExerciseDraft } from './drafts';
import type { MonthOutcome } from './exercises/simulateMonth';
import { getFocusOption, type FocusArea } from './focus';
import type { SkillId } from './types';

export interface LessonProgress {
  status: 'in_progress' | 'completed';
  startedAt: string;
  completedAt?: string;
  checkAnswer?: string;
  checkCorrect?: boolean;
}

interface AttemptBase {
  id: string;
  exerciseVersion: number;
  /** 1-based, counted per exercise. */
  number: number;
  challengeId: string;
  startedAt: string;
  submittedAt: string;
}

export interface FirstPaycheckAttempt extends AttemptBase {
  exerciseId: typeof FIRST_PAYCHECK_EXERCISE_ID;
  submission: FirstPaycheckSubmission;
  evaluation: Evaluation;
  outcome: MonthOutcome;
}

export interface CardPaydownAttempt extends AttemptBase {
  exerciseId: typeof CARD_PAYDOWN_EXERCISE_ID;
  submission: CardPaydownSubmission;
  evaluation: CardPaydownEvaluation;
  outcome: CardPaydownOutcome;
}

export interface PortfolioAttempt extends AttemptBase {
  exerciseId: typeof PORTFOLIO_EXERCISE_ID;
  submission: PortfolioSubmission;
  evaluation: PortfolioEvaluation;
  outcome: PortfolioOutcome;
}

/** A submitted, evaluated exercise attempt; the exercise id tells which shape it has. */
export type ExerciseAttempt = FirstPaycheckAttempt | CardPaydownAttempt | PortfolioAttempt;

export const isFirstPaycheckAttempt = (a: ExerciseAttempt): a is FirstPaycheckAttempt => a.exerciseId === FIRST_PAYCHECK_EXERCISE_ID;
export const isCardPaydownAttempt = (a: ExerciseAttempt): a is CardPaydownAttempt => a.exerciseId === CARD_PAYDOWN_EXERCISE_ID;
export const isPortfolioAttempt = (a: ExerciseAttempt): a is PortfolioAttempt => a.exerciseId === PORTFOLIO_EXERCISE_ID;

export interface LearningState {
  lessons: Record<string, LessonProgress>;
  attempts: ExerciseAttempt[];
  /** One-time learner events used for achievements, e.g. "viewed-ledger-entries". */
  milestones: Record<string, string>;
  /** Unsubmitted exercise work by exercise id (schema version 2 added it to older saves). */
  drafts: Record<string, ExerciseDraft>;
}

export function emptyLearningState(): LearningState {
  return { lessons: {}, attempts: [], milestones: {}, drafts: {} };
}

export const SKILLS: Record<SkillId, { label: string; description: string }> = {
  'income-literacy': { label: 'Income literacy', description: 'Understanding gross pay, deductions and take-home pay.' },
  'budget-construction': { label: 'Budget construction', description: 'Building a complete plan that gives every dollar a job.' },
  'cash-flow': { label: 'Cash-flow management', description: 'Keeping outflows within income.' },
  saving: { label: 'Saving & emergency planning', description: 'Directing money to savings and sizing an emergency fund.' },
  'debt-prioritization': { label: 'Debt & prioritization', description: 'Covering obligations first and weighing trade-offs.' },
  'financial-reasoning': { label: 'Financial reasoning', description: 'Explaining the trade-offs behind decisions.' },
  'banking-operations': { label: 'Banking operations', description: 'Using accounts, balances and transactions correctly.' },
  'credit-management': { label: 'Credit management', description: 'Reading statements, avoiding interest and fees, and keeping utilization low.' },
  'investing-fundamentals': { label: 'Investing fundamentals', description: 'Knowing what stocks, bonds and funds are, what they cost and how orders work.' },
  'portfolio-construction': { label: 'Portfolio construction', description: 'Diversifying, matching an allocation to a risk profile and staying the course in a drop.' },
};

export interface SkillMastery {
  skill: SkillId;
  label: string;
  description: string;
  /** 0–100, from the best evidence available. */
  percent: number;
  level: MasteryLevel;
  evidence: string[];
  hasEvidence: boolean;
}

function levelForPercent(percent: number): MasteryLevel {
  if (percent >= 92) return 'mastered';
  if (percent >= 80) return 'proficient';
  if (percent >= 60) return 'developing';
  return 'not_yet';
}

export function computeSkillMastery(state: LearningState, ledger?: LedgerState): SkillMastery[] {
  const evidence = new Map<SkillId, { scores: number[]; notes: string[] }>();
  const add = (skill: SkillId, percent: number, note: string) => {
    const entry = evidence.get(skill) ?? { scores: [], notes: [] };
    entry.scores.push(percent);
    entry.notes.push(note);
    evidence.set(skill, entry);
  };
  for (const [lessonId, progress] of Object.entries(state.lessons)) {
    const lesson = getLesson(lessonId);
    if (!lesson?.checkSkill || progress.checkCorrect === undefined) continue;
    add(lesson.checkSkill, progress.checkCorrect ? 70 : 30, `Knowledge check: ${lesson.title}`);
  }
  // Skills shared by several criteria (e.g. saving) combine scores within an attempt.
  for (const attempt of state.attempts) {
    const bySkill = new Map<SkillId, { score: number; max: number }>();
    for (const c of attempt.evaluation.criteria) {
      const agg = bySkill.get(c.skill) ?? { score: 0, max: 0 };
      bySkill.set(c.skill, { score: agg.score + c.score, max: agg.max + c.max });
    }
    for (const [skill, agg] of bySkill) add(skill, Math.round((agg.score / agg.max) * 100), `Exercise attempt ${attempt.number}`);
    for (const r of attempt.evaluation.reasoning) {
      if (r.questionId === 'gross-net') add('income-literacy', r.correct ? 100 : 30, `Exercise attempt ${attempt.number}: gross vs. net question`);
    }
  }
  if (ledger && Object.keys(state.milestones).includes('first-banking-transaction')) {
    add('banking-operations', state.milestones['viewed-ledger-entries'] ? 85 : 65, 'Banking simulator activity');
  }
  return (Object.keys(SKILLS) as SkillId[]).map((skill) => {
    const entry = evidence.get(skill);
    const percent = entry ? Math.max(...entry.scores) : 0;
    return { skill, ...SKILLS[skill], percent, level: levelForPercent(percent), evidence: entry?.notes ?? [], hasEvidence: Boolean(entry) };
  });
}

export interface Achievement {
  id: string;
  title: string;
  description: string;
  earnedAt?: string;
}

export function computeAchievements(state: LearningState): Achievement[] {
  const attempts = state.attempts.filter(isFirstPaycheckAttempt);
  const cardAttempts = state.attempts.filter(isCardPaydownAttempt);
  const moduleLessons = lessonsForModule(FIRST_PAYCHECK_MODULE_ID).map((l) => l.id);
  const lastCompleted = moduleLessons.map((id) => state.lessons[id]).every((p) => p?.status === 'completed')
    ? moduleLessons.map((id) => state.lessons[id]!.completedAt!).sort().at(-1)
    : undefined;
  const balanced = attempts.find((a) => a.evaluation.plan.surplus >= 0 && a.submission.allocations.debt >= 0 && a.evaluation.criteria.find((c) => c.id === 'cash_flow')?.score === 20);
  const resilient = attempts.find((a) => a.outcome.surpriseCoveredBy === 'savings');
  const proficient = attempts.find((a) => a.evaluation.passed);
  const portfolioAttempts = state.attempts.filter(isPortfolioAttempt);
  const improved = [attempts, cardAttempts, portfolioAttempts].flatMap((list: ExerciseAttempt[]) => list.filter((a, i) => i > 0 && list.slice(0, i).every((prev) => prev.evaluation.score < a.evaluation.score))).sort((x, y) => x.submittedAt.localeCompare(y.submittedAt))[0];
  const creditLessons = lessonsForModule(CREDIT_CARDS_MODULE_ID).map((l) => l.id);
  const creditDone = creditLessons.map((id) => state.lessons[id]).every((p) => p?.status === 'completed')
    ? creditLessons.map((id) => state.lessons[id]!.completedAt!).sort().at(-1)
    : undefined;
  const moduleDone = (moduleId: string) => {
    const ids = lessonsForModule(moduleId).map((l) => l.id);
    return ids.every((id) => state.lessons[id]?.status === 'completed') ? ids.map((id) => state.lessons[id]!.completedAt!).sort().at(-1) : undefined;
  };
  const steady = portfolioAttempts.find((a) => a.submission.dropResponse !== 'sell_to_cash' && a.outcome.months[0]!.stockShareBps > 0);
  const portfolioProficient = portfolioAttempts.find((a) => a.evaluation.passed);
  const interestFree = cardAttempts.find((a) => a.outcome.totals.interest === 0 && a.outcome.missedPayments === 0);
  const cardProficient = cardAttempts.find((a) => a.evaluation.passed);
  const list: Achievement[] = [
    { id: 'first-transaction', title: 'First transaction', description: 'Completed your first simulated banking transaction.', earnedAt: state.milestones['first-banking-transaction'] },
    { id: 'ledger-explorer', title: 'Ledger explorer', description: 'Inspected the balanced debit and credit entries behind a transaction.', earnedAt: state.milestones['viewed-ledger-entries'] },
    { id: 'budget-builder', title: 'Budget builder', description: 'Planned a month in the budgeting simulator.', earnedAt: state.milestones['budget-planned'] },
    { id: 'module-complete', title: 'Paycheck fundamentals', description: 'Completed every lesson in “Managing Your First Paycheck”.', earnedAt: lastCompleted },
    { id: 'balanced-plan', title: 'Balanced plan', description: 'Submitted a plan that fits within take-home pay.', earnedAt: balanced?.submittedAt },
    { id: 'resilient', title: 'Shock absorber', description: 'Covered an unexpected expense entirely from emergency savings.', earnedAt: resilient?.submittedAt },
    { id: 'proficient', title: 'Proficient planner', description: 'Demonstrated proficiency in the first-paycheck exercise.', earnedAt: proficient?.submittedAt },
    { id: 'reflective', title: 'Reflect and improve', description: 'Improved on a previous attempt after reviewing feedback.', earnedAt: improved?.submittedAt },
    { id: 'credit-module-complete', title: 'Statement reader', description: 'Completed every lesson in “Credit Cards & Utilization”.', earnedAt: creditDone },
    { id: 'grace-keeper', title: 'Grace keeper', description: 'Finished the card paydown challenge without paying any interest or fees.', earnedAt: interestFree?.submittedAt },
    { id: 'card-proficient', title: 'Debt strategist', description: 'Demonstrated proficiency in the card paydown exercise.', earnedAt: cardProficient?.submittedAt },
    { id: 'first-investment', title: 'First investment', description: 'Placed your first order in the investing simulator.', earnedAt: state.milestones['first-investment-order'] },
    { id: 'investing-foundations-complete', title: 'Know what you own', description: 'Completed every lesson in “What You Own When You Invest”.', earnedAt: moduleDone(INVESTING_FOUNDATIONS_MODULE_ID) },
    { id: 'portfolio-module-complete', title: 'Allocation thinker', description: 'Completed every lesson in “Build a Diversified Portfolio”.', earnedAt: moduleDone(PORTFOLIO_MODULE_ID) },
    { id: 'steady-hand', title: 'Steady hand', description: 'Held or rebalanced through the market drop in the portfolio challenge instead of selling.', earnedAt: steady?.submittedAt },
    { id: 'portfolio-proficient', title: 'Diversified investor', description: 'Demonstrated proficiency in the portfolio challenge.', earnedAt: portfolioProficient?.submittedAt },
  ];
  return list.map((a) => (a.earnedAt ? a : { id: a.id, title: a.title, description: a.description }));
}

export interface Recommendation {
  id: string;
  title: string;
  description: string;
  to: string;
  kind: 'lesson' | 'exercise' | 'simulation' | 'review';
}

export function computeRecommendations(state: LearningState, context: { hasBudgetThisMonth: boolean; focus?: FocusArea }): Recommendation[] {
  const recs: Recommendation[] = [];
  // Unfinished work comes first: the learner already chose to do it.
  const draft = state.drafts[FIRST_PAYCHECK_EXERCISE_ID];
  if (draft) {
    recs.push({ id: 'draft-first-paycheck', title: 'Finish your plan: Managing Your First Paycheck', description: draft.basedOnAttempt ? `You were revising attempt ${draft.basedOnAttempt}. Your unsubmitted plan is saved.` : 'Your unsubmitted plan is saved. Pick up where you left off.', to: '/challenges/first-paycheck', kind: 'exercise' });
  }
  const cardDraft = state.drafts[CARD_PAYDOWN_EXERCISE_ID];
  if (cardDraft) {
    recs.push({ id: 'draft-card-paydown', title: 'Finish your plan: Pay Down a Credit Card', description: cardDraft.basedOnAttempt ? `You were revising attempt ${cardDraft.basedOnAttempt}. Your unsubmitted plan is saved.` : 'Your unsubmitted plan is saved. Pick up where you left off.', to: '/challenges/card-paydown', kind: 'exercise' });
  }
  const portfolioDraft = state.drafts[PORTFOLIO_EXERCISE_ID];
  if (portfolioDraft) {
    recs.push({ id: 'draft-portfolio', title: 'Finish your plan: Build a Diversified Portfolio', description: portfolioDraft.basedOnAttempt ? `You were revising attempt ${portfolioDraft.basedOnAttempt}. Your unsubmitted plan is saved.` : 'Your unsubmitted plan is saved. Pick up where you left off.', to: '/challenges/portfolio', kind: 'exercise' });
  }
  // The learner's chosen focus leads, until its starting lesson is done.
  const focus = getFocusOption(context.focus);
  if (focus?.start.lessonId && state.lessons[focus.start.lessonId]?.status !== 'completed') {
    recs.push({ id: `lesson-${focus.start.lessonId}`, title: focus.start.title, description: `Your focus: ${focus.label.toLowerCase()}. ${focus.start.description}`, to: focus.start.to, kind: 'lesson' });
  }
  const pathLessons = lessonsForModule(FIRST_PAYCHECK_MODULE_ID);
  const nextLesson = pathLessons.find((l) => state.lessons[l.id]?.status !== 'completed');
  if (nextLesson) {
    if (!recs.some((r) => r.id === `lesson-${nextLesson.id}`)) recs.push({ id: `lesson-${nextLesson.id}`, title: nextLesson.title, description: nextLesson.summary, to: `/learn/lesson/${nextLesson.id}`, kind: 'lesson' });
  }
  const attempts = state.attempts.filter(isFirstPaycheckAttempt);
  const best = attempts.reduce<FirstPaycheckAttempt | undefined>((b, a) => (!b || a.evaluation.score > b.evaluation.score ? a : b), undefined);
  if (draft) {
    // Already recommended above.
  } else if (!attempts.length) {
    recs.push({ id: 'exercise-first-paycheck', title: 'Challenge: Managing Your First Paycheck', description: nextLesson ? 'Available any time — the lessons will make it easier.' : 'Put the lessons into practice with a $65,000 salary scenario.', to: '/challenges/first-paycheck', kind: 'exercise' });
  } else if (best && !best.evaluation.passed) {
    const weakest = [...best.evaluation.criteria].sort((x, y) => x.score / x.max - y.score / y.max)[0]!;
    recs.push({ id: 'retry-first-paycheck', title: 'Retry: Managing Your First Paycheck', description: `Best score ${best.evaluation.score}/100. Focus on ${weakest.label.toLowerCase()}.`, to: '/challenges/first-paycheck', kind: 'exercise' });
  } else if (best) {
    recs.push({ id: 'review-first-paycheck', title: 'Compare an alternative plan', description: 'Try a different housing or transportation choice and compare outcomes side by side.', to: '/challenges/first-paycheck', kind: 'review' });
  }
  // The card exercise follows its lessons, or comes early for learners focused on debt.
  const creditLessonsDone = lessonsForModule(CREDIT_CARDS_MODULE_ID).every((l) => state.lessons[l.id]?.status === 'completed');
  if (!cardDraft && !state.attempts.some(isCardPaydownAttempt) && (creditLessonsDone || (context.focus === 'debt' && state.lessons['pf-card-interest']?.status === 'completed'))) {
    recs.push({ id: 'exercise-card-paydown', title: 'Challenge: Pay Down a Credit Card', description: 'Plan three months of payments on a $1,800 balance and see the interest, fees and utilization that follow.', to: '/challenges/card-paydown', kind: 'exercise' });
  }
  // The portfolio challenge follows its lessons.
  const portfolioLessonsDone = lessonsForModule(PORTFOLIO_MODULE_ID).every((l) => state.lessons[l.id]?.status === 'completed');
  if (!portfolioDraft && !state.attempts.some(isPortfolioAttempt) && portfolioLessonsDone) {
    recs.push({ id: 'exercise-portfolio', title: 'Challenge: Build a Diversified Portfolio', description: 'Invest $25,000 for a moderate risk profile, then decide what to do when the market drops.', to: '/challenges/portfolio', kind: 'exercise' });
  }
  if ((!state.lessons['pf-accounts-ledger'] || state.lessons['pf-accounts-ledger'].status !== 'completed') && !recs.some((r) => r.id === 'lesson-pf-accounts-ledger')) {
    recs.push({ id: 'lesson-pf-accounts-ledger', title: 'Your accounts and the ledger', description: 'Learn how posted and available balances work.', to: '/learn/lesson/pf-accounts-ledger', kind: 'lesson' });
  }
  if (!context.hasBudgetThisMonth) {
    recs.push({ id: 'plan-budget', title: 'Plan this month’s budget', description: 'Set planned amounts and compare them with actual simulated spending.', to: '/simulations/budget', kind: 'simulation' });
  }
  if (!state.milestones['first-banking-transaction']) {
    recs.push({ id: 'banking', title: 'Move money in the banking simulator', description: 'Transfer to savings or pay a bill, then inspect the ledger entries.', to: '/simulations/banking', kind: 'simulation' });
  }
  return recs.slice(0, 4);
}

export interface DivisionProgress {
  divisionId: string;
  title: string;
  status: 'available' | 'planned';
  lessonsCompleted: number;
  lessonsTotal: number;
}

export function divisionProgress(state: LearningState): DivisionProgress[] {
  return DIVISIONS.map((d) => {
    const lessonIds = d.modules.flatMap((m) => m.lessonIds);
    return {
      divisionId: d.id,
      title: d.title,
      status: d.status,
      lessonsCompleted: lessonIds.filter((id) => state.lessons[id]?.status === 'completed').length,
      lessonsTotal: lessonIds.length,
    };
  });
}

export function completedLessonCount(state: LearningState): number {
  return LESSONS.filter((l) => state.lessons[l.id]?.status === 'completed').length;
}
