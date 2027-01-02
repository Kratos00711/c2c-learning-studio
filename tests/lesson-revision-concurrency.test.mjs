import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { Pool } from 'pg';

const pool = new Pool({ host: '127.0.0.1', port: Number(process.env.VENTURE_TEST_PG_PORT ?? 5432),
  database: 'venture_test_local', user: 'postgres', password: process.env.VENTURE_TEST_PG_PASSWORD,
  ssl: false, max: 8, connectionTimeoutMillis: 2000, statement_timeout: 5000, query_timeout: 7000 });
const [org, course, lesson, author, subject, student, studentSubject] = Array.from({ length: 7 }, () => randomUUID());
let seeded = false;

async function gateway() {
  const client = await pool.connect();
  try { await client.query('SET ROLE venture_gateway'); return client; }
  catch (error) { client.release(true); throw error; }
}
async function releaseGateway(client) { await client.query('RESET ROLE').then(() => client.release(), () => client.release(true)); }
async function waitForBlock(observer, pid) {
  const end = Date.now() + 3000;
  while (Date.now() < end) {
    const { rows: [row] } = await observer.query('SELECT cardinality(pg_blocking_pids($1))>0 AS blocked', [pid]);
    if (row.blocked) return;
    await delay(25);
  }
  throw new Error('Expected revision lock wait was not observed');
}
const save = (client, base, expected, title, content) => client.query(
  'SELECT venture_cmd.save_lesson_revision_draft($1,$2,$3,$4,$5,$6,$7) AS result', [subject, org, lesson, base, expected, title, content]);
const publish = (client, base, expected, request) => client.query(
  'SELECT venture_cmd.publish_lesson_revision($1,$2,$3,$4,$5,$6) AS result', [subject, org, lesson, base, expected, request]);

before(async () => {
  const client = await pool.connect();
  try {
    const { rows: [state] } = await client.query(`SELECT current_database()='venture_test_local'
      AND current_setting('is_superuser')='on' AND inet_server_addr()='127.0.0.1'::inet AS disposable,
      to_regprocedure('venture_cmd.publish_lesson_revision(uuid,uuid,uuid,integer,integer,uuid)') IS NOT NULL AS migrated`);
    assert.ok(state.disposable && state.migrated, 'A migrated loopback-only disposable database is required');
    await client.query('BEGIN');
    await client.query("INSERT INTO venture_data.people(person_id,auth_subject,active,eligible_until) VALUES($1,$2,true,now()+interval '1 day'),($3,$4,true,now()+interval '1 day')", [author, subject, student, studentSubject]);
    await client.query('INSERT INTO venture_data.organizations(org_id,active,approval_state) VALUES($1,true,\'approved\')', [org]);
    await client.query('INSERT INTO venture_data.org_members(org_id,person_id,active,can_author) VALUES($1,$2,true,true)', [org, author]);
    await client.query("INSERT INTO venture_data.courses(org_id,course_id,title) VALUES($1,$2,'Revision race course')", [org, course]);
    await client.query('INSERT INTO venture_data.course_staff(org_id,course_id,person_id) VALUES($1,$2,$3)', [org, course, author]);
    await client.query('INSERT INTO venture_data.enrollments(org_id,course_id,person_id,active) VALUES($1,$2,$3,true)', [org, course, student]);
    await client.query("INSERT INTO venture_data.course_lessons(org_id,course_id,lesson_id,title,content) VALUES($1,$2,$3,'Original','Original content')", [org, course, lesson]);
    await client.query('COMMIT');
    seeded = true;
  } catch (error) { await client.query('ROLLBACK').catch(() => {}); throw error; }
  finally { client.release(); }
});

after(async () => {
  try {
    if (seeded) {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        await client.query('DELETE FROM venture_audit.lesson_revision_progress_events WHERE org_id=$1', [org]);
        await client.query('DELETE FROM venture_data.lesson_revision_progress WHERE org_id=$1', [org]);
        await client.query('DELETE FROM venture_audit.lesson_events WHERE org_id=$1', [org]);
        await client.query('DELETE FROM venture_data.lesson_progress WHERE org_id=$1', [org]);
        await client.query('DELETE FROM venture_audit.lesson_revision_events WHERE org_id=$1', [org]);
        await client.query('DELETE FROM venture_data.lesson_published_revisions WHERE org_id=$1', [org]);
        await client.query('DELETE FROM venture_data.lesson_revision_drafts WHERE org_id=$1', [org]);
        await client.query('DELETE FROM venture_data.course_lessons WHERE org_id=$1', [org]);
        await client.query('DELETE FROM venture_data.course_staff WHERE org_id=$1', [org]);
        await client.query('DELETE FROM venture_data.enrollments WHERE org_id=$1', [org]);
        await client.query('DELETE FROM venture_data.org_members WHERE org_id=$1', [org]);
        await client.query('DELETE FROM venture_data.courses WHERE org_id=$1', [org]);
        await client.query('DELETE FROM venture_data.organizations WHERE org_id=$1', [org]);
        await client.query('DELETE FROM venture_data.people WHERE person_id IN ($1,$2)', [author, student]);
        await client.query('COMMIT');
      } catch (error) { await client.query('ROLLBACK').catch(() => {}); throw error; }
      finally { client.release(); }
    }
  } finally { await pool.end(); }
});

