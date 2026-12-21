import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { tokenHash } from '../src/auth';
import { call, signIn, startServer, type TestServer } from './harness';

const MINUTE = 60_000;

describe('email-code sign-in and sessions', () => {
  let t: TestServer;
  let ipCounter = 0;
  /** A fresh client address per test so per-address limits are tested only where intended. */
  const ip = () => ({ 'x-forwarded-for': `192.0.2.${++ipCounter}` });

  beforeAll(async () => { t = await startServer(); });
  afterAll(async () => { await t.close(); });

  it('creates an account with a seeded simulation on first sign-in, and reuses it afterwards', async () => {
    const first = await signIn(t, 'New.Learner@Example.com');
    expect(first.newAccount).toBe(true);
    const again = await signIn(t, 'new.learner@example.com ');
    expect(again).toMatchObject({ newAccount: false, userId: first.userId });

    const me = await call(t, 'GET', '/v1/me', { token: again.token });
    expect(me.body).toMatchObject({ userId: first.userId, email: 'new.learner@example.com' });
    const learner = await call(t, 'GET', '/v1/learner', { token: first.token });
    expect(learner.body).toMatchObject({ version: 1, status: { kind: 'ready', restored: true }, origin: 'server' });
  });

  it('answers sign-in requests the same way whether or not an account exists', async () => {
    await signIn(t, 'exists@example.com');
    const known = await call(t, 'POST', '/v1/auth/email/start', { body: { email: 'exists@example.com' }, headers: ip() });
    const unknown = await call(t, 'POST', '/v1/auth/email/start', { body: { email: 'nobody@example.com' }, headers: ip() });
    expect(known.status).toBe(202);
    expect(unknown.status).toBe(202);
    expect(known.body).toEqual(unknown.body);
  });

  it('answers 503 and keeps no code when the email cannot be sent, then works on the next try', async () => {
    const email = 'mail-down@example.com';
    t.mailer.failures = 1;
    const down = await call(t, 'POST', '/v1/auth/email/start', { body: { email }, headers: ip() });
    expect(down.status).toBe(503);
    expect(down.body.error.code).toBe('EMAIL_UNAVAILABLE');
    expect(down.headers.get('retry-after')).toBe('60');
    const [row] = await t.sql<{ count: number }[]>`select count(*)::int as count from sign_in_codes where email = ${email}`;
    expect(row?.count).toBe(0);

    const { newAccount } = await signIn(t, email);
    expect(newAccount).toBe(true);
  });

  it('stores only hashes of codes and session tokens', async () => {
    const { token } = await signIn(t, 'hashes@example.com');
    const code = t.mailer.lastCode('hashes@example.com');
    const rows = await t.sql<{ code_hash: Buffer }[]>`select code_hash from sign_in_codes where email = 'hashes@example.com'`;
    expect(rows.length).toBe(1);
    expect(rows[0]!.code_hash.toString('utf8')).not.toContain(code);
    const [session] = await t.sql<{ token_hash: Buffer }[]>`select token_hash from sessions where token_hash = ${tokenHash(token)}`;
    expect(session).toBeDefined();
    const all = await t.sql<{ text: string }[]>`select row_to_json(s)::text as text from sessions s`;
    expect(all.some((r) => r.text.includes(token))).toBe(false);
  });

  it('refuses a wrong code, counts the guess, and allows five guesses per code', async () => {
    const email = 'guesser@example.com';
    const headers = ip();
    await call(t, 'POST', '/v1/auth/email/start', { body: { email }, headers });
    const right = t.mailer.lastCode(email);
    const wrong = right === '000000' ? '111111' : '000000';
    for (let i = 0; i < 5; i += 1) {
      const reply = await call(t, 'POST', '/v1/auth/email/verify', { body: { email, code: wrong }, headers });
      expect(reply.status).toBe(401);
    }
    // The code is used up even for the right digits.
    const late = await call(t, 'POST', '/v1/auth/email/verify', { body: { email, code: right }, headers });
    expect(late.status).toBe(401);
    // A new code works.
    await call(t, 'POST', '/v1/auth/email/start', { body: { email }, headers });
    const ok = await call(t, 'POST', '/v1/auth/email/verify', { body: { email, code: t.mailer.lastCode(email) }, headers });
    expect(ok.status).toBe(200);
  });

  it('uses each code once and only the latest code', async () => {
    const email = 'once@example.com';
    const headers = ip();
    await call(t, 'POST', '/v1/auth/email/start', { body: { email }, headers });
    const older = t.mailer.lastCode(email);
    await call(t, 'POST', '/v1/auth/email/start', { body: { email }, headers });
    const newer = t.mailer.lastCode(email);
    if (older !== newer) {
      expect((await call(t, 'POST', '/v1/auth/email/verify', { body: { email, code: older }, headers })).status).toBe(401);
    }
    expect((await call(t, 'POST', '/v1/auth/email/verify', { body: { email, code: newer }, headers })).status).toBe(200);
    expect((await call(t, 'POST', '/v1/auth/email/verify', { body: { email, code: newer }, headers })).status).toBe(401);
  });

  it('expires codes after ten minutes', async () => {
    const email = 'slow@example.com';
    const headers = ip();
    await call(t, 'POST', '/v1/auth/email/start', { body: { email }, headers });
    t.advance(11 * MINUTE);
    const reply = await call(t, 'POST', '/v1/auth/email/verify', { body: { email, code: t.mailer.lastCode(email) }, headers });
    expect(reply.status).toBe(401);
  });

  it('limits codes per address per hour', async () => {
    const email = 'flood@example.com';
    for (let i = 0; i < 5; i += 1) {
      expect((await call(t, 'POST', '/v1/auth/email/start', { body: { email }, headers: ip() })).status).toBe(202);
    }
    const sixth = await call(t, 'POST', '/v1/auth/email/start', { body: { email }, headers: ip() });
    expect(sixth.status).toBe(429);
    expect(sixth.headers.get('retry-after')).toBe('3600');
    t.advance(61 * MINUTE);
    expect((await call(t, 'POST', '/v1/auth/email/start', { body: { email }, headers: ip() })).status).toBe(202);
  });

  it('locks an address for the day after fifteen wrong guesses', async () => {
    const email = 'brute@example.com';
    for (let round = 0; round < 3; round += 1) {
      const headers = ip();
      await call(t, 'POST', '/v1/auth/email/start', { body: { email }, headers });
      const wrong = t.mailer.lastCode(email) === '999999' ? '888888' : '999999';
      for (let i = 0; i < 5; i += 1) await call(t, 'POST', '/v1/auth/email/verify', { body: { email, code: wrong }, headers });
    }
    t.advance(61 * MINUTE); // past the hourly code limit, still inside the day
    const headers = ip();
    await call(t, 'POST', '/v1/auth/email/start', { body: { email }, headers });
    const locked = await call(t, 'POST', '/v1/auth/email/verify', { body: { email, code: t.mailer.lastCode(email) }, headers });
    expect(locked.status).toBe(429);
  });

  it('limits sign-in requests per client address', async () => {
    const headers = { 'x-forwarded-for': '198.51.100.7' };
    const statuses: number[] = [];
    for (let i = 0; i < 21; i += 1) {
      statuses.push((await call(t, 'POST', '/v1/auth/email/start', { body: { email: `ip${i}@example.com` }, headers })).status);
    }
    expect(statuses.slice(0, 20).every((s) => s === 202)).toBe(true);
    expect(statuses[20]).toBe(429);
  });

  it('refuses malformed sign-in requests', async () => {
    const headers = ip();
    expect((await call(t, 'POST', '/v1/auth/email/start', { body: { email: 'not-an-address' }, headers })).status).toBe(400);
    expect((await call(t, 'POST', '/v1/auth/email/start', { body: { email: 'a@b.co', extra: 1 }, headers })).status).toBe(400);
    expect((await call(t, 'POST', '/v1/auth/email/verify', { body: { email: 'a@b.co', code: '12345' }, headers })).status).toBe(400);
    expect((await call(t, 'POST', '/v1/auth/email/verify', { body: { email: 'a@b.co', code: '123456', device: { platform: 'android' } }, headers })).status).toBe(400);
  });

  it('requires a valid session and ends it on sign-out', async () => {
    expect((await call(t, 'GET', '/v1/learner')).status).toBe(401);
    expect((await call(t, 'GET', '/v1/learner', { token: 'not-a-real-token-at-all-000000' })).status).toBe(401);
    const { token } = await signIn(t, 'leaver@example.com');
    const other = await signIn(t, 'leaver@example.com', { platform: 'ios', name: 'iPhone' });
    expect((await call(t, 'POST', '/v1/auth/sign-out', { token })).status).toBe(204);
    expect((await call(t, 'GET', '/v1/me', { token })).status).toBe(401);
    // Other devices stay signed in.
    expect((await call(t, 'GET', '/v1/me', { token: other.token })).status).toBe(200);
  });

  it('extends sessions while they are used and ends them after 90 idle days', async () => {
    const { token } = await signIn(t, 'idle@example.com');
    t.advance(80 * 24 * 60 * MINUTE);
    expect((await call(t, 'GET', '/v1/me', { token })).status).toBe(200); // slides the expiry forward
    t.advance(80 * 24 * 60 * MINUTE);
    expect((await call(t, 'GET', '/v1/me', { token })).status).toBe(200);
    t.advance(91 * 24 * 60 * MINUTE);
    expect((await call(t, 'GET', '/v1/me', { token })).status).toBe(401);
  });
});
