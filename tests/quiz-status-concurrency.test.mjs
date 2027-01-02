import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { Pool } from 'pg';

const pool = new Pool({ host: '127.0.0.1', port: Number(process.env.VENTURE_TEST_PG_PORT ?? 5432),
  database: 'venture_test_local', user: 'postgres', password: process.env.VENTURE_TEST_PG_PASSWORD,
  ssl: false, max: 6, connectionTimeoutMillis: 2000, statement_timeout: 5000, query_timeout: 7000 });
const [org, course, person, subject, quiz, question, option] = Array.from({ length: 7 }, () => randomUUID());
let seeded = false;
async function gateway() { const client = await pool.connect(); await client.query('SET ROLE venture_gateway'); return client; }
async function releaseGateway(client) { await client.query('RESET ROLE').then(() => client.release(), () => client.release(true)); }
async function waitForBlock(observer, pid) {
  const end = Date.now() + 3000;
  while (Date.now() < end) {
    const { rows: [row] } = await observer.query('SELECT cardinality(pg_blocking_pids($1))>0 AS blocked', [pid]);
    if (row.blocked) return;
    await delay(25);
  }
  throw new Error('Expected quiz lifecycle lock wait was not observed');
}
const start = client => client.query('SELECT venture_cmd.start_studio_quiz_v2($1,$2,$3) AS result', [subject, org, quiz]);

before(async () => {
  const client = await pool.connect();
  try {
    const { rows: [state] } = await client.query(`SELECT current_database()='venture_test_local' AND current_setting('is_superuser')='on'
      AND inet_server_addr()='127.0.0.1'::inet AS disposable,
      to_regprocedure('venture_cmd.start_studio_quiz_v2(uuid,uuid,uuid)') IS NOT NULL AS migrated`);
    assert.ok(state.disposable && state.migrated, 'A migrated loopback-only disposable database is required');
    await client.query('BEGIN');
    await client.query("INSERT INTO venture_data.people(person_id,auth_subject,active,eligible_until) VALUES($1,$2,true,now()+interval '1 day')", [person, subject]);
    await client.query('INSERT INTO venture_data.organizations(org_id,active,approval_state) VALUES($1,true,\'approved\')', [org]);
    await client.query("INSERT INTO venture_data.courses(org_id,course_id,title) VALUES($1,$2,'Quiz race course')", [org, course]);
    await client.query('INSERT INTO venture_data.enrollments(org_id,course_id,person_id,active) VALUES($1,$2,$3,true)', [org, course, person]);
    await client.query('INSERT INTO venture_data.quizzes(org_id,course_id,quiz_id,published) VALUES($1,$2,$3,true)', [org, course, quiz]);
    await client.query("INSERT INTO venture_data.questions(org_id,quiz_id,question_id,prompt) VALUES($1,$2,$3,'Question')", [org, quiz, question]);
    await client.query("INSERT INTO venture_data.options(org_id,quiz_id,question_id,option_id,label) VALUES($1,$2,$3,$4,'Option')", [org, quiz, question, option]);
    await client.query("INSERT INTO venture_data.studio_quizzes(org_id,quiz_id,question_id,title) VALUES($1,$2,$3,'Quiz')", [org, quiz, question]);
    await client.query('COMMIT'); seeded = true;
  } catch (error) { await client.query('ROLLBACK').catch(() => {}); throw error; }
  finally { client.release(); }
});

after(async () => {
  try {
    if (seeded) {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        await client.query('DELETE FROM venture_data.attempts WHERE org_id=$1', [org]);
        await client.query('DELETE FROM venture_data.quiz_attempt_policies WHERE org_id=$1', [org]);
        await client.query('DELETE FROM venture_data.studio_quizzes WHERE org_id=$1', [org]);
        await client.query('DELETE FROM venture_data.options WHERE org_id=$1', [org]);
        await client.query('DELETE FROM venture_data.questions WHERE org_id=$1', [org]);
        await client.query('DELETE FROM venture_data.quizzes WHERE org_id=$1', [org]);
        await client.query('DELETE FROM venture_data.enrollments WHERE org_id=$1', [org]);
        await client.query('DELETE FROM venture_data.courses WHERE org_id=$1', [org]);
        await client.query('DELETE FROM venture_data.organizations WHERE org_id=$1', [org]);
        await client.query('DELETE FROM venture_data.people WHERE person_id=$1', [person]);
        await client.query('COMMIT');
      } catch (error) { await client.query('ROLLBACK').catch(() => {}); throw error; }
      finally { client.release(); }
    }
  } finally { await pool.end(); }
});

test('concurrent versioned quiz starts return the same attempt and deadline', async () => {
  const first = await gateway(), second = await gateway(), observer = await pool.connect();
  try {
    const [a, b] = await Promise.all([start(first), start(second)]);
    assert.equal(a.rows[0].result.attemptId, b.rows[0].result.attemptId);
    assert.equal(a.rows[0].result.deadline, b.rows[0].result.deadline);
    assert.ok(a.rows[0].result.serverTime && b.rows[0].result.serverTime);
    const { rows: [count] } = await observer.query('SELECT count(*)::int AS n FROM venture_data.attempts WHERE org_id=$1 AND quiz_id=$2 AND person_id=$3 AND workflow_attempt', [org, quiz, person]);
    assert.equal(count.n, 1);
  } finally { observer.release(); await Promise.all([releaseGateway(first), releaseGateway(second)]); }
});

test('versioned start waits for and observes enrollment revocation', async () => {
  const owner = await pool.connect(), caller = await gateway();
  try {
    const { rows: [backend] } = await caller.query('SELECT pg_backend_pid() AS pid');
    await owner.query('BEGIN');
    await owner.query('UPDATE venture_data.enrollments SET active=false WHERE org_id=$1 AND course_id=$2 AND person_id=$3', [org, course, person]);
    const pending = start(caller); void pending.catch(() => {});
    await waitForBlock(owner, backend.pid);
    await owner.query('COMMIT');
    await assert.rejects(pending, { code: '42501' });
    const status = await caller.query('SELECT venture_cmd.student_quiz_attempt_status($1,$2) AS result', [subject, org]);
    assert.deepEqual(status.rows[0].result, []);
  } finally {
    await owner.query('ROLLBACK').catch(() => {});
    await owner.query('UPDATE venture_data.enrollments SET active=true WHERE org_id=$1 AND course_id=$2 AND person_id=$3', [org, course, person]);
    owner.release(); await releaseGateway(caller);
  }
});
