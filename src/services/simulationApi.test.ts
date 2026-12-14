import { describe, expect, it } from 'vitest';
import { dollars } from '@/domain/core/money';
import { computeBalances, reconcile } from '@/domain/ledger/ledger';
import { PROFILE_ACCOUNTS as A } from '@/domain/scenarios/profileSeed';
import { SPENDING_CATEGORIES } from '@/domain/ledger/systemAccounts';
import { emptySubmission } from '@/domain/learning/exercises/firstPaycheck';
import { InMemoryRepository } from '@/data/repository';
import { SimulationApi } from './simulationApi';
import { selectBudgetView, selectGoals, selectSnapshot, selectSkills, selectAchievements, selectRecommendations } from './selectors';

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

  it('starts fresh and says so when stored data is from an unsupported version', async () => {
    const { api } = await makeApi(new InMemoryRepository({ schemaVersion: 999, ledger: {} }));
    expect(api.getStatus()).toMatchObject({ kind: 'ready', restored: false, discardedUnreadable: true });
    expect(api.reconcile().ok).toBe(true);
    expect(api.getState().audit.at(-1)?.type).toBe('storage.unreadable');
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
});
