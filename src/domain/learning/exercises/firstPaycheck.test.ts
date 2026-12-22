import { describe, expect, it } from 'vitest';
import { dollars } from '../../core/money';
import { computeBalances, reconcile } from '../../ledger/ledger';
import { createProfileSeed } from '../../scenarios/profileSeed';
import { financialSnapshot, PROFILE_SCOPE } from '../../identity/summary';
import { emptySubmission, FIRST_PAYCHECK, summarizePlan, type FirstPaycheckSubmission } from './firstPaycheck';
import { simulateFirstPaycheckMonth } from './simulateMonth';
import { evaluateFirstPaycheck } from './evaluateFirstPaycheck';

const recordedAt = '2026-12-14T00:00:00.000Z';

function submission(overrides: Partial<FirstPaycheckSubmission['allocations']>, extra: Partial<FirstPaycheckSubmission> = {}): FirstPaycheckSubmission {
  const base = emptySubmission();
  return {
    ...base,
    allocations: { ...base.allocations, housing: dollars(1250), utilities: dollars(180), groceries: dollars(400), transportation: dollars(95), discretionary: dollars(500), emergency: dollars(600), ...overrides },
    answers: { 'housing-tradeoff': 'b', 'surprise-expense': 'a', 'gross-net': 'b' },
    rationale: 'I chose the studio so I could save $600 a month and still cover the loan minimum comfortably.',
    emergencyTargetMonths: 3,
    ...extra,
  };
}

const run = (s: FirstPaycheckSubmission, id = 'attempt-1') => {
  const seed = createProfileSeed(recordedAt);
  const result = simulateFirstPaycheckMonth(seed.ledger, s, { challengeId: id, recordedAt });
  if (!result.ok) throw new Error(result.error.message);
  return { seed, ...result.value };
};

