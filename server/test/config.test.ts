import { describe, expect, it } from 'vitest';
import { ConfigError, loadConfig } from '../src/config';

const BASE = {
  DATABASE_URL: 'postgres://app:pw@db.internal:5432/sandbox',
  AUTH_CODE_SECRET: 'x'.repeat(48),
};
const PRODUCTION = { ...BASE, NODE_ENV: 'production', ALLOWED_ORIGINS: 'tauri://localhost,http://tauri.localhost' };

function problems(env: Record<string, string>): string {
  try {
    loadConfig(env);
  } catch (error) {
    if (error instanceof ConfigError) return error.message;
    throw error;
  }
  return '';
}

describe('server configuration', () => {
  it('defaults to the development mailer outside production', () => {
    expect(loadConfig(BASE).mailer).toEqual({ kind: 'log' });
  });

  it('refuses to start in production without a real mailer, and never with the log mailer', () => {
    expect(problems(PRODUCTION)).toContain('MAILER is required with NODE_ENV=production');
    expect(problems({ ...PRODUCTION, MAILER: 'log' })).toContain('cannot run with NODE_ENV=production');
  });

  it('needs the provider key and a sender address for a real mailer', () => {
    const message = problems({ ...PRODUCTION, MAILER: 'resend' });
    expect(message).toContain('RESEND_API_KEY is required');
    expect(message).toContain('MAIL_FROM is required');
    expect(problems({ ...PRODUCTION, MAILER: 'postmark', MAIL_FROM: 'sign-in@example.org' })).toContain('POSTMARK_SERVER_TOKEN is required');
    expect(problems({ ...PRODUCTION, MAILER: 'sendmail' })).toContain('MAILER "sendmail" is not known');
  });

  it('accepts a complete production configuration', () => {
    const config = loadConfig({ ...PRODUCTION, MAILER: 'postmark', MAIL_FROM: 'Finance Sandbox <sign-in@example.org>', POSTMARK_SERVER_TOKEN: 'token' });
    expect(config.production).toBe(true);
    expect(config.mailer).toEqual({ kind: 'postmark', from: 'Finance Sandbox <sign-in@example.org>', serverToken: 'token', messageStream: 'outbound' });
    expect(config.allowedOrigins).toEqual(['tauri://localhost', 'http://tauri.localhost']);
  });

  it('needs the app origins in production', () => {
    const { ALLOWED_ORIGINS: _ignored, ...withoutOrigins } = PRODUCTION;
    expect(problems({ ...withoutOrigins, MAILER: 'resend', MAIL_FROM: 'a@example.org', RESEND_API_KEY: 'k' })).toContain('ALLOWED_ORIGINS is required');
  });

  it('lists every problem at once and never echoes a secret', () => {
    const message = problems({ DATABASE_URL: '', AUTH_CODE_SECRET: 'short-secret', PORT: 'eighty', TRUST_PROXY: 'yes', ALLOWED_ORIGINS: '*' });
    for (const expected of ['DATABASE_URL is required', 'AUTH_CODE_SECRET must be at least 32', 'PORT must be', 'TRUST_PROXY must be', 'ALLOWED_ORIGINS cannot be "*"']) {
      expect(message).toContain(expected);
    }
    expect(message).not.toContain('short-secret');
  });
});