test('competing initial saves produce one draft and one conflict', async () => {
  const first = await gateway(), second = await gateway();
  try {
    const results = await Promise.allSettled([save(first, 1, 0, 'First', 'First draft'), save(second, 1, 0, 'Second', 'Second draft')]);
    assert.equal(results.filter(item => item.status === 'fulfilled').length, 1);
    assert.equal(results.filter(item => item.status === 'rejected' && item.reason.code === '55000').length, 1);
    const { rows: [draft] } = await pool.query('SELECT draft_version,title FROM venture_data.lesson_revision_drafts WHERE org_id=$1 AND lesson_id=$2', [org, lesson]);
    assert.equal(draft.draft_version, 1);
    assert.ok(['First', 'Second'].includes(draft.title));
  } finally { await Promise.all([releaseGateway(first), releaseGateway(second)]); }
});

test('publication waits for a save and rejects the stale draft revision', async () => {
  const writer = await gateway(), publisher = await gateway(), observer = await pool.connect();
  try {
    const { rows: [backend] } = await publisher.query('SELECT pg_backend_pid() AS pid');
    await writer.query('BEGIN');
    await save(writer, 1, 1, 'Latest', 'Latest draft');
    const pending = publish(publisher, 1, 1, randomUUID());
    void pending.catch(() => {});
    await waitForBlock(observer, backend.pid);
    await writer.query('COMMIT');
    await assert.rejects(pending, { code: '55000' });
    const { rows: [draft] } = await observer.query('SELECT draft_version,content FROM venture_data.lesson_revision_drafts WHERE org_id=$1 AND lesson_id=$2', [org, lesson]);
    assert.equal(draft.draft_version, 2);
    assert.equal(draft.content, 'Latest draft');
  } finally {
    await writer.query('ROLLBACK').catch(() => {});
    await Promise.all([releaseGateway(writer), releaseGateway(publisher)]); observer.release();
  }
});

test('concurrent publication retries append one immutable version', async () => {
  const first = await gateway(), second = await gateway(), request = randomUUID();
  try {
    const results = await Promise.all([publish(first, 1, 2, request), publish(second, 1, 2, request)]);
    assert.deepEqual(results.map(result => result.rows[0].result), [2, 2]);
    const { rows: [counts] } = await pool.query(`SELECT
      (SELECT count(*)::int FROM venture_data.lesson_published_revisions WHERE org_id=$1 AND lesson_id=$2) AS versions,
      (SELECT count(*)::int FROM venture_audit.lesson_revision_events WHERE org_id=$1 AND lesson_id=$2) AS events`, [org, lesson]);
    assert.equal(counts.versions, 1);
    assert.equal(counts.events, 1);
  } finally { await Promise.all([releaseGateway(first), releaseGateway(second)]); }
});

test('publication waits for and observes author revocation', async () => {
  const owner = await pool.connect(), caller = await gateway();
  try {
    await save(caller, 2, 3, 'Next', 'Next draft');
    const { rows: [backend] } = await caller.query('SELECT pg_backend_pid() AS pid');
    await owner.query('BEGIN');
    await owner.query('UPDATE venture_data.org_members SET can_author=false WHERE org_id=$1 AND person_id=$2', [org, author]);
    const pending = publish(caller, 2, 4, randomUUID());
    void pending.catch(() => {});
    await waitForBlock(owner, backend.pid);
    await owner.query('COMMIT');
    await assert.rejects(pending, { code: '42501' });
    const { rows: [versions] } = await owner.query('SELECT count(*)::int AS count FROM venture_data.lesson_published_revisions WHERE org_id=$1 AND lesson_id=$2', [org, lesson]);
    assert.equal(versions.count, 1);
  } finally {
    await owner.query('ROLLBACK').catch(() => {});
    await owner.query('UPDATE venture_data.org_members SET can_author=true WHERE org_id=$1 AND person_id=$2', [org, author]);
    owner.release(); await releaseGateway(caller);
  }
});

test('completion waits for publication and rejects the stale version', async () => {
  const publisher = await gateway(), learner = await gateway(), observer = await pool.connect();
  try {
    const { rows: [backend] } = await learner.query('SELECT pg_backend_pid() AS pid');
    await publisher.query('BEGIN');
    await publish(publisher, 2, 4, randomUUID());
    const pending = learner.query('SELECT venture_cmd.complete_lesson_revision($1,$2,$3,$4)', [studentSubject, org, lesson, 2]);
    void pending.catch(() => {});
    await waitForBlock(observer, backend.pid);
    await publisher.query('COMMIT');
    await assert.rejects(pending, { code: '55000' });
    const { rows: [count] } = await observer.query('SELECT count(*)::int AS count FROM venture_data.lesson_revision_progress WHERE org_id=$1 AND lesson_id=$2', [org, lesson]);
    assert.equal(count.count, 0);
  } finally {
    await publisher.query('ROLLBACK').catch(() => {});
    await Promise.all([releaseGateway(publisher), releaseGateway(learner)]); observer.release();
  }
});

