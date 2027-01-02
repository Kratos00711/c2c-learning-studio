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
const [orgAccepted, orgPending, courseAccepted, coursePending, lessonAccepted, lessonPending,
  admin, adminSubject, learner, learnerSubject] = Array.from({ length: 10 }, () => randomUUID());
let seeded = false;

async function gateway() {
  const client = await pool.connect();
  try { await client.query('SET ROLE venture_gateway'); return client; }
  catch (error) { client.release(true); throw error; }
}
async function releaseGateway(client) {
  await client.query('RESET ROLE').then(() => client.release(), () => client.release(true));
}
async function waitForBlock(observer, pid) {
  const end = Date.now() + 3000;
  while (Date.now() < end) {
    const { rows: [row] } = await observer.query('SELECT cardinality(pg_blocking_pids($1))>0 AS blocked', [pid]);
    if (row.blocked) return;
    await delay(25);
  }
  throw new Error('Expected approval row-lock wait was not observed');
}

before(async () => {
  const owner = await pool.connect();
  try {
    const { rows: [state] } = await owner.query(`SELECT current_database()='venture_test_local'
      AND current_setting('is_superuser')='on' AND inet_server_addr()='127.0.0.1'::inet AS disposable,
      to_regprocedure('venture_cmd.admin_set_organisation_approval(uuid,uuid,text,uuid,text)') IS NOT NULL AS admin_migration,
      to_regprocedure('venture_cmd.require_approved_org(uuid)') IS NOT NULL AS approval_core,
      to_regprocedure('venture_cmd.complete_lesson(uuid,uuid,uuid)') IS NOT NULL AS tenant_command`);
    assert.ok(state.disposable && state.admin_migration && state.approval_core && state.tenant_command,
      `A migrated loopback-only disposable database is required: ${JSON.stringify(state)}`);
    await owner.query('BEGIN');
    await owner.query(`INSERT INTO venture_data.people(person_id,auth_subject,active,eligible_until)
      VALUES ($1,$2,true,now()+interval '1 day'),($3,$4,true,now()+interval '1 day')`,
      [admin,adminSubject,learner,learnerSubject]);
    await owner.query('INSERT INTO venture_data.platform_admins(person_id,active) VALUES ($1,true)',[admin]);
    await owner.query(`INSERT INTO venture_data.organizations(org_id,active,approval_state)
      VALUES ($1,true,'approved'),($2,true,'approved')`,[orgAccepted,orgPending]);
    await owner.query(`INSERT INTO venture_data.courses(org_id,course_id,title)
      VALUES ($1,$2,'Approval accepted action'),($3,$4,'Approval pending action')`,
      [orgAccepted,courseAccepted,orgPending,coursePending]);
    await owner.query(`INSERT INTO venture_data.course_lessons(org_id,course_id,lesson_id,title,content)
      VALUES ($1,$2,$3,'Accepted action','Fixture'),($4,$5,$6,'Pending action','Fixture')`,
      [orgAccepted,courseAccepted,lessonAccepted,orgPending,coursePending,lessonPending]);
    await owner.query(`INSERT INTO venture_data.enrollments(org_id,course_id,person_id,active)
      VALUES ($1,$2,$3,true),($4,$5,$3,true)`,[orgAccepted,courseAccepted,learner,orgPending,coursePending]);
    await owner.query('COMMIT');
    seeded = true;
  } catch (error) { await owner.query('ROLLBACK').catch(() => {}); throw error; }
  finally { owner.release(); }
});

