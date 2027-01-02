import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { Pool } from 'pg';

const pool = new Pool({ host: '127.0.0.1', port: Number(process.env.VENTURE_TEST_PG_PORT ?? 5432),
  database: 'venture_test_local', user: 'postgres', password: process.env.VENTURE_TEST_PG_PASSWORD,
  ssl: false, max: 6, connectionTimeoutMillis: 2000, statement_timeout: 5000, query_timeout: 7000 });
const [org, course, author, subject] = Array.from({ length: 4 }, () => randomUUID());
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
  throw new Error('Expected publication lock wait was not observed');
}
const create = client => client.query('SELECT venture_cmd.create_code_lab($1,$2,$3,$4,$5,$6,$7) AS lab',
  [subject, org, course, 'Starter race lab', 'Synthetic instructions', 'python', 'print("starter")']);
const createWithCases = client => client.query('SELECT venture_cmd.create_code_lab_with_cases($1,$2,$3,$4,$5,$6,$7,$8::jsonb) AS lab',
  [subject, org, course, 'Case race lab', 'Synthetic instructions', 'python', 'pass', JSON.stringify([
    { label: 'Example', input: 'a', expected: 'b', visibility: 'sample' },
    { label: 'Private', input: 'c', expected: 'd', visibility: 'private' },
  ])]);

before(async () => {
  const client = await pool.connect();
  try {
    const { rows: [state] } = await client.query(`SELECT current_database()='venture_test_local' AND current_setting('is_superuser')='on'
      AND inet_server_addr()='127.0.0.1'::inet AS disposable,
      to_regprocedure('venture_cmd.create_code_lab(uuid,uuid,uuid,text,text,text,text)') IS NOT NULL AS migrated`);
    assert.ok(state.disposable && state.migrated, 'A migrated loopback-only disposable database is required');
    await client.query('BEGIN');
    await client.query("INSERT INTO venture_data.people(person_id,auth_subject,active,eligible_until) VALUES($1,$2,true,now()+interval '1 day')", [author, subject]);
    await client.query('INSERT INTO venture_data.organizations(org_id,active,approval_state) VALUES($1,true,\'approved\')', [org]);
    await client.query('INSERT INTO venture_data.org_members(org_id,person_id,active,can_author) VALUES($1,$2,true,true)', [org, author]);
    await client.query("INSERT INTO venture_data.courses(org_id,course_id,title) VALUES($1,$2,'Starter race course')", [org, course]);
    await client.query('INSERT INTO venture_data.course_staff(org_id,course_id,person_id) VALUES($1,$2,$3)', [org, course, author]);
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
        await client.query('DELETE FROM venture_data.lab_test_cases WHERE org_id=$1', [org]);
        await client.query('DELETE FROM venture_data.lab_starters WHERE org_id=$1', [org]);
        await client.query('DELETE FROM venture_data.text_labs WHERE org_id=$1', [org]);
        await client.query('DELETE FROM venture_data.course_staff WHERE org_id=$1', [org]);
        await client.query('DELETE FROM venture_data.org_members WHERE org_id=$1', [org]);
        await client.query('DELETE FROM venture_data.courses WHERE org_id=$1', [org]);
        await client.query('DELETE FROM venture_data.organizations WHERE org_id=$1', [org]);
        await client.query('DELETE FROM venture_data.people WHERE person_id=$1', [author]);
        await client.query('COMMIT');
      } catch (error) { await client.query('ROLLBACK').catch(() => {}); throw error; }
      finally { client.release(); }
    }
  } finally { await pool.end(); }
});

test('starter publication waits for and observes author revocation', async () => {
  const owner = await pool.connect(), caller = await gateway();
  try {
    const { rows: [backend] } = await caller.query('SELECT pg_backend_pid() AS pid');
    await owner.query('BEGIN');
    await owner.query('UPDATE venture_data.org_members SET can_author=false WHERE org_id=$1 AND person_id=$2', [org, author]);
    const pending = create(caller); void pending.catch(() => {});
    await waitForBlock(owner, backend.pid);
    await owner.query('COMMIT');
    await assert.rejects(pending, { code: '42501' });
    const { rows: [counts] } = await owner.query(`SELECT (SELECT count(*)::int FROM venture_data.text_labs WHERE org_id=$1) AS labs,
      (SELECT count(*)::int FROM venture_data.lab_starters WHERE org_id=$1) AS starters`, [org]);
    assert.deepEqual(counts, { labs: 0, starters: 0 });
  } finally {
    await owner.query('ROLLBACK').catch(() => {});
    await owner.query('UPDATE venture_data.org_members SET can_author=true WHERE org_id=$1 AND person_id=$2', [org, author]);
    owner.release(); await releaseGateway(caller);
  }
});

