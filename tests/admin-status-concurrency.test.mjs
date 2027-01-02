import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { Pool } from 'pg';

const pool = new Pool({
  host: '127.0.0.1', port: Number(process.env.VENTURE_TEST_PG_PORT ?? 5432), database: 'venture_test_local', user: 'postgres',
  password: process.env.VENTURE_TEST_PG_PASSWORD, ssl: false, max: 8, connectionTimeoutMillis: 2000,
  statement_timeout: 5000, query_timeout: 7000,
});
const [org, course, lesson, admin, adminSubject, student, studentSubject, target, targetSubject] = Array.from({ length: 9 }, () => randomUUID());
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
  throw new Error('Expected lock wait was not observed');
}

before(async () => {
  const client = await pool.connect();
  try {
    const { rows: [state] } = await client.query(`SELECT current_database()='venture_test_local'
      AND current_setting('is_superuser')='on' AND inet_server_addr()='127.0.0.1'::inet AS disposable,
      to_regprocedure('venture_cmd.admin_set_organisation_status(uuid,uuid,boolean,uuid,text)') IS NOT NULL AS migrated`);
    assert.ok(state.disposable && state.migrated, 'A migrated loopback-only disposable database is required');
    await client.query('BEGIN');
    await client.query("INSERT INTO venture_data.people(person_id,auth_subject,active,eligible_until) VALUES($1,$2,true,now()+interval '1 day'),($3,$4,true,now()+interval '1 day')", [admin, adminSubject, student, studentSubject]);
    await client.query("INSERT INTO venture_data.people(person_id,auth_subject,active,eligible_until) VALUES($1,$2,true,now()+interval '1 day')", [target, targetSubject]);
    await client.query('INSERT INTO venture_data.platform_admins(person_id,active) VALUES($1,true),($2,true)', [admin, target]);
    await client.query('INSERT INTO venture_data.organizations(org_id,active,approval_state) VALUES($1,true,\'approved\')', [org]);
    await client.query("INSERT INTO venture_data.courses(org_id,course_id,title) VALUES($1,$2,'Concurrency course')", [org, course]);
    await client.query('INSERT INTO venture_data.enrollments(org_id,course_id,person_id,active) VALUES($1,$2,$3,true)', [org, course, student]);
    await client.query("INSERT INTO venture_data.course_lessons(org_id,course_id,lesson_id,title,content) VALUES($1,$2,$3,'Concurrency lesson','Fixture')", [org, course, lesson]);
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
        await client.query('DELETE FROM venture_audit.organisation_status_events WHERE org_id=$1', [org]);
        await client.query('DELETE FROM venture_audit.person_access_events WHERE target_person=$1 OR actor=$1', [target]);
        await client.query('DELETE FROM venture_audit.lesson_events WHERE org_id=$1', [org]);
        await client.query('DELETE FROM venture_data.lesson_progress WHERE org_id=$1', [org]);
        await client.query('DELETE FROM venture_data.course_lessons WHERE org_id=$1', [org]);
        await client.query('DELETE FROM venture_data.enrollments WHERE org_id=$1', [org]);
        await client.query('DELETE FROM venture_data.courses WHERE org_id=$1', [org]);
        await client.query('DELETE FROM venture_data.organizations WHERE org_id=$1', [org]);
        await client.query('DELETE FROM venture_data.platform_admins WHERE person_id=ANY($1::uuid[])', [[admin, target]]);
        await client.query('DELETE FROM venture_data.people WHERE person_id=ANY($1::uuid[])', [[admin, student, target]]);
        await client.query('COMMIT');
      } catch (error) { await client.query('ROLLBACK').catch(() => {}); throw error; }
      finally { client.release(); }
    }
  } finally { await pool.end(); }
});

