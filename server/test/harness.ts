/**
 * Test harness: a throwaway Postgres database per test file, migrated, with
 * the API listening on a free port, a mailer that keeps codes in memory and a
 * clock the test can move.
 */
import { randomUUID } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import postgres from 'postgres';
import { createApp } from '../src/app';
import { connect, type Db } from '../src/db';
import { MailDeliveryError, type Mailer } from '../src/mail';
import { runMigrations } from '../src/migrate';

export const SECRET = 'test-secret-test-secret-test-secret-00';
export const APP_ORIGIN = 'tauri://localhost';

export function testDatabaseUrl(): string {
  const url = process.env.TEST_DATABASE_URL;
  if (!url) {
    throw new Error('Server tests need a real Postgres. Set TEST_DATABASE_URL to a role that can create databases, e.g. postgres://sandbox:sandbox@localhost:5432/sandbox_test');
  }
  return url;
}

export class MemoryMailer implements Mailer {
  sent: { to: string; code: string }[] = [];
  /** Sends that should fail as if the provider were down. */
  failures = 0;
  async sendSignInCode(to: string, code: string): Promise<void> {
    if (this.failures > 0) {
      this.failures -= 1;
      throw new MailDeliveryError('provider down (test)', 'temporary');
    }
    this.sent.push({ to, code });
  }
  lastCode(to: string): string {
    const address = to.trim().toLowerCase();
    const found = [...this.sent].reverse().find((m) => m.to === address);
    if (!found) throw new Error(`No code sent to ${to}`);
    return found.code;
  }
}

/** Creates an empty database and returns its URL and a function that drops it. */
export async function scratchDatabase(): Promise<{ url: string; drop: () => Promise<void> }> {
  const base = new URL(testDatabaseUrl());
  const name = `fs_test_${randomUUID().replaceAll('-', '')}`;
  const admin = postgres(base.toString(), { max: 1, onnotice: () => {} });
  await admin.unsafe(`create database ${name}`);
  const url = new URL(base.toString());
  url.pathname = `/${name}`;
  return {
    url: url.toString(),
    drop: async () => {
      await admin.unsafe(`drop database if exists ${name} with (force)`);
      await admin.end();
    },
  };
}

export interface TestServer {
  base: string;
  sql: Db;
  mailer: MemoryMailer;
  /** Moves the server's clock forward. */
  advance(ms: number): void;
  close(): Promise<void>;
}

export async function startServer(options: { trustProxy?: boolean; isShuttingDown?: () => boolean } = {}): Promise<TestServer> {
  const db = await scratchDatabase();
  const sql = connect(db.url, { max: 10 });
  await runMigrations(sql);
  const mailer = new MemoryMailer();
  let offset = 0;
  const server = createApp({
    sql,
    mailer,
    config: { authCodeSecret: SECRET, allowedOrigins: [APP_ORIGIN], trustProxy: options.trustProxy ?? true, sessionTtlDays: 90 },
    clock: () => new Date(Date.now() + offset),
    log: () => {},
    ...(options.isShuttingDown ? { isShuttingDown: options.isShuttingDown } : {}),
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  return {
    base: `http://127.0.0.1:${port}`,
    sql,
    mailer,
    advance: (ms) => { offset += ms; },
    close: async () => {
      await new Promise<void>((resolve) => server.close(() => resolve()));
      await sql.end();
      await db.drop();
    },
  };
}

export interface Reply<T = any> { // eslint-disable-line @typescript-eslint/no-explicit-any
  status: number;
  body: T;
  headers: Headers;
}

export async function call(t: TestServer, method: string, path: string, options: { token?: string; body?: unknown; raw?: string; headers?: Record<string, string> } = {}): Promise<Reply> {
  const headers: Record<string, string> = { ...options.headers };
  if (options.token) headers.authorization = `Bearer ${options.token}`;
  let body: string | undefined;
  if (options.raw !== undefined) body = options.raw;
  else if (options.body !== undefined) {
    body = JSON.stringify(options.body);
    headers['content-type'] ??= 'application/json';
  }
  const res = await fetch(`${t.base}${path}`, { method, headers, body });
  const text = await res.text();
  let parsed: unknown = text;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch { /* leave as text */ }
  return { status: res.status, body: parsed, headers: res.headers };
}

/** Signs in with the emailed code; each call uses its own client address so IP limits do not interfere. */
export async function signIn(t: TestServer, email: string, device: Record<string, string> = { platform: 'macos' }): Promise<{ token: string; userId: string; newAccount: boolean }> {
  const ip = { 'x-forwarded-for': `10.0.${Math.floor(t.mailer.sent.length / 200)}.${t.mailer.sent.length % 200}` };
  const start = await call(t, 'POST', '/v1/auth/email/start', { body: { email }, headers: ip });
  if (start.status !== 202) throw new Error(`start failed: ${start.status} ${JSON.stringify(start.body)}`);
  const verify = await call(t, 'POST', '/v1/auth/email/verify', { body: { email, code: t.mailer.lastCode(email), device }, headers: ip });
  if (verify.status !== 200) throw new Error(`verify failed: ${verify.status} ${JSON.stringify(verify.body)}`);
  return verify.body;
}

export function command(name: string, args: unknown = {}) {
  return { id: randomUUID(), name, args };
}

export async function syncAs(t: TestServer, token: string, commands: unknown[], knownVersion?: number): Promise<Reply> {
  return call(t, 'POST', '/v1/learner/sync', { token, body: knownVersion === undefined ? { commands } : { commands, knownVersion } });
}