test('author revocation waits until the lab and starter commit together', async () => {
  const owner = await pool.connect(), caller = await gateway(), observer = await pool.connect();
  try {
    const { rows: [backend] } = await owner.query('SELECT pg_backend_pid() AS pid');
    await caller.query('BEGIN');
    const { rows: [published] } = await create(caller);
    const pending = owner.query('UPDATE venture_data.org_members SET can_author=false WHERE org_id=$1 AND person_id=$2', [org, author]);
    void pending.catch(() => {});
    await waitForBlock(observer, backend.pid);
    await caller.query('COMMIT'); await pending;
    const { rows: [counts] } = await observer.query(`SELECT (SELECT count(*)::int FROM venture_data.text_labs WHERE org_id=$1 AND lab_id=$2) AS labs,
      (SELECT count(*)::int FROM venture_data.lab_starters WHERE org_id=$1 AND lab_id=$2) AS starters`, [org, published.lab]);
    assert.deepEqual(counts, { labs: 1, starters: 1 });
  } finally {
    await caller.query('ROLLBACK').catch(() => {});
    await owner.query('UPDATE venture_data.org_members SET can_author=true WHERE org_id=$1 AND person_id=$2', [org, author]);
    owner.release(); observer.release(); await releaseGateway(caller);
  }
});

test('case-bearing publication waits for and observes author revocation', async () => {
  const owner = await pool.connect(), caller = await gateway();
  try {
    const { rows: [backend] } = await caller.query('SELECT pg_backend_pid() AS pid');
    await owner.query('BEGIN');
    await owner.query('UPDATE venture_data.org_members SET can_author=false WHERE org_id=$1 AND person_id=$2', [org, author]);
    const pending = createWithCases(caller); void pending.catch(() => {});
    await waitForBlock(owner, backend.pid);
    await owner.query('COMMIT');
    await assert.rejects(pending, { code: '42501' });
    const { rows: [counts] } = await owner.query(`SELECT (SELECT count(*)::int FROM venture_data.text_labs WHERE org_id=$1 AND title='Case race lab') AS labs,
      (SELECT count(*)::int FROM venture_data.lab_test_cases WHERE org_id=$1) AS cases`, [org]);
    assert.deepEqual(counts, { labs: 0, cases: 0 });
  } finally {
    await owner.query('ROLLBACK').catch(() => {});
    await owner.query('UPDATE venture_data.org_members SET can_author=true WHERE org_id=$1 AND person_id=$2', [org, author]);
    owner.release(); await releaseGateway(caller);
  }
});

test('author revocation waits until the lab, starter and cases commit together', async () => {
  const owner = await pool.connect(), caller = await gateway(), observer = await pool.connect();
  try {
    const { rows: [backend] } = await owner.query('SELECT pg_backend_pid() AS pid');
    await caller.query('BEGIN');
    const { rows: [published] } = await createWithCases(caller);
    const pending = owner.query('UPDATE venture_data.org_members SET can_author=false WHERE org_id=$1 AND person_id=$2', [org, author]);
    void pending.catch(() => {});
    await waitForBlock(observer, backend.pid);
    await caller.query('COMMIT'); await pending;
    const { rows: [counts] } = await observer.query(`SELECT (SELECT count(*)::int FROM venture_data.text_labs WHERE org_id=$1 AND lab_id=$2) AS labs,
      (SELECT count(*)::int FROM venture_data.lab_starters WHERE org_id=$1 AND lab_id=$2) AS starters,
      (SELECT count(*)::int FROM venture_data.lab_test_cases WHERE org_id=$1 AND lab_id=$2) AS cases`, [org, published.lab]);
    assert.deepEqual(counts, { labs: 1, starters: 1, cases: 2 });
  } finally {
    await caller.query('ROLLBACK').catch(() => {});
    await owner.query('UPDATE venture_data.org_members SET can_author=true WHERE org_id=$1 AND person_id=$2', [org, author]);
    owner.release(); observer.release(); await releaseGateway(caller);
  }
});
