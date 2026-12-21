import { describe, expect, it } from 'vitest';
import { dollars } from '@/domain/core/money';
import { computeBalances, reconcile } from '@/domain/ledger/ledger';
import { PROFILE_ACCOUNTS as A } from '@/domain/scenarios/profileSeed';
import { SPENDING_CATEGORIES } from '@/domain/ledger/systemAccounts';
import { FIRST_PAYCHECK, emptySubmission, type FirstPaycheckSubmission } from '@/domain/learning/exercises/firstPaycheck';
import { CARD_PAYDOWN, emptyCardPaydownSubmission } from '@/domain/learning/exercises/cardPaydown';
import { PORTFOLIO_CHALLENGE, emptyPortfolioSubmission } from '@/domain/learning/exercises/portfolioChallenge';
import { InMemoryRepository } from '@/data/repository';
import { SimulationApi } from './simulationApi';
import { SCHEMA_VERSION, type AppState } from './appState';
import v1Fixture from './migrations/fixtures/v1-before-card-statements.json';
import { selectBudgetView, selectCardSummary, selectGoals, selectSnapshot, selectSkills, selectAchievements, selectRecommendations } from './selectors';

let tick = 0;
const now = () => `2026-12-14T12:00:${String(tick++ % 60).padStart(2, '0')}.000Z`;

async function makeApi(repository = new InMemoryRepository()) {
  const api = new SimulationApi({ repository, now });
  await api.ready;
  return { api, repository };
}

const balance = (api: SimulationApi, id: string) => computeBalances(api.getState().ledger)[id]!;