describe('first paycheck exercise', () => {
  it('uses the computed minimum loan payment and take-home pay', () => {
    expect(FIRST_PAYCHECK.studentLoan.minimumPayment).toBe(dollars(238.76));
    const plan = summarizePlan(submission({}));
    expect(plan.takeHome).toBe(dollars(4359.04));
    expect(plan.totalPlanned).toBe(dollars(1250 + 180 + 400 + 95 + 238.76 + 600 + 500));
    expect(plan.surplus).toBe(plan.takeHome - plan.totalPlanned);
    expect(plan.essentials).toBe(dollars(1250 + 180 + 400 + 95 + 238.76));
    expect(plan.emergencyTarget).toBe(plan.essentials * 3);
  });

  it('simulates the month in isolated challenge accounts without touching the profile', () => {
    const { seed, ledger, outcome } = run(submission({}));
    expect(reconcile(ledger).ok).toBe(true);
    const before = financialSnapshot(seed.ledger, PROFILE_SCOPE, seed.today);
    const after = financialSnapshot(ledger, PROFILE_SCOPE, seed.today);
    expect(after.netWorth).toBe(before.netWorth);
    expect(after.accounts.map((a) => a.account.id)).toEqual(before.accounts.map((a) => a.account.id));
    // Challenge balances come from postings: 300 + 600 saved − 650 surprise.
    expect(outcome.ending.savings).toBe(dollars(250));
    expect(outcome.surpriseCoveredBy).toBe('savings');
    expect(outcome.ending.card).toBe(0);
    expect(outcome.loanInterestPaid).toBe(10277); // 22,000 × 5.5% × 31/365
    expect(outcome.loanPrincipalPaid).toBe(dollars(238.76) - 10277);
    expect(computeBalances(ledger)[outcome.accountIds.checking]!.posted).toBe(outcome.ending.checking);
    expect(outcome.ending.checking).toBe(summarizePlan(submission({})).surplus);
  });

  it('puts the surprise on the credit card when there is no buffer', () => {
    const { outcome } = run(submission({ emergency: 0, discretionary: dollars(2195.28) }, { }), 'attempt-2');
    // $300 of starting savings plus $350 of checking cover the surprise, which leaves the
    // final discretionary purchase ($731.76) without cash: it lands on the credit card.
    expect(outcome.surpriseCoveredBy).toBe('mixed');
    expect(outcome.ending.card).toBe(dollars(731.76));
    expect(outcome.timeline.find((e) => e.outcome === 'paid_with_card')?.label).toBe('Discretionary spending (3 of 3)');
    expect(outcome.cardInterestProjection).toBeGreaterThan(0);
  });

  it('records missed obligations when the plan is in deficit', () => {
    const s = submission({ housing: dollars(1550), transportation: dollars(540), discretionary: dollars(1200), emergency: dollars(600) });
    const { outcome, ledger } = run(s, 'attempt-3');
    expect(reconcile(ledger).ok).toBe(true);
    expect(outcome.timeline.some((e) => e.outcome === 'paid_with_card')).toBe(true);
    const evaluation = evaluateFirstPaycheck(s, outcome);
    expect(evaluation.passed).toBe(false);
    expect(evaluation.criteria.find((c) => c.id === 'cash_flow')!.score).toBe(0);
    expect(evaluation.criteria.find((c) => c.id === 'prioritization')!.feedback.join(' ')).toMatch(/deficit/);
  });

  it('refuses to simulate the same attempt twice', () => {
    const { ledger } = run(submission({}), 'attempt-x');
    const again = simulateFirstPaycheckMonth(ledger, submission({}), { challengeId: 'attempt-x', recordedAt });
    expect(again.ok).toBe(false);
  });

  it('rewards a complete, resilient, well-reasoned plan', () => {
    const s = submission({ discretionary: dollars(1595.28) });
    const plan = summarizePlan(s);
    expect(plan.surplus).toBe(0);
    const { outcome } = run(s, 'attempt-4');
    const evaluation = evaluateFirstPaycheck(s, outcome);
    expect(evaluation.score).toBe(evaluation.criteria.reduce((t, c) => t + c.score, 0));
    expect(evaluation.criteria.map((c) => [c.id, c.score])).toEqual([
      ['completeness', 20], ['cash_flow', 20], ['savings', 20], ['prioritization', 20], ['emergency_plan', 10], ['reasoning', 10],
    ]);
    expect(evaluation.level).toBe('mastered');
    expect(evaluation.consequences[0]).toMatch(/emergency savings absorbed/);
  });

  it('does not let a high score hide a missed minimum payment', () => {
    const s = submission({ debt: dollars(100), discretionary: dollars(1734.04) });
    const evaluation = evaluateFirstPaycheck(s, undefined);
    expect(evaluation.level).not.toBe('mastered');
    expect(evaluation.passed).toBe(false);
  });

  it('does not penalize different lifestyles that still balance', () => {
    const shared = submission({ housing: dollars(950), transportation: dollars(540), discretionary: dollars(1450.28) });
    const studio = submission({ housing: dollars(1250), transportation: dollars(95), discretionary: dollars(1495.28) });
    expect(summarizePlan(shared).surplus).toBe(0);
    expect(summarizePlan(studio).surplus).toBe(dollars(100));
    expect(evaluateFirstPaycheck(shared, undefined).passed).toBe(true);
    expect(evaluateFirstPaycheck(studio, undefined).passed).toBe(true);
  });

  it('explains unanswered questions and short rationales', () => {
    const s = submission({}, { answers: {}, rationale: 'short' });
    const evaluation = evaluateFirstPaycheck(s, undefined);
    const reasoning = evaluation.criteria.find((c) => c.id === 'reasoning')!;
    expect(reasoning.score).toBe(0);
    expect(evaluation.reasoning.every((r) => r.feedback === 'Not answered.')).toBe(true);
  });
});

describe('first-paycheck rules split', () => {
  it('agrees with the full exercise definition', async () => {
    const rules = await import('./firstPaycheckRules');
    expect(rules.FIRST_PAYCHECK_CATEGORIES).toEqual(FIRST_PAYCHECK.categories.map((c) => ({ id: c.id, label: c.label })));
    expect(rules.FIRST_PAYCHECK_QUESTIONS).toEqual(Object.fromEntries(FIRST_PAYCHECK.reasoning.map((q) => [q.id, q.options.map((o) => o.id)])));
    expect(rules.FIRST_PAYCHECK_HINT_COUNT).toBe(FIRST_PAYCHECK.hints.length);
  });
});
