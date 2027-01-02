import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { Pool } from 'pg';

const pool = new Pool({ host: '127.0.0.1', port: Number(process.env.VENTURE_TEST_PG_PORT ?? 5432), database: 'venture_test_local',
  user: 'postgres', password: process.env.VENTURE_TEST_PG_PASSWORD, ssl: false, max: 6, connectionTimeoutMillis: 2000, statement_timeout: 5000, query_timeout: 7000 });
const org = randomUUID(), course = randomUUID(), author = randomUUID(), subject = randomUUID();
let lab, seeded = false;
async function gateway() { const client = await pool.connect(); await client.query('SET ROLE venture_gateway'); return client; }
async function release(client) { await client.query('RESET ROLE').then(() => client.release(), () => client.release(true)); }
const state = async client => (await client.query('SELECT venture_cmd.lab_revision_state($1,$2,$3) AS result', [subject, org, lab])).rows[0].result;
const save = async (client, expected, title) => (await client.query('SELECT venture_cmd.save_lab_revision_draft($1,$2,$3,$4,$5) AS result', [subject, org, lab, expected, {title,instructions:'Instructions '+title,language:'python',starterCode:'source',cases:[{label:'Sample',input:'x',expected:'y',visibility:'sample'},{label:'Private',input:'hidden',expected:'private',visibility:'private'}],rubric:[]}])).rows[0].result;
const publish = async (client, expected, request) => (await client.query('SELECT venture_cmd.publish_lab_revision($1,$2,$3,$4,$5) AS result', [subject, org, lab, expected, request])).rows[0].result;
async function waitForBlock(observer, pid) {
  const deadline = Date.now()+3000;
  while (Date.now()<deadline) {
    if ((await observer.query('SELECT cardinality(pg_blocking_pids($1))>0 AS blocked', [pid])).rows[0].blocked) return;
    await delay(25);
  }
  throw new Error('Expected lab revision lock wait was not observed');
}
before(async () => {
  const owner = await pool.connect();
  try {
    const { rows: [check] } = await owner.query("SELECT current_database()='venture_test_local' AND current_setting('is_superuser')='on' AND inet_server_addr()='127.0.0.1'::inet AS safe");
    assert.ok(check.safe, 'Disposable loopback database required');
    await owner.query('BEGIN');
    await owner.query("INSERT INTO venture_data.people(person_id,auth_subject,eligible_until) VALUES($1,$2,now()+interval '1 day')", [author, subject]);
    await owner.query('INSERT INTO venture_data.organizations(org_id,approval_state) VALUES($1,\'approved\')', [org]);
    await owner.query('INSERT INTO venture_data.org_members(org_id,person_id,can_author) VALUES($1,$2,true)', [org, author]);
    await owner.query("INSERT INTO venture_data.courses(org_id,course_id,title) VALUES($1,$2,'Lab revision race')", [org, course]);
    await owner.query('INSERT INTO venture_data.course_staff(org_id,course_id,person_id) VALUES($1,$2,$3)', [org, course, author]);
    lab = (await owner.query("SELECT venture_cmd.create_code_lab($1,$2,$3,'Original lab','Original instructions','python','original-source') AS id", [subject, org, course])).rows[0].id;
    await owner.query('COMMIT'); seeded = true;
  } catch (error) { await owner.query('ROLLBACK'); throw error; } finally { owner.release(); }
});
after(async () => {
  try {
    if (seeded) {
      const owner = await pool.connect();
      try {
        await owner.query('BEGIN');
        for (const table of ['venture_data.lab_published_revisions','venture_data.lab_revision_drafts','venture_data.lab_test_cases','venture_data.lab_starters','venture_data.text_labs','venture_data.course_staff','venture_data.courses','venture_data.org_members','venture_data.organizations']) {
          await owner.query('DELETE FROM '+table+' WHERE org_id=$1', [org]);
        }
        await owner.query('DELETE FROM venture_data.people WHERE person_id=$1', [author]);
        await owner.query('COMMIT');
      } catch (error) { await owner.query('ROLLBACK'); throw error; } finally { owner.release(); }
    }
  } finally { await pool.end(); }
});

test('state waits for an uncommitted first draft and returns a coherent head', async () => {
  const leader = await gateway(), reader = await gateway(), observer = await pool.connect();
  try {
    await leader.query('BEGIN'); await save(leader, 0, 'First concurrent draft');
    const pid = (await reader.query('SELECT pg_backend_pid() AS pid')).rows[0].pid;
    const pending = state(reader); void pending.catch(() => {});
    await waitForBlock(observer, pid); await leader.query('COMMIT');
    const result = await pending;
    assert.equal(result.version, 1); assert.equal(result.draftVersion, 1); assert.equal(result.draft.title, 'First concurrent draft');
  } finally { await leader.query('ROLLBACK'); await Promise.all([release(leader), release(reader)]); observer.release(); }
});
test('different lab draft saves from the same counter have one winner', async () => {
  const first = await gateway(), second = await gateway();
  try {
    const before = await state(first);
    const results = await Promise.allSettled([save(first, before.draftVersion, 'Writer one'), save(second, before.draftVersion, 'Writer two')]);
    assert.equal(results.filter(r => r.status==='fulfilled').length, 1);
    assert.equal(results.filter(r => r.status==='rejected' && r.reason.code==='55000').length, 1);
    assert.equal((await state(first)).draftVersion, before.draftVersion+1);
  } finally { await Promise.all([release(first),release(second)]); }
});
test('same lab publication request concurrently returns one immutable edition', async () => {
  const first = await gateway(), second = await gateway();
  try {
    const before = await state(first), expected = await save(first, before.draftVersion, 'Same request');
    const request = randomUUID(), results = await Promise.all([publish(first, expected, request), publish(second, expected, request)]);
    assert.deepEqual(results[0],results[1]); assert.equal(results[0].version,before.version+1);
    assert.equal((await state(first)).draftVersion,expected+1);
  } finally { await Promise.all([release(first),release(second)]); }
});
test('different publication requests cannot consume the same lab draft twice', async () => {
  const first = await gateway(), second = await gateway();
  try {
    const before = await state(first), expected = await save(first, before.draftVersion, 'Different requests');
    const results = await Promise.allSettled([publish(first,expected,randomUUID()),publish(second,expected,randomUUID())]);
    assert.equal(results.filter(r=>r.status==='fulfilled').length,1);
    assert.equal(results.filter(r=>r.status==='rejected' && r.reason.code==='55000').length,1);
    assert.equal((await state(first)).version,before.version+1);
  } finally { await Promise.all([release(first),release(second)]); }
});
test('lab revision save waits for and observes author permission revocation', async () => {
  const writer = await gateway(), owner = await pool.connect();
  try {
    const before = await state(writer), pid = (await writer.query('SELECT pg_backend_pid() AS pid')).rows[0].pid;
    await owner.query('BEGIN'); await owner.query('UPDATE venture_data.org_members SET can_author=false WHERE org_id=$1 AND person_id=$2', [org,author]);
    const pending = assert.rejects(save(writer,before.draftVersion,'Revoked writer'),{code:'42501'}); void pending.catch(()=>{});
    await waitForBlock(owner,pid); await owner.query('COMMIT'); await pending;
  } finally {
    await owner.query('ROLLBACK'); await owner.query('UPDATE venture_data.org_members SET can_author=true WHERE org_id=$1 AND person_id=$2',[org,author]);
    await release(writer); owner.release();
  }
});
