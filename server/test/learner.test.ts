import { gunzipSync } from 'node:zlib';
import { request } from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { InMemoryRepository } from '@/data/repository';
import { PROFILE_ACCOUNTS as A } from '@/domain/scenarios/profileSeed';
import { emptySubmission } from '@/domain/learning/exercises/firstPaycheck';
import { SimulationApi } from '@/services/simulationApi';
import { SCHEMA_VERSION, type AppState } from '@/services/appState';
import v1Fixture from '@/services/migrations/fixtures/v1-before-card-statements.json';
import { APP_ORIGIN, call, command, signIn, startServer, syncAs, type TestServer } from './harness';

/** Progress made on a device without an account (guest mode), as the app would export it. */
async function guestProgress(): Promise<{ state: AppState; exportText: string }> {
  const api = new SimulationApi({ repository: new InMemoryRepository(), now: () => '2026-12-10T09:00:00.000Z' });
  await api.ready;
  await api.transfer({ fromAccountId: A.checking, toAccountId: A.savings, amount: 40_00 }, 'guest-1');
  await api.submitFirstPaycheck(emptySubmission(), '2026-12-10T08:30:00.000Z');
  return { state: api.getState(), exportText: api.exportData() };
}

describe('learner document: read, export, import, delete', () => {
  let t: TestServer;
  beforeAll(async () => { t = await startServer(); });
  afterAll(async () => { await t.close(); });

  it('imports guest progress onto a new account and marks it as imported', async () => {
    const { token, userId } = await signIn(t, 'guest@example.com');
    const guest = await guestProgress();
    const reply = await call(t, 'PUT', '/v1/learner/import', { token, body: { document: JSON.parse(guest.exportText) } });
    expect(reply.status).toBe(200);
    expect(reply.body.version).toBe(2);
    expect(reply.body.state.ledger).toEqual(guest.state.ledger);

    const [row] = await t.sql<{ origin: string; imported_attempt_ids: string[]; version: number }[]>`
      select origin, imported_attempt_ids, version from learner_documents where user_id = ${userId}`;
    expect(guest.state.learning.attempts).toHaveLength(1);
    expect(row).toEqual({ origin: 'imported', imported_attempt_ids: guest.state.learning.attempts.map((a) => a.id), version: 2 });

    const read = await call(t, 'GET', '/v1/learner', { token });
    expect(read.body).toMatchObject({ version: 2, origin: 'imported', status: { kind: 'ready', restored: true } });
    // Commands continue from the imported document.
    const next = await syncAs(t, token, [command('deposit', { accountId: A.checking, amount: 1_00 })], 2);
    expect(next.body.results[0]).toMatchObject({ ok: true, version: 3 });
  });

  it('refuses to import over existing progress unless asked to replace a known version', async () => {
    const { token } = await signIn(t, 'busy@example.com');
    await syncAs(t, token, [command('deposit', { accountId: A.checking, amount: 3_00 })]);
    const guest = await guestProgress();

    const blocked = await call(t, 'PUT', '/v1/learner/import', { token, body: { document: guest.state } });
    expect(blocked.status).toBe(409);
    expect(blocked.body.error.details).toEqual({ version: 2 });
    const stale = await call(t, 'PUT', '/v1/learner/import', { token, body: { document: guest.state, replace: true, expectedVersion: 1 } });
    expect(stale.status).toBe(409);
    const replaced = await call(t, 'PUT', '/v1/learner/import', { token, body: { document: guest.state, replace: true, expectedVersion: 2 } });
    expect(replaced.status).toBe(200);
    expect(replaced.body.version).toBe(3);
  });

  it('refuses uploads that are not a readable, consistent simulation', async () => {
    const { token, userId } = await signIn(t, 'uploads@example.com');
    const put = (document: unknown) => call(t, 'PUT', '/v1/learner/import', { token, body: { document } });

    const garbage = await put({ hello: 'world' });
    expect(garbage.status).toBe(422);
    expect(garbage.body.error.details.reason).toBe('unreadable');

    const { state } = await guestProgress();
    const newer = await put({ ...state, schemaVersion: 99 });
    expect(newer.status).toBe(422);
    expect(newer.body.error.details.reason).toBe('newer-version');

    // Someone edits a posted amount by hand: the ledger no longer balances.
    const tampered = structuredClone(state);
    tampered.ledger.transactions[0]!.entries[0]!.amount += 1_000_00;
    const rejected = await put(tampered);
    expect(rejected.status).toBe(422);
    expect(rejected.body.error.details.reason).toBe('integrity');

    const [row] = await t.sql<{ version: number; origin: string }[]>`select version, origin from learner_documents where user_id = ${userId}`;
    expect(row).toEqual({ version: 1, origin: 'server' });
  });

  it('upgrades a document saved by an earlier release when it is read, keeping the original as a backup', async () => {
    const { token, userId } = await signIn(t, 'upgrade@example.com');
    await t.sql`update learner_documents set state = ${JSON.stringify(v1Fixture)}::text::jsonb, schema_version = 1 where user_id = ${userId}`;

    const read = await call(t, 'GET', '/v1/learner', { token });
    expect(read.status).toBe(200);
    expect(read.body).toMatchObject({ version: 2, schemaVersion: SCHEMA_VERSION, status: { kind: 'ready', upgraded: { from: 1, to: SCHEMA_VERSION } } });
    expect(read.body.backup).toMatchObject({ reason: 'upgraded', fromVersion: 1 });

    const [row] = await t.sql<{ schema_version: number; version: number }[]>`select schema_version, version from learner_documents where user_id = ${userId}`;
    expect(row).toEqual({ schema_version: SCHEMA_VERSION, version: 2 });
    const backup = await call(t, 'GET', '/v1/learner/backup', { token });
    expect(JSON.parse(backup.body.content)).toMatchObject({ schemaVersion: 1 });

    // A second read changes nothing.
    expect((await call(t, 'GET', '/v1/learner', { token })).body.version).toBe(2);
    // Deleting the backup is a command like any other.
    const deleted = await syncAs(t, token, [command('deleteBackup')]);
    expect(deleted.body.results[0].ok).toBe(true);
    expect((await call(t, 'GET', '/v1/learner/backup', { token })).status).toBe(404);
  });

  it('exports the simulation with the simulated-data notice', async () => {
    const { token } = await signIn(t, 'export@example.com');
    const reply = await call(t, 'GET', '/v1/learner/export', { token });
    expect(reply.status).toBe(200);
    expect(reply.headers.get('content-disposition')).toContain('attachment');
    expect(reply.body.notice).toMatch(/simulated and fictional/);
    expect(reply.body.reconciliation.ok).toBe(true);
  });

  it('deletes the account and everything tied to it', async () => {
    const { token, userId } = await signIn(t, 'goodbye@example.com');
    await syncAs(t, token, [command('deposit', { accountId: A.checking, amount: 1_00 })]);

    expect((await call(t, 'DELETE', '/v1/account', { token, body: { confirm: 'yes' } })).status).toBe(400);
    await call(t, 'POST', '/v1/auth/email/start', { body: { email: 'goodbye@example.com' }, headers: { 'x-forwarded-for': '203.0.113.9' } });
    expect((await call(t, 'DELETE', '/v1/account', { token, body: { confirm: 'delete my account' } })).status).toBe(204);
    const [codes] = await t.sql<{ count: number }[]>`select count(*)::int as count from sign_in_codes where email = 'goodbye@example.com'`;
    expect(codes!.count).toBe(0);

    for (const table of ['users', 'identities', 'sessions', 'learner_documents', 'commands', 'document_backups']) {
      const column = table === 'users' ? 'id' : 'user_id';
      const [row] = await t.sql<{ count: number }[]>`select count(*)::int as count from ${t.sql(table)} where ${t.sql(column)} = ${userId}`;
      expect({ table, count: row!.count }).toEqual({ table, count: 0 });
    }
    expect((await call(t, 'GET', '/v1/me', { token })).status).toBe(401);
    // Signing in again starts a brand-new account.
    expect((await signIn(t, 'goodbye@example.com')).newAccount).toBe(true);
  });
});

