import { describe, expect, it } from 'vitest';
import { ok, fail } from '@/domain/core/result';
import { reconcile } from '@/domain/ledger/ledger';
import type { LedgerTransaction } from '@/domain/ledger/types';
import { emptySubmission } from '@/domain/learning/exercises/firstPaycheck';
import { PROFILE_ACCOUNTS as A } from '@/domain/scenarios/profileSeed';
import { InMemoryRepository } from '@/data/repository';
import { SCHEMA_VERSION, type AppState } from '../appState';
import { SimulationApi } from '../simulationApi';
import { checkMigrationChain, migrate, MIGRATIONS, type MigrationStep, type PersistedDocument } from './index';
import fixture from './fixtures/v1-before-card-statements.json';

/**
 * The fixture is real data saved by the release before the credit module
 * (commit f50af3b): onboarding as "Sam", a $100 transfer to savings, one
 * first-paycheck attempt, a saved draft, then the clock moved to Jan 10, 2027.
 * The November card statement went unpaid, but that release posted no card
 * interest or late fees.
 */
const v1Fixture = fixture as unknown as PersistedDocument;
const context = { now: '2026-12-15T09:00:00.000Z' };
const issuerCharges = (state: AppState) =>
  state.ledger.transactions
    .filter((t) => t.type === 'interest_charged' || t.type === 'fee')
    .map((t) => ({ type: t.type, date: t.effectiveDate, key: t.idempotencyKey, amount: t.entries[0]!.amount }));

/** The same learner actions as the fixture, run through the current code. */
async function sameActionsToday(): Promise<AppState> {
  const api = new SimulationApi({ repository: new InMemoryRepository(), now: () => '2026-12-14T10:00:00.000Z' });
  await api.ready;
  await api.completeOnboarding({ displayName: 'Sam', experienceLevel: 'beginner', focus: 'debt', emergencyFundTarget: 6_000_00, mode: 'guided' });
  await api.transfer({ fromAccountId: A.checking, toAccountId: A.savings, amount: 100_00 }, 'fixture-transfer');
  await api.submitFirstPaycheck(emptySubmission(), '2026-12-14T10:00:00.000Z');
  await api.advanceClock('2027-01-10');
  return api.getState();
}

const step = (from: number, migrateDoc: MigrationStep['migrate']): MigrationStep => ({ from, to: from + 1, description: `step ${from}`, migrate: migrateDoc });
const bump: MigrationStep['migrate'] = (doc) => ok({ doc: { ...doc, schemaVersion: doc.schemaVersion + 1, [`v${doc.schemaVersion + 1}`]: true }, notes: [`to ${doc.schemaVersion + 1}`] });

