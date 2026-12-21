import { describe, expect, it } from 'vitest';
import { computeBalances, reconcile } from '../../ledger/ledger';
import { computePositions } from '../../holdings/positions';
import { createProfileSeed } from '../../scenarios/profileSeed';
import { financialSnapshot, PROFILE_SCOPE } from '../../identity/summary';
import { buildDraft } from '../drafts';
import { evaluatePortfolio } from './evaluatePortfolio';
import { PORTFOLIO_CHALLENGE, emptyPortfolioSubmission, validatePortfolioSubmission, type PortfolioSubmission } from './portfolioChallenge';
import { portfolioMix } from './portfolioMix';
import { PORTFOLIO_HINT_COUNT, PORTFOLIO_INSTRUMENT_IDS, PORTFOLIO_QUESTIONS } from './portfolioRules';
import { compareDropResponses, monthClose, scenarioPrices, simulatePortfolio } from './simulatePortfolio';

const recordedAt = '2026-12-14T00:00:00.000Z';
const reasoned = { answers: { diversify: 'b', panic: 'a', rebalance: 'b' }, rationale: 'A 60/40 mix of index funds fits a moderate profile, and rebalancing in the drop keeps the risk level Jordan chose.' };
const SIXTY_FORTY = { SBXT: 10_000_00, SBXI: 5_000_00, SBXB: 9_000_00, SBXM: 1_000_00 };

function plan(overrides: Partial<PortfolioSubmission> = {}): PortfolioSubmission {
  return { ...emptyPortfolioSubmission(), allocations: SIXTY_FORTY, dropResponse: 'rebalance', ...reasoned, ...overrides };
}

const run = (s: PortfolioSubmission, id = 'ch-portfolio-1') => {
  const seed = createProfileSeed(recordedAt);
  const result = simulatePortfolio(seed.ledger, s, { challengeId: id, recordedAt });
  if (!result.ok) throw new Error(result.error.message);
  return { seed, ...result.value };
};

describe('portfolio challenge: validation', () => {
  it('accepts a blank plan and returns a clean copy without zero amounts', () => {
    const result = validatePortfolioSubmission({ ...emptyPortfolioSubmission(), allocations: { SBXT: 0, SBXB: 100_00 }, extra: 1 });
    expect(result.ok && result.value).toEqual({ ...emptyPortfolioSubmission(), allocations: { SBXB: 100_00 } });
  });

  it.each([
    ['an unknown investment', { allocations: { NOPE: 1_00 } }, 'allocations'],
    ['fractional cents', { allocations: { SBXT: 10.5 } }, 'SBXT'],
    ['a negative amount', { allocations: { SBXT: -1 } }, 'SBXT'],
    ['more than the money available', { allocations: { SBXT: 20_000_00, SBXB: 6_000_00 } }, 'allocations'],
    ['an unknown drop response', { dropResponse: 'panic' }, 'dropResponse'],
    ['an answer that is not an option', { answers: { panic: 'z' } }, 'panic'],
    ['too many hints', { hintsUsed: 4 }, 'hintsUsed'],
  ])('rejects %s', (_label, change, field) => {
    const result = validatePortfolioSubmission({ ...emptyPortfolioSubmission(), ...change });
    expect(!result.ok && result.error.field).toBe(field);
  });

  it('lets a draft add up to more than the money available, but not a submission', () => {
    const over = { ...emptyPortfolioSubmission(), allocations: { SBXT: 30_000_00 } };
    expect(validatePortfolioSubmission(over).ok).toBe(false);
    expect(buildDraft(PORTFOLIO_CHALLENGE.id, { submission: over, step: 1, maxStep: 1, startedAt: recordedAt }, recordedAt).ok).toBe(true);
  });
});

describe('portfolio challenge: rules', () => {
  it('match the scenario definition', () => {
    expect(PORTFOLIO_INSTRUMENT_IDS).toEqual(PORTFOLIO_CHALLENGE.instruments.map((i) => i.instrumentId));
    expect(PORTFOLIO_QUESTIONS).toEqual(Object.fromEntries(PORTFOLIO_CHALLENGE.reasoning.map((q) => [q.id, q.options.map((o) => o.id)])));
    expect(PORTFOLIO_HINT_COUNT).toBe(PORTFOLIO_CHALLENGE.hints.length);
  });
});