describe('HTTP surface', () => {
  let t: TestServer;
  beforeAll(async () => { t = await startServer(); });
  afterAll(async () => { await t.close(); });

  it('answers CORS preflights for the app origin only', async () => {
    const preflight = await call(t, 'OPTIONS', '/v1/learner/sync', { headers: { origin: APP_ORIGIN, 'access-control-request-method': 'POST' } });
    expect(preflight.status).toBe(204);
    expect(preflight.headers.get('access-control-allow-origin')).toBe(APP_ORIGIN);
    expect(preflight.headers.get('access-control-allow-headers')).toContain('authorization');

    const foreign = await call(t, 'GET', '/v1/health', { headers: { origin: 'https://evil.example' } });
    expect(foreign.status).toBe(403);
    expect(foreign.headers.get('access-control-allow-origin')).toBeNull();

    const fromApp = await call(t, 'GET', '/v1/health', { headers: { origin: APP_ORIGIN } });
    expect(fromApp.status).toBe(200);
    expect(fromApp.headers.get('access-control-allow-origin')).toBe(APP_ORIGIN);
  });

  it('sends no-store, nosniff and JSON errors with stable codes', async () => {
    const health = await call(t, 'GET', '/v1/health');
    expect(health.headers.get('cache-control')).toBe('no-store');
    expect(health.headers.get('x-content-type-options')).toBe('nosniff');
    expect((await call(t, 'GET', '/v1/nothing-here')).body.error.code).toBe('NOT_FOUND');
    const wrongMethod = await call(t, 'DELETE', '/v1/learner');
    expect(wrongMethod.status).toBe(405);
    expect(wrongMethod.body.error.code).toBe('METHOD_NOT_ALLOWED');
  });

  it('gzips large replies when the app accepts it', async () => {
    const { token } = await signIn(t, 'gzip@example.com');
    const { port } = new URL(t.base);
    const raw = await new Promise<{ encoding: string | undefined; body: Buffer }>((resolve, reject) => {
      const req = request({ host: '127.0.0.1', port, path: '/v1/learner', headers: { authorization: `Bearer ${token}`, 'accept-encoding': 'gzip' } }, (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => resolve({ encoding: res.headers['content-encoding'], body: Buffer.concat(chunks) }));
      });
      req.on('error', reject);
      req.end();
    });
    expect(raw.encoding).toBe('gzip');
    const parsed = JSON.parse(gunzipSync(raw.body).toString('utf8')) as { version: number };
    expect(parsed.version).toBe(1);
  });
});
