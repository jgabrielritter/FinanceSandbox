/** Starts the API server: checks settings, applies migrations, then listens. */
import { createApp } from './app';
import { pruneExpired } from './auth';
import { ConfigError, loadConfig } from './config';
import { connect } from './db';
import { LogMailer } from './mail';
import { runMigrations } from './migrate';

async function main(): Promise<void> {
  const config = loadConfig();
  const sql = connect(config.databaseUrl);
  const report = await runMigrations(sql);
  if (report.applied.length) console.info(`Applied migrations: ${report.applied.join(', ')}`);

  const mailer = new LogMailer();
  const server = createApp({ sql, mailer, config });
  const prune = setInterval(() => {
    pruneExpired({ sql, mailer, secret: config.authCodeSecret, sessionTtlDays: config.sessionTtlDays, clock: () => new Date() })
      .catch((error: unknown) => console.error('[server] pruning failed', error));
  }, 60 * 60_000);
  prune.unref();

  server.listen(config.port, config.host, () => {
    console.info(`Finance Sandbox API listening on http://${config.host}:${config.port}`);
  });

  const stop = () => {
    clearInterval(prune);
    server.close(() => {
      void sql.end({ timeout: 5 }).then(() => process.exit(0));
    });
  };
  process.on('SIGTERM', stop);
  process.on('SIGINT', stop);
}

main().catch((error: unknown) => {
  console.error(error instanceof ConfigError ? error.message : error);
  process.exit(1);
});
