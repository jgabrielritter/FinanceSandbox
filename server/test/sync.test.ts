import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { emptySubmission } from '@/domain/learning/exercises/firstPaycheck';
import { PROFILE_ACCOUNTS as A } from '@/domain/scenarios/profileSeed';
import type { AppState } from '@/services/appState';
import { reconcile } from '@/domain/ledger/ledger';
import { call, command, signIn, startServer, syncAs, type TestServer } from './harness';

function balance(state: AppState, accountId: string): number {
  return state.ledger.projection.postedNet[accountId] ?? 0;
}

describe('command sync', () => {
  let t: TestServer;
  beforeAll(async () => { t = await startServer(); });
  afterAll(async () => { await t.close(); });

  async function stored(userId: string) {
    const [row] = await t.sql<{ kind: string; version: number; state: AppState }[]>`
      select jsonb_typeof(state) as kind, version, state from learner_documents where user_id = ${userId}`;
    return row!;
  }

  it('records when the device made each command', async () => {
    const { token, userId } = await signIn(t, 'recorded@example.com');
    await syncAs(t, token, [{ ...command('skipOnboarding'), clientRecordedAt: '2026-12-14T22:15:00.000Z' }]);
    const [row] = await t.sql<{ client_recorded_at: Date; ok: boolean }[]>`select client_recorded_at, ok from commands where user_id = ${userId}`;
    expect(row).toEqual({ client_recorded_at: new Date('2026-12-14T22:15:00.000Z'), ok: true });
  });

  it('applies a transfer, bumps the version, returns and stores the new document', async () => {
    const { token, userId } = await signIn(t, 'transfer@example.com');
    const before = (await call(t, 'GET', '/v1/learner', { token })).body.state as AppState;
    const cmd = command('transfer', { fromAccountId: A.checking, toAccountId: A.savings, amount: 25_00 });
    const reply = await syncAs(t, token, [cmd], 1);

    expect(reply.status).toBe(200);
    expect(reply.body.results).toEqual([expect.objectContaining({ id: cmd.id, ok: true, replayed: false, version: 2 })]);
    expect(reply.body.results[0].value.transaction).toMatchObject({ type: 'transfer', status: 'posted', idempotencyKey: cmd.id });
    expect(reply.body.version).toBe(2);
    const state = reply.body.state as AppState;
    expect(balance(state, A.savings) - balance(before, A.savings)).toBe(25_00);
    expect(reconcile(state.ledger).ok).toBe(true);

    // Stored as a JSON object (not a string) and equal to what the device was sent.
    const row = await stored(userId);
    expect(row).toMatchObject({ kind: 'object', version: 2 });
    expect(row.state.ledger).toEqual(state.ledger);
  });

  it('answers a retried command from the log without running it again', async () => {
    const { token, userId } = await signIn(t, 'retry@example.com');
    const cmd = command('deposit', { accountId: A.checking, amount: 10_00 });
    const first = await syncAs(t, token, [cmd]);
    const retry = await syncAs(t, token, [cmd]);
    expect(retry.body.results[0]).toMatchObject({ ok: true, replayed: true, version: 2 });
    expect(retry.body.results[0].value).toEqual(first.body.results[0].value);
    expect(retry.body.version).toBe(2);
    const row = await stored(userId);
    expect(row.state.ledger.transactions.filter((tx) => tx.idempotencyKey === cmd.id)).toHaveLength(1);
  });

  it('posts a financial command once even if its log entry is gone (the ledger checks the id too)', async () => {
    const { token, userId } = await signIn(t, 'ledgerkey@example.com');
    const cmd = command('deposit', { accountId: A.checking, amount: 7_00 });
    await syncAs(t, token, [cmd]);
    await t.sql`delete from commands where user_id = ${userId}`;
    const again = await syncAs(t, token, [cmd]);
    expect(again.body.results[0]).toMatchObject({ ok: true, replayed: false });
    expect(again.body.results[0].value.duplicate).toBe(true);
    const row = await stored(userId);
    expect(row.state.ledger.transactions.filter((tx) => tx.idempotencyKey === cmd.id)).toHaveLength(1);
  });

  it('refuses a command id reused for a different command', async () => {
    const { token } = await signIn(t, 'conflict@example.com');
    const cmd = command('deposit', { accountId: A.checking, amount: 5_00 });
    await syncAs(t, token, [cmd]);
    const reused = await syncAs(t, token, [{ ...cmd, args: { accountId: A.checking, amount: 6_00 } }]);
    expect(reused.body.results[0]).toMatchObject({ ok: false, error: { code: 'IDEMPOTENCY_CONFLICT' } });
    expect(reused.body.version).toBe(2);
    // Same arguments in a different key order are the same command.
    const reordered = await syncAs(t, token, [{ ...cmd, args: { amount: 5_00, accountId: A.checking } }]);
    expect(reordered.body.results[0]).toMatchObject({ ok: true, replayed: true });
  });

  it('runs an offline outbox in the order it was recorded', async () => {
    const { token } = await signIn(t, 'offline@example.com');
    const start = (await call(t, 'GET', '/v1/learner', { token })).body.state as AppState;
    const savings = balance(start, A.savings);
    // The second command only succeeds if the first ran before it.
    const fill = command('transfer', { fromAccountId: A.checking, toAccountId: A.savings, amount: 50_00 });
    const drain = command('transfer', { fromAccountId: A.savings, toAccountId: A.checking, amount: savings + 50_00 });
    const reply = await syncAs(t, token, [fill, drain]);
    expect(reply.body.results.map((r: { ok: boolean }) => r.ok)).toEqual([true, true]);
    expect(reply.body.results.map((r: { version: number }) => r.version)).toEqual([2, 3]);
    expect(balance(reply.body.state, A.savings)).toBe(0);

    const { token: other } = await signIn(t, 'offline-reversed@example.com');
    const reversed = await syncAs(t, other, [
      command('transfer', { fromAccountId: A.savings, toAccountId: A.checking, amount: savings + 50_00 }),
      command('transfer', { fromAccountId: A.checking, toAccountId: A.savings, amount: 50_00 }),
    ]);
    expect(reversed.body.results[0]).toMatchObject({ ok: false, error: { code: 'INSUFFICIENT_FUNDS' } });
    expect(reversed.body.results[1]).toMatchObject({ ok: true });
  });

  it('keeps refused commands from changing anything, and remembers the refusal', async () => {
    const { token, userId } = await signIn(t, 'refused@example.com');
    const tooMuch = command('transfer', { fromAccountId: A.checking, toAccountId: A.savings, amount: 999_999_999_00 });
    const badShape = command('transfer', { fromAccountId: A.checking, toAccountId: A.savings, amount: '25.00' });
    const badEnum = command('updateSettings', { theme: 'neon' });
    const unknownField = command('deposit', { accountId: A.checking, amount: 1_00, sneaky: true });
    const milestone = command('recordMilestone', { id: 'budget-planned' }); // awarded by the engine, not the app
    const reply = await syncAs(t, token, [tooMuch, badShape, badEnum, unknownField, milestone], 1);
    expect(reply.body.results.map((r: { error?: { code: string } }) => r.error?.code)).toEqual([
      'INSUFFICIENT_FUNDS', 'VALIDATION', 'VALIDATION', 'VALIDATION', 'VALIDATION',
    ]);
    expect(reply.body.version).toBe(1);
    expect(reply.body.state).toBeUndefined(); // the device already has version 1
    expect((await stored(userId)).version).toBe(1);

    const retry = await syncAs(t, token, [badShape]);
    expect(retry.body.results[0]).toMatchObject({ ok: false, replayed: true, error: { code: 'VALIDATION' } });
  });

  it('reports an unknown command without logging it, so a newer app can retry after a server upgrade', async () => {
    const { token, userId } = await signIn(t, 'unknown@example.com');
    const cmd = command('buyStock', { symbol: 'FAKE' });
    const reply = await syncAs(t, token, [cmd]);
    expect(reply.body.results[0]).toMatchObject({ ok: false, error: { code: 'UNKNOWN_COMMAND' } });
    const [logged] = await t.sql`select 1 from commands where user_id = ${userId}`;
    expect(logged).toBeUndefined();
    // Inherited object keys are not commands either.
    const proto = await syncAs(t, token, [command('constructor'), command('__proto__')]);
    expect(proto.body.results.map((r: { error: { code: string } }) => r.error.code)).toEqual(['UNKNOWN_COMMAND', 'UNKNOWN_COMMAND']);
  });

  it('serializes concurrent syncs for one learner', async () => {
    const { token, userId } = await signIn(t, 'concurrent@example.com');
    const commands = Array.from({ length: 10 }, (_, i) => command('deposit', { accountId: A.checking, amount: (i + 1) * 100 }));
    const replies = await Promise.all(commands.map((cmd) => syncAs(t, token, [cmd])));
    expect(replies.every((r) => r.status === 200 && r.body.results[0].ok)).toBe(true);
    const versions = replies.map((r) => r.body.results[0].version as number).sort((a, b) => a - b);
    expect(versions).toEqual([2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
    const row = await stored(userId);
    expect(row.version).toBe(11);
    for (const cmd of commands) expect(row.state.ledger.transactions.some((tx) => tx.idempotencyKey === cmd.id)).toBe(true);
    expect(reconcile(row.state.ledger).ok).toBe(true);
  });

  it('runs lessons, the clock, exercises and settings through the same engine as the app', async () => {
    const { token } = await signIn(t, 'learner@example.com');
    const reply = await syncAs(t, token, [
      command('startLesson', { lessonId: 'pf-gross-vs-net' }),
      command('answerLessonCheck', { lessonId: 'pf-gross-vs-net', optionId: 'b' }),
      command('completeLesson', { lessonId: 'pf-gross-vs-net' }),
      command('advanceClock', { target: '2027-01-31' }),
      command('submitFirstPaycheck', { submission: emptySubmission(), startedAt: '2026-12-15T11:00:00.000Z' }),
      command('submitFirstPaycheck', { submission: { allocations: 'all of it' }, startedAt: '2026-12-15T11:00:00.000Z' }),
      command('updateSettings', { theme: 'dark', textSize: 'large' }),
      command('completeOnboarding', { displayName: 'Sam', experienceLevel: 'beginner', focus: 'budget', mode: 'guided', emergencyFundTarget: 1_000_00 }),
    ]);
    const oks = reply.body.results.map((r: { ok: boolean }) => r.ok);
    expect(oks).toEqual([true, true, true, true, true, false, true, true]);
    const state = reply.body.state as AppState;
    expect(state.clock.today).toBe('2027-01-31');
    expect(state.learning.lessons['pf-gross-vs-net']).toMatchObject({ status: 'completed' });
    expect(state.learning.attempts).toHaveLength(1);
    expect(state.settings).toMatchObject({ theme: 'dark', textSize: 'large' });
    expect(state.profile).toMatchObject({ displayName: 'Sam', onboarding: { status: 'completed' } });
    expect(reconcile(state.ledger).ok).toBe(true);
  });

  it('keeps learners apart, including when they use the same command id', async () => {
    const a = await signIn(t, 'alice@example.com');
    const b = await signIn(t, 'bob@example.com');
    const shared = randomUUID();
    const ra = await syncAs(t, a.token, [{ id: shared, name: 'deposit', args: { accountId: A.checking, amount: 1_00 } }]);
    const rb = await syncAs(t, b.token, [{ id: shared, name: 'deposit', args: { accountId: A.checking, amount: 2_00 } }]);
    expect(ra.body.results[0]).toMatchObject({ ok: true, replayed: false });
    expect(rb.body.results[0]).toMatchObject({ ok: true, replayed: false });
    const docA = await stored(a.userId);
    const docB = await stored(b.userId);
    expect(docA.state.ledger.transactions.find((tx) => tx.idempotencyKey === shared)?.entries[0]?.amount).toBe(1_00);
    expect(docB.state.ledger.transactions.find((tx) => tx.idempotencyKey === shared)?.entries[0]?.amount).toBe(2_00);
  });

  it('refuses malformed sync requests before touching anything', async () => {
    const { token, userId } = await signIn(t, 'malformed@example.com');
    const post = (options: Parameters<typeof call>[3]) => call(t, 'POST', '/v1/learner/sync', { token, ...options });
    expect((await post({ raw: '{"commands": [', headers: { 'content-type': 'application/json' } })).status).toBe(400);
    expect((await post({ raw: '{"commands": []}', headers: { 'content-type': 'text/plain' } })).status).toBe(415);
    expect((await post({ body: { commands: [command('deposit')], extra: true } })).status).toBe(400);
    expect((await post({ body: { commands: [{ ...command('deposit'), id: 'not-a-uuid' }] } })).status).toBe(400);
    expect((await post({ body: { commands: Array.from({ length: 101 }, () => command('skipOnboarding')) } })).status).toBe(400);
    expect((await post({ body: { commands: [command('updateProfile', { displayName: 'Nul\u0000l' })] } })).status).toBe(400);
    // JavaScript would roll 30 February over to March; Postgres would refuse it. Either way it is not a date.
    expect((await post({ body: { commands: [{ ...command('skipOnboarding'), clientRecordedAt: '2026-02-30T10:00:00Z' }] } })).status).toBe(400);
    const huge = await post({ body: { commands: [command('updateProfile', { displayName: 'x'.repeat(3 * 1024 * 1024) })] } });
    expect(huge.status).toBe(413);
    expect(huge.body.error.code).toBe('PAYLOAD_TOO_LARGE');
    expect((await stored(userId)).version).toBe(1);
  });
});
