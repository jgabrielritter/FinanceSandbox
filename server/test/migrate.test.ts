import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { connect, type Db } from '../src/db';
import { MIGRATIONS, runMigrations } from '../src/migrate';
import { scratchDatabase } from './harness';

describe('migration runner', () => {
  let sql: Db;
  let drop: () => Promise<void>;

  beforeAll(async () => {
    const db = await scratchDatabase();
    drop = db.drop;
    sql = connect(db.url, { max: 4 });
  });
  afterAll(async () => {
    await sql.end();
    await drop();
  });

  it('bundles the SQL files in name order', () => {
    expect(MIGRATIONS.map((m) => m.id)).toEqual(['0001_initial']);
    expect(MIGRATIONS[0]!.sql).toContain('create table learner_documents');
  });

  it('applies each file once, even when two servers start together', async () => {
    const [a, b] = await Promise.all([runMigrations(sql), runMigrations(sql)]);
    expect([...a.applied, ...b.applied]).toEqual(['0001_initial']);
    expect((await runMigrations(sql)).alreadyApplied).toEqual(['0001_initial']);

    const tables = await sql<{ table_name: string }[]>`
      select table_name from information_schema.tables where table_schema = 'public' order by table_name`;
    expect(tables.map((t) => t.table_name)).toEqual([
      'commands', 'document_backups', 'identities', 'learner_documents', 'schema_migrations', 'sessions', 'sign_in_codes', 'users',
    ]);
  });

  it('refuses a migration that was edited after it was applied', async () => {
    const edited = [{ id: '0001_initial', sql: `${MIGRATIONS[0]!.sql}\n-- edited` }];
    await expect(runMigrations(sql, edited)).rejects.toThrow(/changed after it was applied/);
  });

  it('rolls back a failing migration completely', async () => {
    const broken = [...MIGRATIONS, { id: '0002_broken', sql: 'create table half_done (id int); select * from no_such_table;' }];
    await expect(runMigrations(sql, broken)).rejects.toThrow();
    const [row] = await sql<{ exists: boolean }[]>`select to_regclass('public.half_done') is not null as exists`;
    expect(row!.exists).toBe(false);
    const ids = await sql<{ id: string }[]>`select id from schema_migrations order by id`;
    expect(ids.map((r) => r.id)).toEqual(['0001_initial']);
  });

  it('enforces the schema rules the server relies on', async () => {
    const [user] = await sql<{ id: string }[]>`insert into users default values returning id`;
    const id = user!.id;
    await expect(sql`insert into sessions (user_id, token_hash, expires_at, platform) values (${id}, '\\x01', now() + interval '1 day', 'android')`).rejects.toThrow(/check/);
    await expect(sql`insert into learner_documents (user_id, schema_version, version, state, origin) values (${id}, 2, 1, '{}', 'imported')`).rejects.toThrow(/check/);
    await expect(sql`insert into identities (provider, subject, user_id) values ('google', 'x@example.com', ${id})`).rejects.toThrow(/check/);
  });
});
