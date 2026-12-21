import { describe, expect, it } from 'vitest';
import { reconcile } from '../../ledger/ledger';
import { createProfileSeed } from '../../scenarios/profileSeed';
import { financialSnapshot, PROFILE_SCOPE } from '../../identity/summary';
import { buildDraft } from '../drafts';
import { CARD_PAYDOWN, emptyCardPaydownSubmission, validateCardPaydownSubmission, type CardPaydownSubmission } from './cardPaydown';
import { evaluateCardPaydown } from './evaluateCardPaydown';
import { CARD_PAYDOWN_HINT_COUNT, CARD_PAYDOWN_QUESTIONS } from './cardPaydownRules';
import { previewCardPlan, simulateCardPaydown } from './simulateCardPaydown';

const recordedAt = '2026-12-14T00:00:00.000Z';
const reasoned = { answers: { grace: 'b', timing: 'a', utilization: 'b' }, rationale: 'Paying the statement in full keeps the grace period, so groceries on the card cost nothing extra.' };

function plan(overrides: Partial<CardPaydownSubmission>): CardPaydownSubmission {
  return { ...emptyCardPaydownSubmission(), ...reasoned, ...overrides };
}

const run = (s: CardPaydownSubmission, id = 'ch-card-1', definition = CARD_PAYDOWN) => {
  const seed = createProfileSeed(recordedAt);
  const result = simulateCardPaydown(seed.ledger, s, { challengeId: id, recordedAt }, definition);
  if (!result.ok) throw new Error(result.error.message);
  return { seed, ...result.value };
};

describe('card paydown: rules', () => {
  it('match the scenario definition', () => {
    expect(CARD_PAYDOWN_QUESTIONS).toEqual(Object.fromEntries(CARD_PAYDOWN.reasoning.map((q) => [q.id, q.options.map((o) => o.id)])));
    expect(CARD_PAYDOWN_HINT_COUNT).toBe(CARD_PAYDOWN.hints.length);
  });
});

describe('card paydown: validation', () => {
  it('accepts a blank plan and returns a clean copy', () => {
    const result = validateCardPaydownSubmission({ ...emptyCardPaydownSubmission(), extra: 'ignored' });
    expect(result.ok && Object.keys(result.value)).toEqual(['plan', 'fixedAmount', 'timing', 'everyday', 'buffer', 'answers', 'rationale', 'hintsUsed']);
  });

  it.each([
    ['an unknown plan', { plan: 'all' }, 'plan'],
    ['a fixed plan with no amount', { plan: 'fixed', fixedAmount: 0 }, 'fixedAmount'],
    ['fractional cents', { fixedAmount: 10.5 }, 'fixedAmount'],
    ['a negative cushion', { buffer: -1 }, 'buffer'],
    ['an unknown payment day', { timing: 'someday' }, 'timing'],
    ['an answer to an unknown question', { answers: { nope: 'a' } }, 'answers'],
    ['an answer that is not an option', { answers: { grace: 'z' } }, 'grace'],
    ['too many hints', { hintsUsed: 9 }, 'hintsUsed'],
  ])('rejects %s', (_label, change, field) => {
    const result = validateCardPaydownSubmission({ ...emptyCardPaydownSubmission(), ...change });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.field).toBe(field);
  });

  it('saves drafts for this exercise', () => {
    const draft = buildDraft(CARD_PAYDOWN.id, { submission: plan({ plan: 'statement' }), step: 2, maxStep: 3, startedAt: recordedAt }, recordedAt);
    expect(draft.ok && draft.value).toMatchObject({ exerciseId: CARD_PAYDOWN.id, exerciseVersion: 1, step: 2 });
  });
});

