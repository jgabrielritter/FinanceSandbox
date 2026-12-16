// @vitest-environment node
/**
 * The service layer and domain must run unchanged on a server, where the
 * backend will execute every financial command (docs/technical/BACKEND-DECISION.md).
 * This runs a representative session with no browser globals at all.
 */
import { InMemoryRepository } from '@/data/repository';
import { emptyCardPaydownSubmission } from '@/domain/learning/exercises/cardPaydown';
import { emptySubmission } from '@/domain/learning/exercises/firstPaycheck';
import { PROFILE_ACCOUNTS as A } from '@/domain/scenarios/profileSeed';
import { SimulationApi } from './simulationApi';

describe('service layer outside the browser', () => {
  it('has no browser globals to lean on', () => {
    expect(typeof globalThis.window).toBe('undefined');
    expect(typeof globalThis.document).toBe('undefined');
    expect(typeof globalThis.localStorage).toBe('undefined');
  });

  it('runs commands, retries, the clock, exercises, lessons and export', async () => {
    const repository = new InMemoryRepository();
    const api = new SimulationApi({ repository, now: () => '2026-12-15T12:00:00.000Z' });
    await api.ready;

    const transfer = await api.transfer({ fromAccountId: A.checking, toAccountId: A.savings, amount: 100_00 }, 'server-1');
    const retry = await api.transfer({ fromAccountId: A.checking, toAccountId: A.savings, amount: 100_00 }, 'server-1');
    expect(transfer.ok && retry.ok && retry.value.duplicate).toBe(true);

    expect((await api.advanceClock('2027-01-31')).ok).toBe(true);
    expect((await api.submitFirstPaycheck(emptySubmission(), '2026-12-15T11:00:00.000Z')).ok).toBe(true);
    expect((await api.submitCardPaydown(emptyCardPaydownSubmission(), '2026-12-15T11:00:00.000Z')).ok).toBe(true);
    expect((await api.answerLessonCheck('pf-gross-vs-net', 'b')).ok).toBe(true);

    expect(api.reconcile().ok).toBe(true);
    // What the server would store is plain JSON and loads back to the same state.
    const reloaded = new SimulationApi({ repository, now: () => '2026-12-15T12:05:00.000Z' });
    await reloaded.ready;
    expect(reloaded.getStatus()).toMatchObject({ kind: 'ready', restored: true, repaired: false });
    expect(reloaded.getState().ledger).toEqual(api.getState().ledger);
    expect(JSON.parse(api.exportData())).toHaveProperty('state');
  });
});
