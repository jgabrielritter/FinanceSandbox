/**
 * One JSON object per line on stdout (info) or stderr (warn, error), which
 * every log collector reads without set-up. Never pass request bodies, tokens,
 * sign-in codes or email addresses: callers log ids, counts and outcomes.
 */
export type Level = 'info' | 'warn' | 'error';

export function logLine(level: Level, event: string, fields: Record<string, unknown> = {}): void {
  const line = JSON.stringify({ time: new Date().toISOString(), level, event, ...fields });
  if (level === 'info') console.info(line);
  else console.error(line);
}

/** An error's class, message and stack, as log fields. */
export function describeError(error: unknown): { errorName: string; errorMessage: string; errorStack?: string } {
  if (error instanceof Error) return { errorName: error.name, errorMessage: error.message, ...(error.stack ? { errorStack: error.stack } : {}) };
  return { errorName: 'NonError', errorMessage: String(error) };
}
