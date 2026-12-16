/**
 * Server settings, read once from the environment and checked before the
 * server listens, so a missing secret stops start-up instead of failing later.
 * Every variable is described in docs/release/production-configuration.md.
 */
import type { MailSettings } from './mail';

export interface ServerConfig {
  databaseUrl: string;
  host: string;
  port: number;
  production: boolean;
  /** HMAC key for sign-in codes. At least 32 characters. */
  authCodeSecret: string;
  /** Origins whose requests get CORS headers, e.g. tauri://localhost. */
  allowedOrigins: string[];
  mailer: MailSettings;
  /** Use X-Forwarded-For for the client address (only behind a proxy you run). */
  trustProxy: boolean;
  sessionTtlDays: number;
}

export class ConfigError extends Error {}

export function loadConfig(env: Record<string, string | undefined> = process.env): ServerConfig {
  const problems: string[] = [];
  const production = env.NODE_ENV === 'production';

  const databaseUrl = env.DATABASE_URL ?? '';
  if (!databaseUrl) problems.push('DATABASE_URL is required (postgres://user:password@host:5432/database).');

  const authCodeSecret = env.AUTH_CODE_SECRET ?? '';
  if (authCodeSecret.length < 32) problems.push('AUTH_CODE_SECRET must be at least 32 characters (for example: openssl rand -base64 48).');

  const port = env.PORT === undefined ? 8787 : Number(env.PORT);
  if (!Number.isInteger(port) || port < 0 || port > 65535) problems.push('PORT must be a whole number from 0 to 65535.');

  const sessionTtlDays = env.SESSION_TTL_DAYS === undefined ? 90 : Number(env.SESSION_TTL_DAYS);
  if (!Number.isInteger(sessionTtlDays) || sessionTtlDays < 1 || sessionTtlDays > 365) problems.push('SESSION_TTL_DAYS must be a whole number from 1 to 365.');

  const mailer = readMailSettings(env, production, problems);

  const allowedOrigins = (env.ALLOWED_ORIGINS ?? '').split(',').map((o) => o.trim()).filter(Boolean);
  for (const origin of allowedOrigins) {
    if (origin === '*') problems.push('ALLOWED_ORIGINS cannot be "*": list each app origin.');
  }
  if (production && allowedOrigins.length === 0) {
    problems.push('ALLOWED_ORIGINS is required with NODE_ENV=production: list the installed apps\' origins (for example tauri://localhost,http://tauri.localhost).');
  }

  const trustProxy = env.TRUST_PROXY ?? 'false';
  if (trustProxy !== 'true' && trustProxy !== 'false') problems.push('TRUST_PROXY must be "true" or "false".');

  if (problems.length) throw new ConfigError(`Server configuration is incomplete:\n- ${problems.join('\n- ')}`);
  return {
    databaseUrl,
    host: env.HOST ?? '127.0.0.1',
    port,
    production,
    authCodeSecret,
    allowedOrigins,
    mailer,
    trustProxy: trustProxy === 'true',
    sessionTtlDays,
  };
}

const MAILERS = ['log', 'resend', 'postmark'] as const;

function readMailSettings(env: Record<string, string | undefined>, production: boolean, problems: string[]): MailSettings {
  const kind = env.MAILER ?? (production ? '' : 'log');
  if (!kind) {
    problems.push(`MAILER is required with NODE_ENV=production: one of ${MAILERS.filter((m) => m !== 'log').join(', ')}. See docs/development/hosting-and-email-options.md.`);
    return { kind: 'log' };
  }
  if (!(MAILERS as readonly string[]).includes(kind)) {
    problems.push(`MAILER "${kind}" is not known. Use one of: ${MAILERS.join(', ')}.`);
    return { kind: 'log' };
  }
  if (kind === 'log') {
    // The log mailer prints sign-in codes to the server log: fine on a laptop, never for real people.
    if (production) problems.push('MAILER=log prints sign-in codes to the log and cannot run with NODE_ENV=production. Choose an email provider (docs/development/hosting-and-email-options.md).');
    return { kind: 'log' };
  }

  const from = env.MAIL_FROM ?? '';
  // "Name <address@domain>" or a bare address.
  if (!/^(?:[^<>]+ <[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+>|[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+)$/.test(from)) {
    problems.push('MAIL_FROM is required for a real mailer, as an address on a domain verified with the provider, e.g. "Finance Sandbox <sign-in@example.org>".');
  }
  if (kind === 'resend') {
    const apiKey = env.RESEND_API_KEY ?? '';
    if (!apiKey) problems.push('RESEND_API_KEY is required with MAILER=resend.');
    return { kind, from, apiKey };
  }
  const serverToken = env.POSTMARK_SERVER_TOKEN ?? '';
  if (!serverToken) problems.push('POSTMARK_SERVER_TOKEN is required with MAILER=postmark.');
  return { kind: 'postmark', from, serverToken, messageStream: env.POSTMARK_MESSAGE_STREAM || 'outbound' };
}
