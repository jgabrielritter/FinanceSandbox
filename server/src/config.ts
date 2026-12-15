/**
 * Server settings, read once from the environment and checked before the
 * server listens, so a missing secret stops start-up instead of failing later.
 */

export interface ServerConfig {
  databaseUrl: string;
  host: string;
  port: number;
  production: boolean;
  /** HMAC key for sign-in codes. At least 32 characters. */
  authCodeSecret: string;
  /** Origins whose requests get CORS headers, e.g. tauri://localhost. */
  allowedOrigins: string[];
  mailer: 'log';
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

  const mailer = env.MAILER ?? 'log';
  if (mailer !== 'log') problems.push(`MAILER "${mailer}" is not available. Only "log" exists until an email provider is chosen.`);
  // The log mailer prints sign-in codes to the server log: fine on a laptop, never for real people.
  if (production && mailer === 'log') problems.push('MAILER=log prints sign-in codes to the log and cannot run with NODE_ENV=production. Choose an email provider first (docs/technical/BACKEND-DECISION.md).');

  const allowedOrigins = (env.ALLOWED_ORIGINS ?? '').split(',').map((o) => o.trim()).filter(Boolean);
  for (const origin of allowedOrigins) {
    if (origin === '*') problems.push('ALLOWED_ORIGINS cannot be "*": list each app origin.');
  }

  if (problems.length) throw new ConfigError(`Server configuration is incomplete:\n- ${problems.join('\n- ')}`);
  return {
    databaseUrl,
    host: env.HOST ?? '127.0.0.1',
    port,
    production,
    authCodeSecret,
    allowedOrigins,
    mailer: 'log',
    trustProxy: env.TRUST_PROXY === 'true',
    sessionTtlDays,
  };
}
