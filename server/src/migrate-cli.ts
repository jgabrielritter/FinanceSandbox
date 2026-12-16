/** `npm run server:migrate`: applies pending migrations and exits. */
import { connect } from './db';
import { runMigrations } from './migrate';

const url = process.env.DATABASE_URL;
if (!url) {
  console.error('DATABASE_URL is required.');
  process.exit(1);
}
const sql = connect(url, { max: 1 });
runMigrations(sql)
  .then((report) => {
    console.info(report.applied.length ? `Applied: ${report.applied.join(', ')}` : 'Nothing to apply.');
    return sql.end();
  })
  .catch(async (error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    await sql.end();
    process.exit(1);
  });
