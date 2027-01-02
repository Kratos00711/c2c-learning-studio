import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { Pool } from 'pg';

const port = Number(process.env.VENTURE_TEST_PG_PORT ?? 5432);
const pool = new Pool({
  host: '127.0.0.1', port, database: 'venture_test_local', user: 'postgres',
  password: process.env.VENTURE_TEST_PG_PASSWORD,
  ssl: false, max: 10, connectionTimeoutMillis: 2_000,
  statement_timeout: 5_000, query_timeout: 7_000,
});
const ids = Array.from({ length: 12 }, () => randomUUID());
const [org, course, person, subject, quiz, question, answer, alternative,
  identicalAttempt, competingAttempt, revokedAttempt, rejectedAttempt] = ids;
const globalSubject = '00000000-0000-0000-0000-000000000000';
let globalBucketCreated = false;

async function gateway() {
  const client = await pool.connect();
  try {
    await client.query('SET ROLE venture_gateway');
    return client;
  } catch (error) {
    client.release(true);
    throw error;
  }
}

async function asGateway(run) {
  const client = await gateway();
  try {
    return await run(client);
  } finally {
    await client.query('RESET ROLE').then(() => client.release(), () => client.release(true));
  }
}

const submit = (client, attempt, option) => client.query(
  'SELECT venture_cmd.submit_answer($1,$2,$3,$4) AS receipt',
  [subject, org, attempt, option],
).then(({ rows }) => rows[0].receipt);
const budget = client => client.query(
  "SELECT venture_cmd.take_budget('submit',$1) AS accepted", [subject],
).then(({ rows }) => rows[0].accepted);

async function seed() {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rows: [state] } = await client.query(`
      SELECT current_database() = 'venture_test_local'
        AND current_setting('is_superuser') = 'on'
        AND inet_server_addr() = '127.0.0.1'::inet AS disposable,
        to_regprocedure('venture_cmd.take_budget(text,uuid)') IS NOT NULL AS migrated
    `);
    assert.ok(state.disposable && state.migrated, 'A migrated loopback-only disposable database is required');
    await client.query("INSERT INTO venture_data.people VALUES ($1,$2,true,now()+interval '1 day')", [person, subject]);
    await client.query('INSERT INTO venture_data.organizations(org_id,active,approval_state) VALUES ($1,true,\'approved\')', [org]);
    await client.query('INSERT INTO venture_data.courses VALUES ($1,$2)', [org, course]);
    await client.query('INSERT INTO venture_data.enrollments VALUES ($1,$2,$3,true)', [org, course, person]);
    await client.query('INSERT INTO venture_data.quizzes VALUES ($1,$2,$3,true)', [org, course, quiz]);
    await client.query("INSERT INTO venture_data.questions VALUES ($1,$2,$3,'Synthetic concurrency prompt')", [org, quiz, question]);
    await client.query("INSERT INTO venture_data.options VALUES ($1,$2,$3,$4,'First'),($1,$2,$3,$5,'Second')",
      [org, quiz, question, answer, alternative]);
    await client.query('INSERT INTO venture_secret.answer_keys VALUES ($1,$2,$3,$4)', [org, quiz, question, answer]);
    await client.query(`
      INSERT INTO venture_data.attempts (org_id,course_id,person_id,quiz_id,question_id,attempt_id,deadline)
      SELECT $1,$2,$3,$4,$5,attempt_id,now()+interval '1 day' FROM unnest($6::uuid[]) AS attempt_id
    `, [org, course, person, quiz, question, [identicalAttempt, competingAttempt, revokedAttempt, rejectedAttempt]]);
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

let seeded = false;
before(async () => {
  await seed();
  seeded = true;
});
after(async () => {
  try {
    if (!seeded) return;
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      for (const table of [
        'venture_audit.submission_events', 'venture_secret.graded_answers', 'venture_data.attempts',
        'venture_secret.answer_keys', 'venture_data.options', 'venture_data.questions',
        'venture_data.quizzes', 'venture_data.enrollments', 'venture_data.courses', 'venture_data.organizations',
      ]) await client.query('DELETE FROM ' + table + ' WHERE org_id=$1', [org]);
      await client.query('DELETE FROM venture_limits.buckets WHERE subject=$1', [subject]);
      if (globalBucketCreated) {
        await client.query("DELETE FROM venture_limits.buckets WHERE route='preauth' AND subject=$1", [globalSubject]);
      }
      await client.query('DELETE FROM venture_data.people WHERE person_id=$1', [person]);
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  } finally {
    await pool.end();
  }
});

async function persisted(attempt) {
  const { rows: [result] } = await pool.query(`
    SELECT
      (SELECT count(*)::int FROM venture_secret.graded_answers WHERE org_id=$1 AND attempt_id=$2) AS grades,
      (SELECT count(*)::int FROM venture_audit.submission_events WHERE org_id=$1 AND attempt_id=$2) AS events
  `, [org, attempt]);
  return result;
}

test('concurrent identical submissions share one receipt and one audited grade', async () => {
  const receipts = await Promise.all([
    asGateway(client => submit(client, identicalAttempt, answer)),
    asGateway(client => submit(client, identicalAttempt, answer)),
  ]);
  assert.deepEqual(receipts, [identicalAttempt, identicalAttempt]);
  assert.deepEqual(await persisted(identicalAttempt), { grades: 1, events: 1 });
});

