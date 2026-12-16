/**
 * Passwordless sign-in with emailed six-digit codes, and device sessions.
 *
 * - Codes are stored only as an HMAC (keyed by AUTH_CODE_SECRET and bound to
 *   the address), expire after 10 minutes and allow 5 guesses each.
 * - Each address can request 5 codes an hour and make 15 wrong guesses a day,
 *   so guessing a code is impractical even across many requests.
 * - Starting sign-in answers the same way whether or not an account exists.
 * - Session tokens are 32 random bytes; only their SHA-256 is stored. They
 *   last SESSION_TTL_DAYS from last use.
 */
import { createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import type { Db, Tx } from './db';
import { HttpError } from './http';
import { MailDeliveryError, type Mailer } from './mail';
import { createLearnerDocument } from './learner';

export const CODE_TTL_MINUTES = 10;
export const MAX_GUESSES_PER_CODE = 5;
export const MAX_CODES_PER_HOUR = 5;
export const MAX_WRONG_GUESSES_PER_DAY = 15;
const SESSION_TOUCH_INTERVAL_MS = 60 * 60 * 1000;
const MINUTE = 60_000;

export type Platform = 'ios' | 'ipados' | 'macos' | 'windows' | 'web-dev';

export interface AuthDeps {
  sql: Db;
  mailer: Mailer;
  secret: string;
  sessionTtlDays: number;
  clock: () => Date;
}

/** Trims and lower-cases an address; refuses anything that is clearly not one. */
export function normalizeEmail(input: string): string | null {
  const email = input.trim().toLowerCase();
  if (email.length < 3 || email.length > 254) return null;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return null;
  return email;
}

function codeHash(secret: string, email: string, code: string): Buffer {
  return createHmac('sha256', secret).update(`${email}\n${code}`).digest();
}

export function tokenHash(token: string): Buffer {
  return createHash('sha256').update(token).digest();
}

export async function startEmailSignIn(deps: AuthDeps, email: string): Promise<void> {
  const now = deps.clock();
  const hourAgo = new Date(now.getTime() - 60 * MINUTE);
  const [recent] = await deps.sql<{ count: number }[]>`
    select count(*)::int as count from sign_in_codes where email = ${email} and created_at > ${hourAgo}`;
  if ((recent?.count ?? 0) >= MAX_CODES_PER_HOUR) {
    // The same limit applies to every address, so this does not reveal whether an account exists.
    throw new HttpError('RATE_LIMITED', 'Too many codes were requested for this address. Wait an hour and try again.', { retryAfterSeconds: 3600 });
  }
  const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
  const expiresAt = new Date(now.getTime() + CODE_TTL_MINUTES * MINUTE);
  const [row] = await deps.sql<{ id: string }[]>`
    insert into sign_in_codes (email, code_hash, created_at, expires_at)
    values (${email}, ${codeHash(deps.secret, email, code)}, ${now}, ${expiresAt})
    returning id`;
  try {
    await deps.mailer.sendSignInCode(email, code, CODE_TTL_MINUTES);
  } catch (error) {
    // A code nobody received must not count against the hourly limit or be guessable.
    await deps.sql`delete from sign_in_codes where id = ${row!.id}`;
    if (error instanceof MailDeliveryError) {
      throw new HttpError('EMAIL_UNAVAILABLE', 'The sign-in email could not be sent just now. Try again in a few minutes.', { retryAfterSeconds: 60 });
    }
    throw error;
  }
}

export interface SignedIn {
  token: string;
  userId: string;
  newAccount: boolean;
  expiresAt: string;
}

export async function verifyEmailSignIn(
  deps: AuthDeps,
  email: string,
  code: string,
  device: { name?: string; platform?: Platform },
): Promise<SignedIn> {
  const now = deps.clock();
  const outcome = await deps.sql.begin(async (tx) => {
    const dayAgo = new Date(now.getTime() - 24 * 60 * MINUTE);
    const [wrong] = await tx<{ total: number }[]>`
      select coalesce(sum(attempts), 0)::int as total from sign_in_codes
      where email = ${email} and created_at > ${dayAgo} and consumed_at is null`;
    if ((wrong?.total ?? 0) >= MAX_WRONG_GUESSES_PER_DAY) return { kind: 'locked' as const };

    const [latest] = await tx<{ id: string; code_hash: Buffer; attempts: number }[]>`
      select id, code_hash, attempts from sign_in_codes
      where email = ${email} and consumed_at is null and expires_at > ${now}
      order by created_at desc limit 1 for update`;
    if (!latest || latest.attempts >= MAX_GUESSES_PER_CODE) return { kind: 'invalid' as const };

    const expected = codeHash(deps.secret, email, code);
    if (expected.length !== latest.code_hash.length || !timingSafeEqual(expected, latest.code_hash)) {
      await tx`update sign_in_codes set attempts = attempts + 1 where id = ${latest.id}`;
      return { kind: 'invalid' as const };
    }
    await tx`update sign_in_codes set consumed_at = ${now} where id = ${latest.id}`;

    const [identity] = await tx<{ user_id: string }[]>`select user_id from identities where provider = 'email' and subject = ${email}`;
    let userId = identity?.user_id;
    const newAccount = !userId;
    if (!userId) {
      const [user] = await tx<{ id: string }[]>`insert into users (created_at) values (${now}) returning id`;
      userId = user!.id;
      await tx`insert into identities (provider, subject, user_id, created_at) values ('email', ${email}, ${userId}, ${now})`;
      await createLearnerDocument(tx, userId, now.toISOString());
    }
    await tx`update users set last_sign_in_at = ${now} where id = ${userId}`;
    const session = await createSession(tx, deps, userId, device, now);
    return { kind: 'ok' as const, userId, newAccount, ...session };
  });

  if (outcome.kind === 'locked') {
    throw new HttpError('RATE_LIMITED', 'Too many wrong codes for this address today. Try again tomorrow.', { retryAfterSeconds: 24 * 3600 });
  }
  if (outcome.kind === 'invalid') {
    throw new HttpError('UNAUTHORIZED', 'That code is wrong or has expired. Check the latest email, or request a new code.');
  }
  return { token: outcome.token, userId: outcome.userId, newAccount: outcome.newAccount, expiresAt: outcome.expiresAt };
}

async function createSession(tx: Tx, deps: AuthDeps, userId: string, device: { name?: string; platform?: Platform }, now: Date) {
  const token = randomBytes(32).toString('base64url');
  const expiresAt = new Date(now.getTime() + deps.sessionTtlDays * 24 * 60 * MINUTE);
  await tx`
    insert into sessions (user_id, token_hash, device_name, platform, created_at, last_used_at, expires_at)
    values (${userId}, ${tokenHash(token)}, ${device.name ?? null}, ${device.platform ?? null}, ${now}, ${now}, ${expiresAt})`;
  return { token, expiresAt: expiresAt.toISOString() };
}

export interface Principal {
  userId: string;
  sessionId: string;
}

/** Resolves a bearer token to its user, extending the session when it was last used over an hour ago. */
export async function authenticate(deps: AuthDeps, authorization: string | undefined): Promise<Principal> {
  const match = /^Bearer ([A-Za-z0-9_-]{20,200})$/.exec(authorization ?? '');
  if (!match) throw new HttpError('UNAUTHORIZED', 'Sign in to continue.');
  const now = deps.clock();
  const [session] = await deps.sql<{ id: string; user_id: string; last_used_at: Date }[]>`
    select id, user_id, last_used_at from sessions
    where token_hash = ${tokenHash(match[1]!)} and revoked_at is null and expires_at > ${now}`;
  if (!session) throw new HttpError('UNAUTHORIZED', 'Your session has ended. Sign in again.');
  if (now.getTime() - session.last_used_at.getTime() > SESSION_TOUCH_INTERVAL_MS) {
    const expiresAt = new Date(now.getTime() + deps.sessionTtlDays * 24 * 60 * MINUTE);
    await deps.sql`update sessions set last_used_at = ${now}, expires_at = ${expiresAt} where id = ${session.id}`;
  }
  return { userId: session.user_id, sessionId: session.id };
}

export async function signOut(deps: AuthDeps, principal: Principal): Promise<void> {
  await deps.sql`update sessions set revoked_at = ${deps.clock()} where id = ${principal.sessionId}`;
}

/** Deletes codes and sessions nobody can use any more. Run periodically. */
export async function pruneExpired(deps: AuthDeps): Promise<void> {
  const now = deps.clock();
  const dayAgo = new Date(now.getTime() - 24 * 60 * MINUTE);
  await deps.sql`delete from sign_in_codes where expires_at < ${dayAgo}`;
  await deps.sql`delete from sessions where expires_at < ${now} or revoked_at < ${dayAgo}`;
}
