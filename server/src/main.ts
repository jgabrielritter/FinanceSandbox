/**
 * Starts the API server: checks settings, checks the database answers,
 * applies migrations, then listens. Stops cleanly on SIGTERM or SIGINT: the
 * readiness check turns 503, open requests finish, and the process exits
 * within SHUTDOWN_GRACE_MS even if a connection hangs.
 */
import { createApp } from './app';
import { pruneExpired } from './auth';
import { ConfigError, loadConfig } from './config';
import { connect } from './db';
import { describeError, logLine } from './log';
import { createMailer } from './mail';
import { runMigrations } from './migrate';

const SHUTDOWN_GRACE_MS = 10_000;

async function main(): Promise<void> {
  const config = loadConfig();
  const mailer = createMailer(config.mailer, config.production, { log: (event) => logLine(event.outcome === 'sent' ? 'info' : 'warn', event.event, { ...event }) });
  const sql = connect(config.databaseUrl);

  try {
    await sql`select 1`;
  } catch (error) {
    // The URL can hold a password: report the host only.
    const host = safeHost(config.databaseUrl);
    throw new StartupError(`Cannot reach the database at ${host}: ${describeError(error).errorMessage}`);
  }
  const report = await runMigrations(sql);
  logLine('info', 'migrations.checked', { applied: report.applied, alreadyApplied: report.alreadyApplied.length });

  let shuttingDown = false;
  const server = createApp({ sql, mailer, config, isShuttingDown: () => shuttingDown });
  const prune = setInterval(() => {
    pruneExpired({ sql, mailer, secret: config.authCodeSecret, sessionTtlDays: config.sessionTtlDays, clock: () => new Date() })
      .catch((error: unknown) => logLine('error', 'prune.failed', describeError(error)));
  }, 60 * 60_000);
  prune.unref();

  server.listen(config.port, config.host, () => {
    logLine('info', 'server.listening', { host: config.host, port: config.port, production: config.production, mailer: config.mailer.kind });
  });

  const stop = (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    logLine('info', 'server.stopping', { signal });
    clearInterval(prune);
    const force = setTimeout(() => {
      logLine('warn', 'server.forced_exit', { afterMs: SHUTDOWN_GRACE_MS });
      process.exit(1);
    }, SHUTDOWN_GRACE_MS);
    force.unref();
    server.close(() => {
      void sql.end({ timeout: 5 }).then(() => process.exit(0));
    });
    // Idle keep-alive connections would otherwise hold close() open until they time out.
    server.closeIdleConnections();
  };
  process.on('SIGTERM', () => stop('SIGTERM'));
  process.on('SIGINT', () => stop('SIGINT'));
  process.on('unhandledRejection', (reason) => logLine('error', 'unhandled_rejection', describeError(reason)));
}

class StartupError extends Error {}

function safeHost(url: string): string {
  try {
    const parsed = new URL(url);
    return `${parsed.hostname}:${parsed.port || '5432'}${parsed.pathname}`;
  } catch {
    return '(unparseable DATABASE_URL)';
  }
}

main().catch((error: unknown) => {
  if (error instanceof ConfigError || error instanceof StartupError) console.error(error.message);
  else logLine('error', 'server.start_failed', describeError(error));
  process.exit(1);
});
