import { readFile } from 'node:fs/promises';
import { Client } from 'pg';
import { syntheticAdminConfig } from './synthetic-config.ts';

const version = '20261216201653';
const marker = 'venture synthetic course workflow ' + version;
let db: Client | undefined;
try {
  db = new Client(syntheticAdminConfig());
  await db.connect();
  await db.query("BEGIN; SET LOCAL lock_timeout = '5s'; SET LOCAL statement_timeout = '15s'");
  await db.query('SELECT pg_advisory_xact_lock(426753203)');
  const { rows: [state] } = await db.query(`
    SELECT obj_description(to_regnamespace('venture_cmd'), 'pg_namespace') AS foundation,
      to_regclass('venture_data.studio_quizzes') IS NOT NULL AS exists,
      obj_description(to_regclass('venture_data.studio_quizzes'), 'pg_class') AS marker
  `);
  if (state.foundation !== 'venture synthetic development 20261216153203') throw new Error('Foundation marker mismatch');
  if (state.exists && state.marker !== marker) throw new Error('Workflow marker mismatch');
  if (!state.exists) {
    const source = await readFile(new URL('../supabase/migrations/' + version + '_synthetic_course_quiz_workflow.sql', import.meta.url), 'utf8');
    const body = source.match(/^BEGIN;\r?\n([\s\S]+)\r?\nCOMMIT;\s*$/)?.[1];
    if (!body) throw new Error('Missing migration transaction');
    await db.query(body);
  }
  await db.query('COMMIT');
  console.log('Synthetic course and quiz workflow migration verified.');
} catch (error) {
  const diagnostic = error as { code?: string; message?: string };
  console.error('Synthetic workflow migration failed:', diagnostic.code ?? diagnostic.message);
  process.exitCode = 1;
} finally {
  await db?.end();
}
