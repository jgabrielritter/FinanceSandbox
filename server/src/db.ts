import postgres, { type Sql, type TransactionSql } from 'postgres';

/**
 * JSON goes in as text we serialized ourselves, written `${text}::text::jsonb`.
 * Without the `::text`, postgres.js sees a jsonb parameter and JSON-encodes
 * the string a second time, storing a JSON string instead of an object.
 *
 * One connection pool per process. `bigint` columns (document versions) come
 * back as JavaScript numbers: versions count commands and stay far below 2^53.
 */
export function connect(databaseUrl: string, options: { max?: number } = {}): Db {
  return postgres(databaseUrl, {
    max: options.max ?? 10,
    onnotice: () => {},
    types: {
      bigint: { to: 20, from: [20], serialize: (value: number) => String(value), parse: (value: string) => Number(value) },
    },
  });
}

type Types = { bigint: number };
export type Db = Sql<Types>;
export type Tx = TransactionSql<Types>;
