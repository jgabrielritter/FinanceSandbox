/**
 * Applies server/migrations/*.sql in name order. Each file runs once, in its
 * own transaction, under an advisory lock so two servers starting together
 * cannot both apply it. A file that was applied and then edited is refused
 * (its checksum no longer matches): write a new migration instead.
 */
import { createHash } from 'node:crypto';
import type { Db } from './db';

export interface Migration {
  id: string;
  sql: string;
}

/** Bundled into the build, so the server never reads SQL from a path at run time. */
const FILES = import.meta.glob<string>('../migrations/*.sql', { query: '?raw', import: 'default', eager: true });

export const MIGRATIONS: readonly Migration[] = Object.entries(FILES)
  .map(([path, sql]) => ({ id: path.slice(path.lastIndexOf('/') + 1, -'.sql'.length), sql }))
  .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

/** Arbitrary constant shared by every Finance Sandbox server; only identifies the lock. */
const LOCK_KEY = 7_316_045_221;

export function checksum(text: string): string {
  return createHash('sha256').update(text).digest('hex');
}

export interface MigrationReport {
  applied: string[];
  alreadyApplied: string[];
}

export async function runMigrations(sql: Db, migrations: readonly Migration[] = MIGRATIONS): Promise<MigrationReport> {
  const report: MigrationReport = { applied: [], alreadyApplied: [] };
  for (const migration of migrations) {
    const sum = checksum(migration.sql);
    await sql.begin(async (tx) => {
      await tx`select pg_advisory_xact_lock(${LOCK_KEY})`;
      await tx`create table if not exists schema_migrations (
        id text primary key,
        checksum text not null,
        applied_at timestamptz not null default now()
      )`;
      const [existing] = await tx<{ checksum: string }[]>`select checksum from schema_migrations where id = ${migration.id}`;
      if (existing) {
        if (existing.checksum !== sum) {
          throw new Error(`Migration ${migration.id} was changed after it was applied. Add a new migration instead of editing an applied one.`);
        }
        report.alreadyApplied.push(migration.id);
        return;
      }
      await tx.unsafe(migration.sql);
      await tx`insert into schema_migrations (id, checksum) values (${migration.id}, ${sum})`;
      report.applied.push(migration.id);
    });
  }
  return report;
}