describe('portfolio challenge: mix', () => {
  it('reports stock, bond and cash shares, classes, the largest company and fund costs', () => {
    const mix = portfolioMix({ allocations: { ...SIXTY_FORTY, SBXM: 0, MDWB: 1_000_00 } }, PORTFOLIO_CHALLENGE);
    expect(mix).toMatchObject({ allocated: 25_000_00, uninvested: 0, stockShareBps: 6_400, bondShareBps: 3_600, cashShareBps: 0 });
    expect(mix.meaningfulClasses.sort()).toEqual(['bonds', 'international_equity', 'us_equity']);
    expect(mix.largestStock).toMatchObject({ instrument: { symbol: 'MDWB' }, weightBps: 400 });
    // (10,000 × 5 + 5,000 × 8 + 9,000 × 7) ÷ 25,000 = 6.12 basis points.
    expect(mix.weightedExpenseRatioBps).toBe(6);
  });
});

describe('portfolio challenge: simulation', () => {
  it('scripts prices from the start price and monthly returns, ending each month on a trading day', () => {
    const prices = scenarioPrices(PORTFOLIO_CHALLENGE).get('SBXT')!;
    expect(prices).toHaveLength(13);
    expect(prices.slice(0, 3)).toEqual([118_00, 119_77, 120_73]);
    expect(monthClose(PORTFOLIO_CHALLENGE, 1)).toBe('2027-01-29');
    expect(monthClose(PORTFOLIO_CHALLENGE, 12)).toBe('2027-12-31');
  });

  it('buys the plan in isolated challenge accounts with balanced postings and leaves the profile alone', () => {
    const { seed, ledger, outcome } = run(plan({ dropResponse: 'hold' }));
    expect(reconcile(ledger).ok).toBe(true);
    expect(financialSnapshot(ledger, PROFILE_SCOPE, seed.today)).toEqual(financialSnapshot(seed.ledger, PROFILE_SCOPE, seed.today));
    expect(ledger.accounts['ch-portfolio-1:brokerage']).toMatchObject({ kind: 'brokerage_cash', scope: 'challenge', challengeId: 'ch-portfolio-1' });
    expect(outcome.purchases.map((p) => p.instrumentId)).toEqual(['SBXT', 'SBXI', 'SBXB', 'SBXM']);
    expect(outcome.purchases.every((p) => p.amount <= SIXTY_FORTY[p.instrumentId as keyof typeof SIXTY_FORTY])).toBe(true);
    expect(outcome.uninvested).toBe(25_000_00 - outcome.purchases.reduce((t, p) => t + p.amount, 0));
    expect(outcome.months).toHaveLength(13);
    expect(outcome.months[0]).toMatchObject({ date: '2027-01-04', stockShareBps: 6_000 });
    // The drop bottoms at the May close; a 60/40 mix falls far less than stocks alone.
    expect(outcome.low.date).toBe('2027-05-31');
    expect(outcome.maxDrawdownBps).toBeGreaterThan(1_000);
    expect(outcome.maxDrawdownBps).toBeLessThan(1_500);
    expect(outcome.months[5]!.stockShareBps).toBe(5_290);
    // Money market interest is paid in cash at each month-end.
    expect(outcome.payouts).toBe(12 * 3_20);
    const cash = computeBalances(ledger)['ch-portfolio-1:brokerage']!.posted;
    expect(cash).toBe(outcome.ending.cash);
    expect(outcome.ending.value).toBe(outcome.months[12]!.value);
  });

  it('rebalances at the low point back to the starting shares by selling bonds and buying stocks', () => {
    const { ledger, outcome } = run(plan({ dropResponse: 'rebalance' }));
    const sides = Object.fromEntries(outcome.dropTrades.map((t) => [t.instrumentId, t.side]));
    expect(sides).toMatchObject({ SBXB: 'sell', SBXT: 'buy', SBXI: 'buy' });
    expect(outcome.dropTrades.every((t) => ledger.transactions.some((x) => x.id === t.transactionId && x.effectiveDate === '2027-05-31'))).toBe(true);
    // After rebalancing, stocks are back to about 60% of the value.
    const after = run(plan({ dropResponse: 'rebalance' }), 'ch-portfolio-2').outcome;
    expect(Math.abs(after.months[5]!.stockShareBps - 6_000)).toBeLessThan(20);
  });

  it('sells every stock holding into the money market fund when told to sell', () => {
    const { ledger, outcome } = run(plan({ allocations: { SBXT: 15_000_00, LRKS: 2_000_00, SBXB: 8_000_00 }, dropResponse: 'sell_to_cash' }));
    expect(outcome.dropTrades.filter((t) => t.side === 'sell').map((t) => t.instrumentId).sort()).toEqual(['LRKS', 'SBXT']);
    expect(outcome.dropTrades.at(-1)).toMatchObject({ instrumentId: 'SBXM', side: 'buy' });
    const held = computePositions(ledger).filter((p) => p.securitiesAccountId === 'ch-portfolio-1:holdings' && p.quantityUnits > 0).map((p) => p.instrumentId).sort();
    expect(held).toEqual(['SBXB', 'SBXM']);
    expect(outcome.months[6]!.stockShareBps).toBe(0);
  });

  it('refuses to simulate the same attempt twice', () => {
    const { ledger } = run(plan());
    expect(simulatePortfolio(ledger, plan(), { challengeId: 'ch-portfolio-1', recordedAt }).ok).toBe(false);
  });

  it('compares the three drop responses for the same opening portfolio', () => {
    const comparison = compareDropResponses(plan())!;
    expect(comparison.rebalance).toBeGreaterThan(comparison.hold);
    expect(comparison.hold).toBeGreaterThan(comparison.sell_to_cash);
    expect(comparison.sell_to_cash).toBeLessThan(PORTFOLIO_CHALLENGE.capital);
  });
});