test('concurrent identical account revocations disable both access roles and write one audit row', async () => {
  const first = await gateway(), second = await gateway(), request = randomUUID();
  try {
    const sql = 'SELECT venture_cmd.admin_revoke_person_access($1,$2,$3,$4) AS result';
    const args = [adminSubject, target, request, 'Concurrent synthetic revocation'];
    const results = await Promise.all([first.query(sql, args), second.query(sql, args)]);
    assert.deepEqual(results.map(result => result.rows[0].result.replayed).sort(), [false, true]);
    const { rows: [state] } = await pool.query(`SELECT p.active, a.active AS admin_active,
      (SELECT count(*)::int FROM venture_audit.person_access_events WHERE request_id=$2) AS audit_count
      FROM venture_data.people p JOIN venture_data.platform_admins a USING(person_id) WHERE p.person_id=$1`, [target, request]);
    assert.deepEqual(state, { active: false, admin_active: false, audit_count: 1 });
  } finally { await Promise.all([releaseGateway(first), releaseGateway(second)]); }
});

test('status change waits for and observes admin revocation', async () => {
  const owner = await pool.connect(), caller = await gateway();
  try {
    const { rows: [backend] } = await caller.query('SELECT pg_backend_pid() AS pid');
    await owner.query('BEGIN');
    await owner.query('UPDATE venture_data.platform_admins SET active=false WHERE person_id=$1', [admin]);
    const pending = caller.query('SELECT venture_cmd.admin_set_organisation_status($1,$2,false,$3,$4)', [adminSubject, org, randomUUID(), 'Revocation race']);
    void pending.catch(() => {});
    await waitForBlock(owner, backend.pid);
    await owner.query('COMMIT');
    await assert.rejects(pending, { code: '42501' });
    const { rows: [state] } = await owner.query('SELECT active FROM venture_data.organizations WHERE org_id=$1', [org]);
    assert.equal(state.active, true);
  } finally {
    await owner.query('ROLLBACK').catch(() => {});
    await owner.query('UPDATE venture_data.platform_admins SET active=true WHERE person_id=$1', [admin]);
    owner.release(); await releaseGateway(caller);
  }
});

test('concurrent identical status requests produce one audit event', async () => {
  const first = await gateway(), second = await gateway(), request = randomUUID();
  try {
    const sql = 'SELECT venture_cmd.admin_set_organisation_status($1,$2,false,$3,$4) AS result';
    const args = [adminSubject, org, request, 'Concurrent request'];
    const results = await Promise.all([first.query(sql, args), second.query(sql, args)]);
    assert.deepEqual(results.map(result => result.rows[0].result.replayed).sort(), [false, true]);
    const { rows: [audit] } = await pool.query('SELECT count(*)::int AS count FROM venture_audit.organisation_status_events WHERE request_id=$1', [request]);
    assert.equal(audit.count, 1);
  } finally {
    await Promise.all([releaseGateway(first), releaseGateway(second)]);
    await pool.query('UPDATE venture_data.organizations SET active=true WHERE org_id=$1', [org]);
  }
});

test('lesson completion waits for and observes organisation suspension', async () => {
  const adminClient = await gateway(), studentClient = await gateway(), observer = await pool.connect();
  try {
    const { rows: [backend] } = await studentClient.query('SELECT pg_backend_pid() AS pid');
    await adminClient.query('BEGIN');
    await adminClient.query('SELECT venture_cmd.admin_set_organisation_status($1,$2,false,$3,$4)', [adminSubject, org, randomUUID(), 'Suspend during completion']);
    const pending = studentClient.query('SELECT venture_cmd.complete_lesson($1,$2,$3)', [studentSubject, org, lesson]);
    void pending.catch(() => {});
    await waitForBlock(observer, backend.pid);
    await adminClient.query('COMMIT');
    await assert.rejects(pending, { code: '42501' });
    const { rows: [progress] } = await observer.query('SELECT count(*)::int AS count FROM venture_data.lesson_progress WHERE org_id=$1 AND lesson_id=$2', [org, lesson]);
    assert.equal(progress.count, 0);
  } finally {
    await adminClient.query('ROLLBACK').catch(() => {});
    await Promise.all([releaseGateway(adminClient), releaseGateway(studentClient)]); observer.release();
  }
});