describe('SimulationApi (integration)', () => {
  it('starts from a reconciled seed and persists it', async () => {
    const { api, repository } = await makeApi();
    expect(api.getStatus()).toMatchObject({ kind: 'ready', restored: false });
    expect(api.reconcile().ok).toBe(true);
    expect(repository.saves).toBe(1);
  });

  it('processes a transfer, notifies subscribers and persists the change', async () => {
    const { api, repository } = await makeApi();
    let notified = 0;
    api.subscribe(() => notified++);
    const before = selectSnapshot(api.getState());
    const result = await api.transfer({ fromAccountId: A.checking, toAccountId: A.savings, amount: dollars(500) }, 'k1');
    expect(result.ok).toBe(true);
    expect(notified).toBeGreaterThan(0);
    const after = selectSnapshot(api.getState());
    expect(after.checking).toBe(before.checking - dollars(500));
    expect(after.savings).toBe(before.savings + dollars(500));
    expect(after.netWorth).toBe(before.netWorth);
    expect(repository.saves).toBe(2);
    expect(api.getState().learning.milestones['first-banking-transaction']).toBeDefined();
  });

  it('returns validation errors without changing state', async () => {
    const { api } = await makeApi();
    const state = api.getState();
    const result = await api.transfer({ fromAccountId: A.checking, toAccountId: A.savings, amount: dollars(999999) }, 'k-over');
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe('INSUFFICIENT_FUNDS');
      expect(result.error.field).toBe('amount');
    }
    expect(api.getState()).toBe(state);
  });

  it('ignores a double-submitted request (idempotency)', async () => {
    const { api } = await makeApi();
    const input = { fromAccountId: A.checking, amount: dollars(20), categoryAccountId: SPENDING_CATEGORIES.dining, payee: 'Cafe' };
    const [a, b] = await Promise.all([api.recordExpense(input, 'same'), api.recordExpense(input, 'same')]);
    expect(a.ok && b.ok).toBe(true);
    if (a.ok && b.ok) expect(b.value.transaction.id).toBe(a.value.transaction.id);
    expect(api.getState().ledger.transactions.filter((t) => t.idempotencyKey === 'same')).toHaveLength(1);
  });

  it('restores persisted state and verifies it on load', async () => {
    const { api, repository } = await makeApi();
    await api.deposit({ accountId: A.checking, amount: dollars(100) }, 'dep');
    const restored = new SimulationApi({ repository, now });
    await restored.ready;
    expect(restored.getStatus()).toMatchObject({ kind: 'ready', restored: true, repaired: false });
    expect(balance(restored, A.checking).posted).toBe(balance(api, A.checking).posted);
  });

  it('repairs a corrupted balance projection but refuses tampered history', async () => {
    const { api } = await makeApi();
    const state = api.getState();
    const badProjection = { ...state, ledger: { ...state.ledger, projection: { postedNet: { ...state.ledger.projection.postedNet, [A.checking]: 1 } } } };
    const repaired = new SimulationApi({ repository: new InMemoryRepository(badProjection), now });
    await repaired.ready;
    expect(repaired.getStatus()).toMatchObject({ kind: 'ready', repaired: true });
    expect(reconcile(repaired.getState().ledger).ok).toBe(true);

    const t0 = state.ledger.transactions[0]!;
    const tampered = { ...state, ledger: { ...state.ledger, transactions: [{ ...t0, entries: [{ ...t0.entries[0]!, amount: 1 }, t0.entries[1]!] }, ...state.ledger.transactions.slice(1)] } };
    const refused = new SimulationApi({ repository: new InMemoryRepository(tampered), now });
    await refused.ready;
    expect(refused.getStatus().kind).toBe('error');
    const attempt = await refused.deposit({ accountId: A.checking, amount: 100 }, 'x');
    expect(attempt.ok).toBe(false);
  });

  it('advances the clock: settles scheduled bills, posts payroll and month-end interest', async () => {
    const { api } = await makeApi();
    const checkingBefore = balance(api, A.checking);
    const savingsBefore = balance(api, A.savings).posted;
    const result = await api.advanceClock('2026-12-31');
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.settled.map((t) => t.description)).toEqual(['Bill payment — Lumen Fiber Internet']);
    const payroll = result.value.posted.filter((t) => t.type === 'income');
    expect(payroll.map((t) => t.effectiveDate)).toEqual(['2026-12-12', '2026-12-26']);
    const interest = result.value.posted.find((t) => t.type === 'interest_earned')!;
    expect(interest.effectiveDate).toBe('2026-12-31');
    expect(balance(api, A.checking).posted).toBe(checkingBefore.posted - dollars(64.99) + dollars(2011.87) * 2);
    expect(balance(api, A.savings).posted).toBe(savingsBefore + interest.entries[0]!.amount);
    expect(api.reconcile().ok).toBe(true);
    expect((await api.advanceClock('2026-12-01')).ok).toBe(false);
  });

  describe('profile credit card statements', () => {
    it('derives the seed November statement from the ledger', async () => {
      const { api } = await makeApi();
      const card = selectCardSummary(api.getState(), A.card)!;
      // Opening $412.37 paid Nov 22 (grace kept); November charges $42.18 + $15.99 + $58.40 + $64.25.
      expect(card.latest).toMatchObject({ month: '2026-11', previousBalance: dollars(412.37), payments: dollars(412.37), purchases: dollars(180.82), interest: 0, closingBalance: dollars(180.82), minimumDue: dollars(35), due: '2026-12-25', status: 'open', utilizationBps: 603, graceApplied: true });
      expect(card.minimumRemaining).toBe(dollars(35));
      expect(card.statementRemaining).toBe(dollars(180.82));
    });

    it('charges a late fee after a missed due date and interest when the cycle closes', async () => {
      const { api } = await makeApi();
      const result = await api.advanceClock('2027-01-01');
      expect(result.ok).toBe(true);
      const fee = api.getState().ledger.transactions.find((t) => t.type === 'fee' && t.effectiveDate === '2026-12-26');
      expect(fee?.entries).toEqual(expect.arrayContaining([expect.objectContaining({ accountId: A.card, direction: 'credit', amount: dollars(30) })]));
      // December daily balances: $180.82 × 25 days + $210.82 × 6 days at 22.99% → $3.64.
      const card = selectCardSummary(api.getState(), A.card)!;
      expect(card.history[1]!.status).toBe('missed');
      expect(card.latest).toMatchObject({ month: '2026-12', fees: dollars(30), interest: 364, closingBalance: dollars(210.82) + 364, graceApplied: false });
      expect(api.reconcile().ok).toBe(true);
    });

    it('charges nothing when the statement is paid in full, and interest when only the minimum is paid', async () => {
      const full = (await makeApi()).api;
      expect((await full.payCreditCard({ fromAccountId: A.checking, cardAccountId: A.card, amount: dollars(180.82) }, 'pay-full')).ok).toBe(true);
      await full.advanceClock('2027-01-01');
      expect(full.getState().ledger.transactions.some((t) => t.type === 'interest_charged' || t.type === 'fee')).toBe(false);
      expect(selectCardSummary(full.getState(), A.card)!.history[1]!.status).toBe('paid_in_full');

      const minimum = (await makeApi()).api;
      await minimum.payCreditCard({ fromAccountId: A.checking, cardAccountId: A.card, amount: dollars(35) }, 'pay-min');
      await minimum.advanceClock('2027-01-01');
      // $145.82 × 31 days at 22.99% → $2.85; no late fee.
      expect(selectCardSummary(minimum.getState(), A.card)!.latest).toMatchObject({ interest: 285, fees: 0, closingBalance: dollars(145.82) + 285 });
      expect(selectCardSummary(minimum.getState(), A.card)!.history[1]!.status).toBe('minimum_met');
    });
  });

  it('runs a budgeting workflow with ledger-derived actuals', async () => {
    const { api } = await makeApi();
    await api.setPlannedIncome('2026-12', dollars(4023.74));
    await api.setBudgetLine('2026-12', 'groceries', dollars(400));
    await api.recordExpense({ fromAccountId: A.checking, amount: dollars(125.5), categoryAccountId: SPENDING_CATEGORIES.groceries, payee: 'Market' }, 'g1');
    const created = await api.createBudgetCategory({ name: 'Pet care', group: 'needs' });
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    await api.setBudgetLine('2026-12', created.value.id, dollars(60));
    await api.recordExpense({ fromAccountId: A.checking, amount: dollars(42), categoryAccountId: created.value.target.accountId, payee: 'Vet' }, 'g2');
    const view = selectBudgetView(api.getState(), '2026-12');
    const lines = view.groups.flatMap((g) => g.lines);
    expect(lines.find((l) => l.category.id === 'groceries')).toMatchObject({ planned: dollars(400), actual: dollars(125.5), remaining: dollars(274.5) });
    expect(lines.find((l) => l.category.id === created.value.id)).toMatchObject({ planned: dollars(60), actual: dollars(42) });
    expect(view.plannedIncome).toBe(dollars(4023.74));
    expect(api.getState().learning.milestones['budget-planned']).toBeDefined();
    expect((await api.createBudgetCategory({ name: 'pet care', group: 'wants' })).ok).toBe(false);
  });

  it('keeps challenge attempts isolated from the persistent profile', async () => {
    const { api } = await makeApi();
    const before = selectSnapshot(api.getState());
    const submission = { ...emptySubmission(), allocations: { ...emptySubmission().allocations, housing: dollars(1250), utilities: dollars(180), groceries: dollars(400), transportation: dollars(95), emergency: dollars(100), discretionary: dollars(600) } };
    const first = await api.submitFirstPaycheck(submission, now());
    const second = await api.submitFirstPaycheck({ ...submission, allocations: { ...submission.allocations, emergency: dollars(700) } }, now());
    expect(first.ok && second.ok).toBe(true);
    if (!first.ok || !second.ok) return;
    expect(first.value.challengeId).not.toBe(second.value.challengeId);
    const after = selectSnapshot(api.getState());
    expect(after.netWorth).toBe(before.netWorth);
    expect(after.accounts.length).toBe(before.accounts.length);
    expect(api.reconcile().ok).toBe(true);
    expect(selectSkills(api.getState()).find((s) => s.skill === 'saving')!.hasEvidence).toBe(true);
    expect(selectAchievements(api.getState()).find((a) => a.id === 'reflective')?.earnedAt).toBeDefined();
  });

  it('tracks lesson progress and drives recommendations', async () => {
    const { api } = await makeApi();
    expect(selectRecommendations(api.getState())[0]!.to).toBe('/learn/lesson/pf-gross-vs-net');
    await api.startLesson('pf-gross-vs-net');
    const answer = await api.answerLessonCheck('pf-gross-vs-net', 'b');
    expect(answer.ok && answer.value.correct).toBe(true);
    await api.completeLesson('pf-gross-vs-net');
    expect(api.getState().learning.lessons['pf-gross-vs-net']).toMatchObject({ status: 'completed', checkCorrect: true });
    expect(selectRecommendations(api.getState())[0]!.to).toBe('/learn/lesson/pf-monthly-budget');
  });

  it('reverses a transaction and resets the simulation', async () => {
    const { api } = await makeApi();
    const spent = await api.recordExpense({ fromAccountId: A.checking, amount: dollars(30), categoryAccountId: SPENDING_CATEGORIES.dining, payee: 'Cafe' }, 'r1');
    if (!spent.ok) throw new Error('expected ok');
    const before = balance(api, A.checking).posted;
    expect((await api.reverseTransaction({ transactionId: spent.value.transaction.id, reason: 'x' }, 'r2')).ok).toBe(false);
    const reversed = await api.reverseTransaction({ transactionId: spent.value.transaction.id, reason: 'Charged twice' }, 'r2');
    expect(reversed.ok).toBe(true);
    expect(balance(api, A.checking).posted).toBe(before + dollars(30));
    await api.updateSettings({ mode: 'independent' });
    await api.resetSimulation();
    expect(api.getState().ledger.transactions.some((t) => t.idempotencyKey === 'r1')).toBe(false);
    expect(api.getState().settings.mode).toBe('independent');
    await api.resetSimulation({ everything: true });
    expect(api.getState().settings.mode).toBe('guided');
  });

  it('starts un-onboarded, then applies all setup choices in one step', async () => {
    const { api, repository } = await makeApi();
    expect(api.getState().profile.onboarding).toBeUndefined();
    const saves = repository.saves;
    const result = await api.completeOnboarding({ displayName: '  Sam  ', experienceLevel: 'intermediate', focus: 'emergency-fund', mode: 'independent', emergencyFundTarget: dollars(12_500) });
    expect(result.ok).toBe(true);
    const state = api.getState();
    expect(state.profile).toMatchObject({ displayName: 'Sam', experienceLevel: 'intermediate', focus: 'emergency-fund', onboarding: { status: 'completed' } });
    expect(state.settings.mode).toBe('independent');
    expect(state.goals.find((g) => g.id === 'goal-emergency')?.target).toBe(dollars(12_500));
    expect(selectGoals(state)[0]!.remaining).toBe(dollars(12_500) - balance(api, A.savings).posted);
    expect(state.audit.at(-1)?.type).toBe('onboarding.completed');
    expect(repository.saves).toBe(saves + 1);
    // The focus leads the recommendations.
    expect(selectRecommendations(state)[0]).toMatchObject({ to: '/learn/lesson/pf-emergency-fund' });
  });

  it('rejects invalid setup input without changing anything', async () => {
    const { api } = await makeApi();
    const before = api.getState();
    const low = await api.completeOnboarding({ displayName: 'Sam', experienceLevel: 'beginner', focus: 'budget', mode: 'guided', emergencyFundTarget: dollars(100) });
    expect(low).toMatchObject({ ok: false, error: { code: 'INVALID_AMOUNT', field: 'emergencyFundTarget' } });
    const long = await api.completeOnboarding({ displayName: 'x'.repeat(41), experienceLevel: 'beginner', focus: 'budget', mode: 'guided', emergencyFundTarget: dollars(5000) });
    expect(long).toMatchObject({ ok: false, error: { field: 'displayName' } });
    const badFocus = await api.completeOnboarding({ displayName: 'Sam', experienceLevel: 'beginner', focus: 'crypto' as never, mode: 'guided', emergencyFundTarget: dollars(5000) });
    expect(badFocus).toMatchObject({ ok: false, error: { field: 'focus' } });
    expect(api.getState()).toBe(before);
  });

  it('keeps the default name when none is given, and records a skip once', async () => {
    const { api } = await makeApi();
    await api.completeOnboarding({ displayName: '   ', experienceLevel: 'beginner', focus: 'paycheck', mode: 'guided', emergencyFundTarget: dollars(10_000) });
    expect(api.getState().profile.displayName).toBe('Learner');
    const { api: other } = await makeApi();
    await other.skipOnboarding();
    const first = other.getState().profile.onboarding;
    expect(first?.status).toBe('skipped');
    await other.skipOnboarding();
    expect(other.getState().profile.onboarding).toBe(first);
  });

  it('keeps setup choices across a simulation reset but not across delete-everything', async () => {
    const { api } = await makeApi();
    await api.completeOnboarding({ displayName: 'Sam', experienceLevel: 'advanced', focus: 'debt', mode: 'independent', emergencyFundTarget: dollars(8_000) });
    await api.resetSimulation();
    expect(api.getState().profile).toMatchObject({ displayName: 'Sam', focus: 'debt', onboarding: { status: 'completed' } });
    expect(api.getState().goals[0]!.target).toBe(dollars(8_000));
    await api.resetSimulation({ everything: true });
    expect(api.getState().profile.onboarding).toBeUndefined();
    expect(api.getState().goals[0]!.target).toBe(dollars(10_000));
  });

  it('exports data with a simulation notice and reconciliation report', async () => {
    const { api } = await makeApi();
    const exported = JSON.parse(api.exportData()) as { notice: string; reconciliation: { ok: boolean } };
    expect(exported.notice).toMatch(/simulated/);
    expect(exported.reconciliation.ok).toBe(true);
  });

  describe('exercise drafts', () => {
    const EX = FIRST_PAYCHECK.id;
    const draftPlan = () => ({ ...emptySubmission(), allocations: { ...emptySubmission().allocations, housing: dollars(1250), groceries: dollars(400) }, rationale: 'Half written' });
    const draftInput = (overrides = {}) => ({ submission: draftPlan(), step: 2, maxStep: 2, startedAt: '2026-12-14T11:50:00.000Z', ...overrides });

    it('saves a draft, restores it after a reload and skips writes when nothing changed', async () => {
      const { api, repository } = await makeApi();
      const ledgerBefore = api.getState().ledger;
      const auditBefore = api.getState().audit.length;
      const saved = await api.saveExerciseDraft(EX, draftInput());
      expect(saved.ok).toBe(true);
      expect(repository.saves).toBe(2);
      expect(api.getState().ledger).toBe(ledgerBefore);
      expect(api.getState().audit.length).toBe(auditBefore);
      // Same content again (autosave firing with no edits): no state change, no storage write.
      const stateBefore = api.getState();
      expect((await api.saveExerciseDraft(EX, draftInput())).ok).toBe(true);
      expect(api.getState()).toBe(stateBefore);
      expect(repository.saves).toBe(2);

      const { api: reloaded } = await makeApi(repository);
      const draft = reloaded.getState().learning.drafts[EX];
      expect(draft).toMatchObject({ step: 2, maxStep: 2, startedAt: '2026-12-14T11:50:00.000Z', exerciseVersion: 1 });
      expect((draft?.submission as FirstPaycheckSubmission | undefined)?.allocations.housing).toBe(dollars(1250));
      expect(selectRecommendations(reloaded.getState())[0]).toMatchObject({ id: 'draft-first-paycheck', to: '/challenges/first-paycheck' });
    });

    it('rejects an invalid draft or plan without changing state', async () => {
      const { api } = await makeApi();
      const state = api.getState();
      const bad = await api.saveExerciseDraft(EX, draftInput({ submission: { ...draftPlan(), hintsUsed: 99 } }));
      expect(bad.ok).toBe(false);
      expect((await api.saveExerciseDraft('unknown', draftInput())).ok).toBe(false);
      const badSubmit = await api.submitFirstPaycheck({ ...draftPlan(), emergencyTargetMonths: 12 }, now());
      expect(badSubmit.ok).toBe(false);
      if (!badSubmit.ok) expect(badSubmit.error.field).toBe('emergencyTargetMonths');
      expect(api.getState()).toBe(state);
    });

    it('clears the draft in the same change that records the submitted attempt', async () => {
      const { api, repository } = await makeApi();
      await api.saveExerciseDraft(EX, draftInput({ basedOnAttempt: undefined }));
      const result = await api.submitFirstPaycheck(draftPlan(), '2026-12-14T11:50:00.000Z');
      expect(result.ok).toBe(true);
      expect(api.getState().learning.drafts[EX]).toBeUndefined();
      expect(api.getState().learning.attempts).toHaveLength(1);
      expect(selectRecommendations(api.getState()).some((r) => r.id === 'draft-first-paycheck')).toBe(false);
      const { api: reloaded } = await makeApi(repository);
      expect(reloaded.getState().learning.drafts[EX]).toBeUndefined();
    });

    it('discards a draft on request and treats a second discard as a no-op', async () => {
      const { api } = await makeApi();
      await api.saveExerciseDraft(EX, draftInput());
      expect((await api.discardExerciseDraft(EX)).ok).toBe(true);
      expect(api.getState().learning.drafts[EX]).toBeUndefined();
      expect(api.getState().audit.at(-1)?.type).toBe('exercise.draft-discarded');
      const state = api.getState();
      expect((await api.discardExerciseDraft(EX)).ok).toBe(true);
      expect(api.getState()).toBe(state);
    });

    it('drops a stored draft written for another exercise version when data loads', async () => {
      const { api } = await makeApi();
      await api.saveExerciseDraft(EX, draftInput());
      const stored = api.getState();
      const outdated = { ...stored, learning: { ...stored.learning, drafts: { [EX]: { ...stored.learning.drafts[EX]!, exerciseVersion: 0 } } } };
      const { api: reloaded, repository } = await makeApi(new InMemoryRepository(outdated));
      expect(reloaded.getStatus()).toMatchObject({ kind: 'ready', restored: true });
      expect(reloaded.getState().learning.drafts).toEqual({});
      expect(reloaded.getState().audit.at(-1)?.type).toBe('exercise.draft-dropped');
      expect(repository.saves).toBe(1);
    });

    it('loads version 1 data saved before drafts existed', async () => {
      const { api } = await makeApi();
      const { drafts: _drafts, ...learning } = api.getState().learning;
      const { api: reloaded } = await makeApi(new InMemoryRepository({ ...api.getState(), schemaVersion: 1, learning }));
      expect(reloaded.getStatus()).toMatchObject({ kind: 'ready', restored: true, upgraded: { from: 1, to: SCHEMA_VERSION } });
      expect(reloaded.getState().learning.drafts).toEqual({});
      expect((await reloaded.saveExerciseDraft(EX, draftInput())).ok).toBe(true);
    });

    it('a reset removes drafts along with attempts', async () => {
      const { api } = await makeApi();
      await api.saveExerciseDraft(EX, draftInput());
      await api.resetSimulation();
      expect(api.getState().learning.drafts[EX]).toBeUndefined();
    });
  });

  describe('card paydown challenge', () => {
    const plan = { ...emptyCardPaydownSubmission(), plan: 'statement' as const, timing: 'due_date' as const, everyday: 'card' as const, buffer: 0, answers: { grace: 'b', timing: 'a', utilization: 'b' }, rationale: 'Paying the statement in full by the due date keeps the grace period.' };

    it('records an evaluated attempt in challenge accounts, replaces the draft and leaves the profile alone', async () => {
      const { api } = await makeApi();
      const before = selectSnapshot(api.getState());
      const saved = await api.saveExerciseDraft(CARD_PAYDOWN.id, { submission: plan, step: 5, maxStep: 5, startedAt: '2026-12-14T11:50:00.000Z' });
      expect(saved.ok).toBe(true);
      expect(selectRecommendations(api.getState())[0]).toMatchObject({ id: 'draft-card-paydown', to: '/challenges/card-paydown' });

      const result = await api.submitCardPaydown(plan, '2026-12-14T11:50:00.000Z');
      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value).toMatchObject({ exerciseId: CARD_PAYDOWN.id, number: 1, challengeId: 'ch-1-pf-card-paydown-exercise', evaluation: { score: 98, level: 'mastered' } });
      const state = api.getState();
      expect(state.learning.drafts[CARD_PAYDOWN.id]).toBeUndefined();
      expect(state.ledger.accounts['ch-1-pf-card-paydown-exercise:card']?.scope).toBe('challenge');
      expect(reconcile(state.ledger).ok).toBe(true);
      expect(selectSnapshot(state)).toEqual(before);
      expect(state.audit.at(-1)?.summary).toContain('Pay Down a Credit Card attempt 1: 98/100');
      expect(selectAchievements(state).find((a) => a.id === 'grace-keeper')?.earnedAt).toBe(result.value.submittedAt);
      expect(selectSkills(state).find((s) => s.skill === 'credit-management')?.percent).toBe(97);

      // Attempts are numbered per exercise and never collide with first-paycheck attempts.
      const first = await api.submitFirstPaycheck(emptySubmission(), '2026-12-14T11:55:00.000Z');
      expect(first.ok && first.value.number).toBe(1);
      const second = await api.submitCardPaydown({ ...plan, plan: 'minimum' }, '2026-12-14T12:00:00.000Z');
      expect(second.ok && second.value).toMatchObject({ number: 2, evaluation: { level: 'developing' } });
    });

    it('rejects an invalid plan without touching the ledger', async () => {
      const { api } = await makeApi();
      const before = api.getState().ledger;
      const result = await api.submitCardPaydown({ ...plan, buffer: -5 }, '2026-12-14T11:50:00.000Z');
      expect(!result.ok && result.error.field).toBe('buffer');
      expect(api.getState().ledger).toBe(before);
    });
  });

  describe('portfolio challenge', () => {
    const plan = {
      ...emptyPortfolioSubmission(),
      allocations: { SBXT: 10_000_00, SBXI: 5_000_00, SBXB: 9_000_00, SBXM: 1_000_00 },
      dropResponse: 'rebalance' as const,
      answers: { diversify: 'b', panic: 'a', rebalance: 'b' },
      rationale: 'A 60/40 mix of index funds fits a moderate profile, and rebalancing in the drop keeps the risk level Jordan chose.',
    };

    it('records an evaluated attempt in challenge accounts, replaces the draft and leaves the profile alone', async () => {
      const { api } = await makeApi();
      const before = selectSnapshot(api.getState());
      expect((await api.saveExerciseDraft(PORTFOLIO_CHALLENGE.id, { submission: plan, step: 4, maxStep: 4, startedAt: '2026-12-14T11:50:00.000Z' })).ok).toBe(true);
      expect(selectRecommendations(api.getState())[0]).toMatchObject({ id: 'draft-portfolio', to: '/challenges/portfolio' });

      const result = await api.submitPortfolio(plan, '2026-12-14T11:50:00.000Z');
      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value).toMatchObject({ exerciseId: PORTFOLIO_CHALLENGE.id, number: 1, challengeId: 'ch-1-inv-portfolio-exercise', evaluation: { score: 100, level: 'mastered' } });
      const state = api.getState();
      expect(state.learning.drafts[PORTFOLIO_CHALLENGE.id]).toBeUndefined();
      expect(state.ledger.accounts['ch-1-inv-portfolio-exercise:brokerage']?.scope).toBe('challenge');
      expect(reconcile(state.ledger).ok).toBe(true);
      expect(selectSnapshot(state)).toEqual(before);
      expect(state.audit.at(-1)?.summary).toContain('Build a Diversified Portfolio attempt 1: 100/100');
      expect(selectAchievements(state).find((a) => a.id === 'steady-hand')?.earnedAt).toBe(result.value.submittedAt);
      expect(selectSkills(state).find((s) => s.skill === 'portfolio-construction')?.percent).toBe(100);

      const second = await api.submitPortfolio({ ...plan, dropResponse: 'sell_to_cash' }, '2026-12-14T12:00:00.000Z');
      expect(second.ok && second.value).toMatchObject({ number: 2, evaluation: { level: 'developing' } });
    });

    it('rejects a plan that spends more than the money available without touching the ledger', async () => {
      const { api } = await makeApi();
      const before = api.getState().ledger;
      const result = await api.submitPortfolio({ ...plan, allocations: { SBXT: 26_000_00 } }, '2026-12-14T11:50:00.000Z');
      expect(result.ok).toBe(false);
      expect(api.getState().ledger).toBe(before);
    });
  });

  describe('saved data from other versions', () => {
    const fixtureText = JSON.stringify(v1Fixture);

    it('upgrades version 1 data, keeps the original as a backup and saves the result', async () => {
      const repository = new InMemoryRepository(fixtureText);
      const { api } = await makeApi(repository);
      const status = api.getStatus();
      expect(status).toMatchObject({ kind: 'ready', restored: true, repaired: false, upgraded: { from: 1, to: SCHEMA_VERSION } });
      expect(status.kind === 'ready' && status.upgraded?.notes).toContain('Late fee of $30.00 posted to Sandbox Rewards Card, dated Dec 26, 2026');
      expect(api.getState().profile.displayName).toBe('Sam');
      expect(api.reconcile().ok).toBe(true);
      expect(api.getState().audit.at(-1)).toMatchObject({ type: 'storage.upgraded' });
      expect(repository.saves).toBe(1);
      expect(repository.peek()).toMatchObject({ schemaVersion: SCHEMA_VERSION });
      expect(api.getBackupInfo()).toMatchObject({ reason: 'upgraded', fromVersion: 1, size: fixtureText.length });
      expect((await api.exportBackup())?.content).toBe(fixtureText);

      // The next load reads the upgraded data as current: no second upgrade, no extra save.
      const { api: again } = await makeApi(repository);
      expect(again.getStatus()).toEqual({ kind: 'ready', restored: true, repaired: false });
      expect(again.getState().ledger.transactions).toHaveLength(api.getState().ledger.transactions.length);
      expect(repository.saves).toBe(1);
    });

    it('does not touch data saved by a newer version and blocks changes until the learner chooses', async () => {
      const newer = JSON.stringify({ schemaVersion: SCHEMA_VERSION + 1, ledger: {}, future: true });
      const repository = new InMemoryRepository(newer);
      const { api } = await makeApi(repository);
      expect(api.getStatus()).toMatchObject({ kind: 'error', reason: 'newer-version', blocking: true });
      expect(repository.saves).toBe(0);
      expect(await repository.load()).toBe(newer);
      expect(api.getBackupInfo()).toMatchObject({ reason: 'newer-version', fromVersion: SCHEMA_VERSION + 1 });
      expect((await api.deposit({ accountId: A.checking, amount: 100 }, 'blocked')).ok).toBe(false);

      // Starting over replaces the saved data but keeps the backup to download.
      await api.resetSimulation();
      expect(api.getStatus()).toMatchObject({ kind: 'ready' });
      expect(repository.peek()).toMatchObject({ schemaVersion: SCHEMA_VERSION });
      expect((await api.exportBackup())?.content).toBe(newer);
    });

    it('does not touch data whose upgrade fails', async () => {
      const repository = new InMemoryRepository(fixtureText);
      const api = new SimulationApi({ repository, now, migrations: [{ from: 1, to: 2, description: 'broken', migrate: () => { throw new Error('step exploded'); } }] });
      await api.ready;
      expect(api.getStatus()).toMatchObject({ kind: 'error', reason: 'upgrade-failed', blocking: true });
      expect(api.getStatus().kind === 'error' && (api.getStatus() as { message: string }).message).toContain('step exploded');
      expect(repository.saves).toBe(0);
      expect(await repository.load()).toBe(fixtureText);
      expect(api.getBackupInfo()).toMatchObject({ reason: 'upgrade-failed', fromVersion: 1 });
    });

    it('keeps unreadable data as a backup and starts fresh', async () => {
      const repository = new InMemoryRepository('{"schemaVersion": 2, "ledger": ');
      const { api } = await makeApi(repository);
      expect(api.getStatus()).toMatchObject({ kind: 'ready', restored: false, discardedUnreadable: true });
      expect(api.reconcile().ok).toBe(true);
      expect(api.getState().audit.at(-1)?.type).toBe('storage.unreadable');
      expect(api.getBackupInfo()).toMatchObject({ reason: 'unreadable', fromVersion: null });
      expect((await api.exportBackup())?.content).toBe('{"schemaVersion": 2, "ledger": ');

      expect((await api.deleteBackup()).ok).toBe(true);
      expect(api.getBackupInfo()).toBeNull();
      expect(await repository.loadBackup()).toBeNull();
    });

    it('treats current-version data with a missing part as unreadable', async () => {
      const { api: first } = await makeApi();
      const { drafts: _drafts, ...learning } = first.getState().learning;
      const { api } = await makeApi(new InMemoryRepository({ ...first.getState(), learning }));
      expect(api.getStatus()).toMatchObject({ kind: 'ready', discardedUnreadable: true });
      expect(api.getBackupInfo()).toMatchObject({ reason: 'unreadable', fromVersion: SCHEMA_VERSION });
    });

    it('does not save upgraded data that fails its integrity checks', async () => {
      const tampered = structuredClone(v1Fixture) as unknown as AppState;
      tampered.ledger.transactions[0]!.entries[0]!.amount += 1;
      const text = JSON.stringify(tampered);
      const repository = new InMemoryRepository(text);
      const { api } = await makeApi(repository);
      expect(api.getStatus()).toMatchObject({ kind: 'error', reason: 'integrity', blocking: false });
      expect(repository.saves).toBe(0);
      expect(await repository.load()).toBe(text);
    });

    it('deleting everything also deletes the backup', async () => {
      const repository = new InMemoryRepository(fixtureText);
      const { api } = await makeApi(repository);
      expect(api.getBackupInfo()).not.toBeNull();
      await api.resetSimulation({ everything: true });
      expect(api.getBackupInfo()).toBeNull();
      expect(await repository.loadBackup()).toBeNull();
    });

    it('a plain reset keeps the backup', async () => {
      const { api } = await makeApi(new InMemoryRepository(fixtureText));
      await api.resetSimulation();
      expect(api.getBackupInfo()).toMatchObject({ reason: 'upgraded' });
    });
  });
});
