import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { Pool } from 'pg';

const pool = new Pool({
  host: '127.0.0.1', port: Number(process.env.VENTURE_TEST_PG_PORT ?? 5432),
  database: 'venture_test_local', user: 'postgres', password: process.env.VENTURE_TEST_PG_PASSWORD,
  ssl: false, max: 6, connectionTimeoutMillis: 2_000, statement_timeout: 5_000, query_timeout: 7_000,
});
const org = randomUUID();
const author = randomUUID();
const authorSubject = randomUUID();
const [targetA, targetB] = [randomUUID(), randomUUID()];
const [targetSubjectA, targetSubjectB] = [randomUUID(), randomUUID()];
let course;
let seeded = false;

before(async () => {
  const client = await pool.connect();
  try {
    const { rows: [state] } = await client.query(`
      SELECT current_database()='venture_test_local' AND current_setting('is_superuser')='on'
        AND inet_server_addr()='127.0.0.1'::inet AS safe,
        obj_description(to_regprocedure('venture_cmd.manage_course_staff(uuid,uuid,uuid,integer,uuid,text,uuid,boolean)'),'pg_proc')
          = 'venture synthetic versioned course staff manager command 20270116000000' AS migrated
    `);
    assert.ok(state.safe && state.migrated, 'A migrated loopback-only disposable database is required');
    await client.query('BEGIN');
    await client.query("INSERT INTO venture_data.organizations(org_id,active,approval_state) VALUES($1,true,'approved')", [org]);
    await client.query(`
      INSERT INTO venture_data.people(person_id,auth_subject,eligible_until)
      VALUES($1,$2,clock_timestamp()+interval '1 day'),($3,$4,clock_timestamp()+interval '1 day'),
        ($5,$6,clock_timestamp()+interval '1 day')
    `, [author, authorSubject, targetA, targetSubjectA, targetB, targetSubjectB]);
    await client.query('INSERT INTO venture_data.org_members(org_id,person_id,active,can_author) VALUES($1,$2,true,true),($1,$3,true,true),($1,$4,true,true)',
      [org, author, targetA, targetB]);
    ({ rows: [{ course_id: course }] } = await client.query('SELECT venture_cmd.create_course($1,$2,$3) AS course_id', [authorSubject, org, 'Course staff race']));
    await client.query('COMMIT');
    seeded = true;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
});

after(async () => {
  if (seeded) {
    await pool.query('DELETE FROM venture_audit.course_staff_events WHERE org_id=$1', [org]);
    await pool.query('DELETE FROM venture_data.course_staff WHERE org_id=$1', [org]);
    await pool.query('DELETE FROM venture_data.courses WHERE org_id=$1', [org]);
    await pool.query('DELETE FROM venture_data.org_members WHERE org_id=$1', [org]);
    await pool.query('DELETE FROM venture_data.people WHERE person_id=ANY($1::uuid[])', [[author, targetA, targetB]]);
    await pool.query('DELETE FROM venture_data.organizations WHERE org_id=$1', [org]);
  }
  await pool.end();
});

test('two managers using the same roster version cannot both add staff', async () => {
  const commands = [
    [targetA, randomUUID()],
    [targetB, randomUUID()],
  ];
  const outcomes = await Promise.allSettled(commands.map(([target, requestId]) => pool.query(
    "SELECT venture_cmd.manage_course_staff($1,$2,$3,1,$4,'add',$5,NULL) AS result",
    [authorSubject, org, course, requestId, target],
  )));
  const successes = outcomes.filter(outcome => outcome.status === 'fulfilled');
  const failures = outcomes.filter(outcome => outcome.status === 'rejected');
  assert.equal(successes.length, 1, 'exactly one add wins the shared expected version');
  assert.equal(failures.length, 1, 'the competing add receives a conflict');
  assert.equal(failures[0].reason.code, '55000');
  const { rows: [state] } = await pool.query(`
    SELECT course.staff_roster_version AS version,
      (SELECT count(*)::int FROM venture_data.course_staff WHERE org_id=$1 AND course_id=$2) AS staff_count,
      (SELECT count(*)::int FROM venture_audit.course_staff_events WHERE org_id=$1 AND course_id=$2) AS event_count
    FROM venture_data.courses course WHERE course.org_id=$1 AND course.course_id=$2
  `, [org, course]);
  assert.deepEqual(state, { version: 2, staff_count: 2, event_count: 1 });
});