describe('card paydown: simulation', () => {
  it('previews the opening statement and the first payment without recording anything', () => {
    const preview = previewCardPlan(plan({ plan: 'statement', timing: 'after_statement', everyday: 'debit', buffer: 500_00 }));
    expect(preview?.opening).toMatchObject({ carriedIn: true, close: '2027-01-31', due: '2027-02-25', closingBalance: 1_800_00, minimumDue: 35_00, utilizationBps: 6000 });
    // Feb 5: $1,200 + $3,400 pay − $2,350 bills = $2,250 in checking; $500 is kept back.
    expect(preview?.firstPayment).toEqual({ date: '2027-02-05', amount: 1_750_00, outcome: 'card_payment' });
  });

  it('pays the statement in full by the due date: no interest, no fees, and the profile is untouched', () => {
    const { seed, ledger, outcome } = run(plan({ plan: 'statement', timing: 'due_date', everyday: 'card', buffer: 0 }));
    expect(outcome.totals).toEqual({ interest: 0, fees: 0, payments: 1_800_00 + 450_00 + 450_00, cardPurchases: 3 * 450_00 });
    expect(outcome.statements.map((s) => [s.month, s.closingBalance, s.status])).toEqual([
      ['2027-01', 1_800_00, 'paid_in_full'],
      ['2027-02', 450_00, 'paid_in_full'],
      ['2027-03', 450_00, 'paid_in_full'],
      ['2027-04', 450_00, 'open'],
    ]);
    expect(outcome.ending).toEqual({ checking: 1_650_00, card: 450_00 });
    expect(outcome.finalUtilizationBps).toBe(1500);
    // Lowest point: Feb 25, after paying $1,800 from $2,250.
    expect(outcome.lowestChecking).toEqual({ amount: 450_00, date: '2027-02-25' });
    expect(outcome.period).toEqual({ from: '2027-02-01', to: '2027-05-01' });
    expect(reconcile(ledger).ok).toBe(true);
    expect(financialSnapshot(ledger, PROFILE_SCOPE, seed.today)).toEqual(financialSnapshot(seed.ledger, PROFILE_SCOPE, seed.today));
  });

  it('charges interest on the average daily balance once the grace period is lost (hand-checked)', () => {
    // $300 on Feb 5, groceries from checking: $1,800 for 4 days, then $1,500 for 24 days.
    // (1,800 × 4 + 1,500 × 24) dollar-days × 24.99% ÷ 365 = $29.58.
    const { outcome } = run(plan({ plan: 'fixed', fixedAmount: 300_00, timing: 'after_statement', everyday: 'debit' }));
    expect(outcome.statements[1]).toMatchObject({ month: '2027-02', interest: 29_58, payments: 300_00, purchases: 0, closingBalance: 1_529_58, status: 'minimum_met' });
    const interest = outcome.timeline.filter((e) => e.outcome === 'interest');
    expect(interest.map((e) => [e.date, e.amount])).toEqual(outcome.statements.slice(1).map((s) => [s.close, s.interest]));
    expect(outcome.totals.interest).toBe(outcome.statements.reduce((t, s) => t + s.interest, 0));
  });

  it('minimum on the due date with groceries on the card costs the most (hand-checked February)', () => {
    // 1,800 × 6 + 1,950 × 7 + 2,100 × 7 + 2,250 × 4 + 2,215 × 4 = 57,010 dollar-days → $39.03.
    const { outcome } = run(plan({ plan: 'minimum', timing: 'due_date', everyday: 'card' }));
    expect(outcome.statements[1]).toMatchObject({ interest: 39_03, payments: 35_00, purchases: 450_00 });
    expect(outcome.totals.fees).toBe(0);
    expect(outcome.ending.card).toBeGreaterThan(CARD_PAYDOWN.card.balance);
    expect(outcome.finalUtilizationBps).toBeGreaterThan(9000);
  });

  it('posts a late fee the day after a missed due date, capped at the minimum', () => {
    const broke = { ...CARD_PAYDOWN, startingChecking: 0, monthlyEssentials: CARD_PAYDOWN.monthlyTakeHome };
    const { ledger, outcome } = run(plan({ plan: 'minimum', timing: 'due_date', everyday: 'card' }), 'ch-card-late', broke);
    const fee = outcome.timeline.find((e) => e.outcome === 'late_fee');
    expect(fee).toMatchObject({ date: '2027-02-26', amount: 30_00 });
    expect(outcome.statements[0]?.status).toBe('missed');
    expect(outcome.missedPayments).toBe(3);
    expect(ledger.transactions.find((t) => t.id === fee?.transactionIds[0])?.type).toBe('fee');
  });

  it('refuses to simulate the same attempt twice', () => {
    const { ledger } = run(plan({}));
    const again = simulateCardPaydown(ledger, plan({}), { challengeId: 'ch-card-1', recordedAt });
    expect(!again.ok && again.error.code).toBe('INVALID_STATE');
  });
});

describe('card paydown: evaluation', () => {
  it('rewards a fee-free, interest-free plan with a cushion', () => {
    const s = plan({ plan: 'statement', timing: 'due_date', everyday: 'card', buffer: 0 });
    const evaluation = evaluateCardPaydown(s, run(s).outcome);
    expect(evaluation.criteria.map((c) => [c.id, c.score, c.max])).toEqual([
      ['on_time', 25, 25], ['interest', 25, 25], ['utilization', 13, 15], ['cushion', 15, 15], ['reasoning', 20, 20],
    ]);
    expect(evaluation).toMatchObject({ score: 98, maxScore: 100, level: 'mastered', passed: true, baselineInterest: 151_37 });
    expect(evaluation.criteria.find((c) => c.id === 'interest')?.feedback.join(' ')).toContain('would have cost $151.37');
  });

  it('marks an emptied checking account even when no interest is paid', () => {
    const s = plan({ plan: 'statement', timing: 'after_statement', everyday: 'debit', buffer: 0 });
    const evaluation = evaluateCardPaydown(s, run(s).outcome);
    expect(evaluation.criteria.find((c) => c.id === 'cushion')).toMatchObject({ score: 0, verdict: 'needs_work' });
    expect(evaluation.level).toBe('proficient');
  });

  it('paying only the minimum is the baseline and stays at Developing', () => {
    const s = plan({ plan: 'minimum', timing: 'due_date', everyday: 'card' });
    const { outcome } = run(s);
    const evaluation = evaluateCardPaydown(s, outcome);
    expect(outcome.totals.interest).toBe(evaluation.baselineInterest);
    expect(evaluation).toMatchObject({ score: 62, level: 'developing', passed: false });
  });

  it('caps a plan with a missed payment at Developing', () => {
    const broke = { ...CARD_PAYDOWN, startingChecking: 0, monthlyEssentials: CARD_PAYDOWN.monthlyTakeHome };
    const s = plan({ plan: 'minimum', timing: 'due_date', everyday: 'card' });
    const evaluation = evaluateCardPaydown(s, run(s, 'ch-late', broke).outcome, broke);
    expect(evaluation.criteria.find((c) => c.id === 'on_time')?.score).toBe(0);
    expect(evaluation.passed).toBe(false);
    expect(evaluation.headline).toMatch(/minimum payment was missed/);
  });
});