describe('migration runner', () => {
  it('has exactly one step for every version from 1 to the current one', () => {
    expect(checkMigrationChain()).toEqual({ ok: true, value: true });
    expect(MIGRATIONS.at(-1)?.to).toBe(SCHEMA_VERSION);
    expect(checkMigrationChain([step(1, bump), step(3, bump)], 4).ok).toBe(false);
    expect(checkMigrationChain([step(1, bump), step(1, bump)], 2).ok).toBe(false);
  });

  it('recognises only objects with a whole, positive schema version', () => {
    for (const raw of [null, undefined, 'text', 42, [], {}, { corrupt: true }, { schemaVersion: '1' }, { schemaVersion: 0 }, { schemaVersion: 1.5 }]) {
      expect(migrate(raw, context)).toEqual({ kind: 'unrecognized' });
    }
  });

  it('leaves current data alone and refuses data from a newer version', () => {
    const current = { schemaVersion: SCHEMA_VERSION, anything: 1 };
    expect(migrate(current, context)).toEqual({ kind: 'current', doc: current });
    expect(migrate({ schemaVersion: SCHEMA_VERSION + 1 }, context)).toEqual({ kind: 'newer', version: SCHEMA_VERSION + 1 });
  });

  it('applies steps in order and reports each one', () => {
    const result = migrate({ schemaVersion: 1 }, context, [step(3, bump), step(1, bump), step(2, bump)], 4);
    expect(result).toEqual({
      kind: 'migrated', from: 1, doc: { schemaVersion: 4, v2: true, v3: true, v4: true },
      steps: [
        { from: 1, to: 2, description: 'step 1', notes: ['to 2'] },
        { from: 2, to: 3, description: 'step 2', notes: ['to 3'] },
        { from: 3, to: 4, description: 'step 3', notes: ['to 4'] },
      ],
    });
  });

  it('reports a failure instead of guessing', () => {
    expect(migrate({ schemaVersion: 1 }, context, [step(1, bump)], 3)).toMatchObject({ kind: 'failed', from: 1, at: 2 });
    expect(migrate({ schemaVersion: 1 }, context, [step(1, () => { throw new Error('boom'); })], 2)).toEqual({ kind: 'failed', from: 1, at: 1, message: 'boom' });
    expect(migrate({ schemaVersion: 1 }, context, [step(1, () => fail('INVALID_STATE', 'nope'))], 2)).toEqual({ kind: 'failed', from: 1, at: 1, message: 'nope' });
    expect(migrate({ schemaVersion: 1 }, context, [step(1, (doc) => ok({ doc, notes: [] }))], 2)).toMatchObject({ kind: 'failed', at: 1 });
    expect(migrate({ schemaVersion: 1 }, context, [step(1, () => fail('UNREADABLE', 'not ours'))], 2)).toEqual({ kind: 'unrecognized' });
  });

  it('does not modify the document it was given', () => {
    const raw = structuredClone(v1Fixture);
    migrate(raw, context);
    expect(raw).toEqual(v1Fixture);
  });
});

describe('version 1 → 2', () => {
  it('upgrades the saved release-f50af3b fixture into data that reconciles', () => {
    const result = migrate(structuredClone(v1Fixture), context);
    if (result.kind !== 'migrated') throw new Error(`expected migrated, got ${result.kind}`);
    const state = result.doc as unknown as AppState;
    expect(result.from).toBe(1);
    expect(result.steps[0]!.to).toBe(2);
    expect(state.schemaVersion).toBe(SCHEMA_VERSION);
    expect(reconcile(state.ledger)).toMatchObject({ ok: true });
    // Learner data comes through untouched.
    const before = v1Fixture as unknown as AppState;
    expect(state.profile).toEqual(before.profile);
    expect(state.learning).toEqual(before.learning);
    expect(state.budget).toEqual(before.budget);
    expect(state.clock).toEqual(before.clock);
    // Every earlier transaction is kept exactly; new ones are only appended.
    expect(state.ledger.transactions.slice(0, before.ledger.transactions.length)).toEqual(before.ledger.transactions);
  });

  it('posts the same card charges the current clock posts for the same actions', async () => {
    const result = migrate(structuredClone(v1Fixture), context);
    if (result.kind !== 'migrated') throw new Error('expected migrated');
    const migrated = issuerCharges(result.doc as unknown as AppState);
    expect(migrated).toEqual(issuerCharges(await sameActionsToday()));
    expect(migrated).toEqual([
      { type: 'fee', date: '2026-12-26', key: 'card-late-fee:pf:card:2026-11', amount: 30_00 },
      { type: 'interest_charged', date: '2026-12-31', key: 'card-interest:pf:card:2026-12', amount: 3_64 },
    ]);
    expect(result.steps[0]!.notes).toEqual([
      'Late fee of $30.00 posted to Sandbox Rewards Card, dated Dec 26, 2026',
      'Interest of $3.64 posted to Sandbox Rewards Card, dated Dec 31, 2026',
    ]);
    const posted = (result.doc as unknown as AppState).ledger.transactions.filter((t: LedgerTransaction) => t.recordedAt === context.now);
    expect(posted.map((t) => t.source.context)).toEqual(['system', 'system']);
  });

  it('adds nothing to version 1 data that already has its card charges', async () => {
    const today = await sameActionsToday();
    const result = migrate({ ...structuredClone(today), schemaVersion: 1 }, context);
    if (result.kind !== 'migrated') throw new Error('expected migrated');
    expect((result.doc as unknown as AppState).ledger).toEqual(today.ledger);
    expect(result.steps[0]!.notes).toEqual([]);
  });

  it('adds an empty draft list when there is none', () => {
    const { drafts: _drafts, ...learning } = (v1Fixture as unknown as AppState).learning;
    const result = migrate({ ...structuredClone(v1Fixture), learning }, context);
    if (result.kind !== 'migrated') throw new Error('expected migrated');
    expect((result.doc as unknown as AppState).learning.drafts).toEqual({});
    expect(result.steps[0]!.notes[0]).toBe('Added an empty list of saved exercise drafts');
  });

  it('skips the backfill when the ledger fails its integrity checks', () => {
    const doc = structuredClone(v1Fixture) as unknown as AppState;
    const first = doc.ledger.transactions[0]!;
    first.entries[0]!.amount += 1;
    const result = migrate(doc, context);
    if (result.kind !== 'migrated') throw new Error('expected migrated');
    expect((result.doc as unknown as AppState).ledger.transactions).toHaveLength(doc.ledger.transactions.length);
    expect(result.steps[0]!.notes).toEqual(['Card charges were not checked because the saved ledger failed its integrity checks']);
  });

  it('treats a version 1 document without a ledger as unreadable', () => {
    expect(migrate({ schemaVersion: 1, ledger: null, clock: { today: '2026-12-01' } }, context)).toEqual({ kind: 'unrecognized' });
  });
});