describe('portfolio challenge: evaluation', () => {
  const score = (s: PortfolioSubmission) => evaluatePortfolio(s, run(s).outcome);

  it('gives a diversified 60/40 plan that rebalances full marks', () => {
    const evaluation = score(plan());
    expect(evaluation.criteria.map((c) => [c.id, c.score])).toEqual([['diversification', 20], ['risk_fit', 20], ['invested', 10], ['drop_response', 25], ['reasoning', 25]]);
    expect(evaluation).toMatchObject({ score: 100, level: 'mastered', passed: true });
  });

  it('scores holding a little below rebalancing, and explains the comparison', () => {
    const evaluation = score(plan({ dropResponse: 'hold' }));
    const drop = evaluation.criteria.find((c) => c.id === 'drop_response')!;
    expect(drop.score).toBe(20);
    expect(drop.feedback.join(' ')).toContain('if rebalanced');
    expect(evaluation.level).toBe('mastered');
  });

  it('caps a plan that sells at the low point at Developing', () => {
    const evaluation = score(plan({ dropResponse: 'sell_to_cash' }));
    expect(evaluation.score).toBe(75);
    expect(evaluation).toMatchObject({ level: 'developing', passed: false });
    expect(evaluation.headline).toContain('locked in the loss');
  });

  it('penalizes concentration in single companies and a mix outside the risk profile', () => {
    const evaluation = score(plan({ allocations: { LRKS: 15_000_00, MDWB: 10_000_00 }, dropResponse: 'hold' }));
    const by = Object.fromEntries(evaluation.criteria.map((c) => [c.id, c.score]));
    expect(by).toMatchObject({ diversification: 0, risk_fit: 0, invested: 10 });
    expect(evaluation.level).toBe('not_yet');
    expect(evaluation.headline).toContain('single company');
  });

  it('scores idle cash and an all-cash plan', () => {
    const idle = score(plan({ allocations: { SBXT: 9_000_00, SBXB: 6_000_00 } }));
    expect(idle.criteria.find((c) => c.id === 'invested')!.score).toBe(0);
    const cash = score(plan({ allocations: { SBXM: 25_000_00 }, dropResponse: 'sell_to_cash' }));
    expect(cash.criteria.find((c) => c.id === 'risk_fit')!.score).toBe(0);
    // With no stocks, the drop leaves nothing to decide.
    expect(cash.criteria.find((c) => c.id === 'drop_response')!.score).toBe(25);
  });
});