test('concurrent competing submissions commit one answer and reject the other', async () => {
  const outcomes = await Promise.allSettled([
    asGateway(client => submit(client, competingAttempt, answer)),
    asGateway(client => submit(client, competingAttempt, alternative)),
  ]);
  const receipts = outcomes.filter(outcome => outcome.status === 'fulfilled');
  const rejections = outcomes.filter(outcome => outcome.status === 'rejected');
  assert.deepEqual(receipts.map(receipt => receipt.value), [competingAttempt]);
  assert.deepEqual(rejections.map(rejection => rejection.reason.code), ['55000']);
  assert.deepEqual(await persisted(competingAttempt), { grades: 1, events: 1 });
});

test('submission rechecks eligibility after waiting on the attempt row', async () => {
  const lock = await pool.connect();
  const waiting = await gateway();
  let attempt;
  try {
    await lock.query('BEGIN');
    await lock.query('SELECT 1 FROM venture_data.attempts WHERE org_id=$1 AND attempt_id=$2 FOR UPDATE', [org, revokedAttempt]);
    const { rows: [{ pid }] } = await waiting.query('SELECT pg_backend_pid() AS pid');
    attempt = assert.rejects(submit(waiting, revokedAttempt, answer), { code: '42501' });
    // Mark the assertion handled while the other session releases its lock.
    void attempt.catch(() => {});
    const deadline = Date.now() + 3_000;
    for (;;) {
      const { rows: [{ blocked }] } = await lock.query('SELECT cardinality(pg_blocking_pids($1)) > 0 AS blocked', [pid]);
      if (blocked) break;
      assert.ok(Date.now() < deadline, 'submission reached a real row lock');
      await delay(15);
    }
    await lock.query('UPDATE venture_data.enrollments SET active=false WHERE org_id=$1 AND person_id=$2', [org, person]);
    await lock.query('COMMIT');
    await attempt;
    assert.deepEqual(await persisted(revokedAttempt), { grades: 0, events: 0 });
  } finally {
    await lock.query('ROLLBACK').finally(() => lock.release());
    await attempt?.catch(() => {});
    await waiting.query('RESET ROLE').then(() => waiting.release(), () => waiting.release(true));
    await pool.query('UPDATE venture_data.enrollments SET active=true WHERE org_id=$1 AND person_id=$2', [org, person]);
  }
});

test('a budget committed before a rejected quiz submission remains charged', async () => {
  assert.equal(await asGateway(budget), true);
  await assert.rejects(asGateway(client => submit(client, rejectedAttempt, randomUUID())), { code: '22023' });
  const { rows } = await pool.query("SELECT hits FROM venture_limits.buckets WHERE route='submit' AND subject=$1", [subject]);
  assert.deepEqual(rows, [{ hits: 1 }]);
  assert.deepEqual(await persisted(rejectedAttempt), { grades: 0, events: 0 });
});

async function stableMinute() {
  const { rows: [{ milliseconds }] } = await pool.query(`
    SELECT (60000 - MOD((EXTRACT(epoch FROM clock_timestamp()) * 1000)::bigint,60000))::int AS milliseconds
  `);
  if (milliseconds < 5_000) await delay(milliseconds + 150);
}

test('the first request in a fresh window resets the prior counter and simultaneous calls respect the cap', async () => {
  await stableMinute();
  await pool.query(`
    INSERT INTO venture_limits.buckets(route,subject,window_start,hits)
    VALUES ('submit',$1,date_trunc('minute',clock_timestamp()) - interval '1 minute',5)
    ON CONFLICT (route,subject) DO UPDATE SET window_start=excluded.window_start,hits=excluded.hits
  `, [subject]);
  const accepted = await Promise.all(Array.from({ length: 8 }, () => asGateway(budget)));
  assert.equal(accepted.filter(Boolean).length, 5);
  const { rows } = await pool.query("SELECT hits FROM venture_limits.buckets WHERE route='submit' AND subject=$1", [subject]);
  assert.deepEqual(rows, [{ hits: 5 }]);
});

for (const [route, actor, key, cap] of [
  ['preauth', null, globalSubject, 120],
  ['read', subject, subject, 60],
]) {
  test('simultaneous ' + route + ' requests cannot exceed the configured cap', async () => {
    await stableMinute();
    await pool.query(`
      INSERT INTO venture_limits.buckets(route,subject,window_start,hits)
      VALUES ($1,$2,date_trunc('minute',clock_timestamp()),$3)
    `, [route, key, cap - 1]);
    if (route === 'preauth') globalBucketCreated = true;
    const results = await Promise.all(Array.from({ length: 8 }, () => asGateway(async client => {
      const { rows } = await client.query('SELECT venture_cmd.take_budget($1,$2) AS accepted', [route, actor]);
      return rows[0].accepted;
    })));
    assert.equal(results.filter(Boolean).length, 1);
    const { rows } = await pool.query('SELECT hits FROM venture_limits.buckets WHERE route=$1 AND subject=$2', [route, key]);
    assert.deepEqual(rows, [{ hits: cap }]);
  });
}