test('publication after an older completion leaves the new version unmarked', async () => {
  const publisher = await gateway(), learner = await gateway(), observer = await pool.connect();
  try {
    await save(publisher, 3, 5, 'Fourth', 'Fourth content');
    const { rows: [backend] } = await publisher.query('SELECT pg_backend_pid() AS pid');
    await learner.query('BEGIN');
    await learner.query('SELECT venture_cmd.complete_lesson_revision($1,$2,$3,$4)', [studentSubject, org, lesson, 3]);
    const pending = publish(publisher, 3, 6, randomUUID());
    void pending.catch(() => {});
    await waitForBlock(observer, backend.pid);
    await learner.query('COMMIT');
    const result = await pending;
    assert.equal(result.rows[0].result, 4);
    const { rows: [state] } = await observer.query('SELECT venture_cmd.student_course_lessons_v2($1,$2,$3) AS lessons', [studentSubject, org, course]);
    assert.equal(state.lessons[0].version, 4);
    assert.equal(state.lessons[0].completed, false);
    const { rows: [prior] } = await observer.query('SELECT count(*)::int AS count FROM venture_data.lesson_revision_progress WHERE org_id=$1 AND lesson_id=$2 AND version=3', [org, lesson]);
    assert.equal(prior.count, 1);
  } finally {
    await learner.query('ROLLBACK').catch(() => {});
    await Promise.all([releaseGateway(publisher), releaseGateway(learner)]); observer.release();
  }
});

test('versioned completion waits for and observes enrollment revocation', async () => {
  const owner = await pool.connect(), learner = await gateway();
  try {
    const { rows: [backend] } = await learner.query('SELECT pg_backend_pid() AS pid');
    await owner.query('BEGIN');
    await owner.query('UPDATE venture_data.enrollments SET active=false WHERE org_id=$1 AND course_id=$2 AND person_id=$3', [org, course, student]);
    const pending = learner.query('SELECT venture_cmd.complete_lesson_revision($1,$2,$3,$4)', [studentSubject, org, lesson, 4]);
    void pending.catch(() => {});
    await waitForBlock(owner, backend.pid);
    await owner.query('COMMIT');
    await assert.rejects(pending, { code: '42501' });
  } finally {
    await owner.query('ROLLBACK').catch(() => {});
    await owner.query('UPDATE venture_data.enrollments SET active=true WHERE org_id=$1 AND course_id=$2 AND person_id=$3', [org, course, student]);
    owner.release(); await releaseGateway(learner);
  }
});

test('history read waits for and observes author revocation', async () => {
  const owner = await pool.connect(), caller = await gateway();
  try {
    const { rows: [backend] } = await caller.query('SELECT pg_backend_pid() AS pid');
    await owner.query('BEGIN');
    await owner.query('UPDATE venture_data.org_members SET can_author=false WHERE org_id=$1 AND person_id=$2', [org, author]);
    const pending = caller.query('SELECT venture_cmd.lesson_revision_history($1,$2,$3)', [subject, org, lesson]);
    void pending.catch(() => {});
    await waitForBlock(owner, backend.pid);
    await owner.query('COMMIT');
    await assert.rejects(pending, { code: '42501' });
  } finally {
    await owner.query('ROLLBACK').catch(() => {});
    await owner.query('UPDATE venture_data.org_members SET can_author=true WHERE org_id=$1 AND person_id=$2', [org, author]);
    owner.release(); await releaseGateway(caller);
  }
});

test('simultaneous lesson moves serialize and the stale move cannot reverse the result', async () => {
  const owner = await pool.connect(), writer = await gateway(), follower = await gateway();
  const otherLesson = randomUUID();
  const args = [subject, org, course, lesson, otherLesson];
  const move = 'SELECT venture_cmd.swap_course_lessons($1,$2,$3,$4,$5) AS result';
  try {
    await owner.query("INSERT INTO venture_data.course_lessons(org_id,course_id,lesson_id,title,content) VALUES($1,$2,$3,'Second','Content')", [org, course, otherLesson]);
    const { rows: [backend] } = await follower.query('SELECT pg_backend_pid() AS pid');
    await writer.query('BEGIN');
    assert.equal((await writer.query(move,args)).rows[0].result[0].lessonId, otherLesson);
    const pending = follower.query(move, args);
    void pending.catch(() => {});
    await waitForBlock(owner, backend.pid);
    await writer.query('COMMIT');
    await assert.rejects(pending, { code: '55000' });
    const { rows: [state] } = await owner.query('SELECT venture_cmd.student_course_lessons_v2($1,$2,$3) AS lessons', [studentSubject, org, course]);
    assert.deepEqual(state.lessons.map(row => row.lessonId), [otherLesson, lesson]);
  } finally {
    await writer.query('ROLLBACK').catch(() => {});
    await Promise.all([releaseGateway(writer), releaseGateway(follower)]);
    owner.release();
  }
});