describe('version 2 → 3', () => {
  it('adds an empty order list and the default watchlist, and changes nothing else', async () => {
    const api = new SimulationApi({ repository: new InMemoryRepository(), now: () => '2026-12-14T10:00:00.000Z' });
    await api.ready;
    const { investing: _investing, ...rest } = structuredClone(api.getState());
    const v2 = { ...rest, schemaVersion: 2 } as unknown as PersistedDocument;
    const result = migrate(v2, context);
    if (result.kind !== 'migrated') throw new Error(`expected migrated, got ${result.kind}`);
    const state = result.doc as unknown as AppState;
    expect(result.steps.map((s) => [s.from, s.to])).toEqual([[2, 3]]);
    expect(state.investing).toEqual({ orders: [], watchlist: ['SBXT', 'SBXB'] });
    expect(state.ledger).toEqual(api.getState().ledger);
    expect(result.steps[0]!.notes).toEqual(['Added the investing simulator (no orders yet)']);
  });

  it('refuses a document that is not a version 2 save', () => {
    expect(migrate({ schemaVersion: 2, hello: 'world' }, context)).toEqual({ kind: 'unrecognized' });
  });

  it('loads version 2 data through the app and keeps a backup of it', async () => {
    const seed = new SimulationApi({ repository: new InMemoryRepository(), now: () => '2026-12-14T10:00:00.000Z' });
    await seed.ready;
    await seed.transfer({ fromAccountId: A.checking, toAccountId: A.savings, amount: 50_00 }, 'v2-transfer');
    const { investing: _investing, ...rest } = structuredClone(seed.getState());
    const repository = new InMemoryRepository();
    await repository.save({ ...rest, schemaVersion: 2 } as unknown as AppState);
    const api = new SimulationApi({ repository, now: () => '2026-12-15T10:00:00.000Z' });
    await api.ready;
    expect(api.getStatus()).toMatchObject({ kind: 'ready', restored: true, upgraded: { from: 2, to: SCHEMA_VERSION } });
    expect(api.getState().investing.orders).toEqual([]);
    expect(api.getBackupInfo()).toMatchObject({ reason: 'upgraded', fromVersion: 2 });
  });
});