after(async () => {
  try {
    if (seeded) {
      const owner = await pool.connect();
      try {
        await owner.query('BEGIN');
        const orgs=[orgAccepted,orgPending];
        await owner.query('DELETE FROM venture_audit.organisation_approval_events WHERE org_id=ANY($1::uuid[])',[orgs]);
        await owner.query('DELETE FROM venture_audit.lesson_events WHERE org_id=ANY($1::uuid[])',[orgs]);
        await owner.query('DELETE FROM venture_data.lesson_progress WHERE org_id=ANY($1::uuid[])',[orgs]);
        await owner.query('DELETE FROM venture_data.enrollments WHERE org_id=ANY($1::uuid[])',[orgs]);
        await owner.query('DELETE FROM venture_data.course_lessons WHERE org_id=ANY($1::uuid[])',[orgs]);
        await owner.query('DELETE FROM venture_data.courses WHERE org_id=ANY($1::uuid[])',[orgs]);
        await owner.query('DELETE FROM venture_data.organizations WHERE org_id=ANY($1::uuid[])',[orgs]);
        await owner.query('DELETE FROM venture_data.platform_admins WHERE person_id=$1',[admin]);
        await owner.query('DELETE FROM venture_data.people WHERE person_id=ANY($1::uuid[])',[[admin,learner]]);
        await owner.query('COMMIT');
      } catch (error) { await owner.query('ROLLBACK').catch(() => {}); throw error; }
      finally { owner.release(); }
    }
  } finally { await pool.end(); }
});

test('tenant action holding approval share lock completes before pending decision commits', async () => {
  const studentClient=await gateway(), adminClient=await gateway(), observer=await pool.connect();
  try {
    await studentClient.query('BEGIN');
    const completed=await studentClient.query('SELECT venture_cmd.complete_lesson($1,$2,$3) AS result',
      [learnerSubject,orgAccepted,lessonAccepted]);
    assert.equal(completed.rows[0].result,'completed');
    const { rows: [backend] }=await adminClient.query('SELECT pg_backend_pid() AS pid');
    await adminClient.query('BEGIN');
    const decision=adminClient.query(`SELECT venture_cmd.admin_set_organisation_approval($1,$2,'pending',$3,$4) AS result`,
      [adminSubject,orgAccepted,randomUUID(),'Pending while lesson action is active']);
    void decision.catch(()=>{});
    await waitForBlock(observer,backend.pid);
    await studentClient.query('COMMIT');
    const decided=(await decision).rows[0].result;
    assert.equal(decided.state,'pending');
    assert.equal(decided.changed,true);
    await adminClient.query('COMMIT');
    const { rows: [progress] }=await observer.query('SELECT count(*)::int AS count FROM venture_data.lesson_progress WHERE org_id=$1 AND lesson_id=$2',[orgAccepted,lessonAccepted]);
    assert.equal(progress.count,1,'accepted action commits before the pending decision');
  } finally {
    await Promise.all([studentClient.query('ROLLBACK').catch(()=>{}),adminClient.query('ROLLBACK').catch(()=>{})]);
    await Promise.all([releaseGateway(studentClient),releaseGateway(adminClient)]); observer.release();
  }
});

test('tenant action waits for pending decision and is denied after it commits', async () => {
  const adminClient=await gateway(), studentClient=await gateway(), observer=await pool.connect();
  try {
    const { rows: [backend] }=await studentClient.query('SELECT pg_backend_pid() AS pid');
    await adminClient.query('BEGIN');
    const decision=await adminClient.query(`SELECT venture_cmd.admin_set_organisation_approval($1,$2,'pending',$3,$4) AS result`,
      [adminSubject,orgPending,randomUUID(),'Stop new actions']);
    assert.equal(decision.rows[0].result.state,'pending');
    const pending=studentClient.query('SELECT venture_cmd.complete_lesson($1,$2,$3) AS result',
      [learnerSubject,orgPending,lessonPending]);
    void pending.catch(()=>{});
    await waitForBlock(observer,backend.pid);
    await adminClient.query('COMMIT');
    await assert.rejects(pending,{code:'42501'});
    const { rows: [progress] }=await observer.query('SELECT count(*)::int AS count FROM venture_data.lesson_progress WHERE org_id=$1 AND lesson_id=$2',[orgPending,lessonPending]);
    assert.equal(progress.count,0,'waiting action cannot commit after approval is revoked');
  } finally {
    await adminClient.query('ROLLBACK').catch(()=>{});
    await Promise.all([releaseGateway(adminClient),releaseGateway(studentClient)]); observer.release();
  }
});
