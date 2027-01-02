import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { Pool } from 'pg';

const pool = new Pool({ host: '127.0.0.1', port: Number(process.env.VENTURE_TEST_PG_PORT ?? 5432), database: 'venture_test_local',
  user: 'postgres', password: process.env.VENTURE_TEST_PG_PASSWORD, ssl: false, max: 6, connectionTimeoutMillis: 2000, statement_timeout: 5000, query_timeout: 7000 });
const org = randomUUID(), course = randomUUID(), author = randomUUID(), subject = randomUUID();
let quiz, seeded = false;
async function gateway() { const client = await pool.connect(); await client.query('SET ROLE venture_gateway'); return client; }
async function release(client) { await client.query('RESET ROLE').then(() => client.release(), () => client.release(true)); }
const state = async client => (await client.query('SELECT venture_cmd.course_completion_policy($1,$2,$3) AS result', [subject, org, course])).rows[0].result;
const publish = async (client, expected, request) => (await client.query('SELECT venture_cmd.publish_completion_policy($1,$2,$3,$4,$5,$6) AS result', [subject, org, course, expected, request, JSON.stringify({quizzes:[{assessmentId:quiz,minimumScore:100}],labs:[]})])).rows[0].result;
async function waitForBlock(observer, pid) {
  const deadline = Date.now()+3000;
  while (Date.now()<deadline) {
    if ((await observer.query('SELECT cardinality(pg_blocking_pids($1))>0 AS blocked', [pid])).rows[0].blocked) return;
    await delay(25);
  }
  throw new Error('Expected completion policy lock wait was not observed');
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
    await owner.query("INSERT INTO venture_data.courses(org_id,course_id,title) VALUES($1,$2,'Completion policy race')", [org, course]);
    await owner.query('INSERT INTO venture_data.course_staff(org_id,course_id,person_id) VALUES($1,$2,$3)', [org, course, author]);
    quiz = (await owner.query("SELECT venture_cmd.create_studio_quiz($1,$2,$3,'Original quiz','Original prompt',ARRAY['A','B'],0) AS id", [subject, org, course])).rows[0].id;
    await owner.query('COMMIT'); seeded = true;
  } catch (error) { await owner.query('ROLLBACK'); throw error; } finally { owner.release(); }
});
after(async () => {
  try {
    if (seeded) {
      const owner = await pool.connect();
      try {
        await owner.query('BEGIN');
        for (const table of ['venture_data.completion_quiz_requirements','venture_data.completion_lab_requirements','venture_data.course_completion_policies','venture_data.quiz_published_revisions','venture_data.quiz_revision_drafts','venture_secret.answer_keys','venture_data.options','venture_data.studio_quizzes','venture_data.questions','venture_data.quizzes','venture_data.course_staff','venture_data.courses','venture_data.org_members','venture_data.organizations']) {
          await owner.query('DELETE FROM '+table+' WHERE org_id=$1', [org]);
        }
        await owner.query('DELETE FROM venture_data.people WHERE person_id=$1', [author]);
        await owner.query('COMMIT');
      } catch (error) { await owner.query('ROLLBACK'); throw error; } finally { owner.release(); }
    }
  } finally { await pool.end(); }
});

test('same policy request concurrently returns exactly one immutable version',async()=>{
 const a=await gateway(),b=await gateway();
 try {
  const request=randomUUID();const results=await Promise.all([publish(a,0,request),publish(b,0,request)]);
  assert.deepEqual(results[0],results[1]);assert.equal(results[0].version,1);
 } finally {await Promise.all([release(a),release(b)]);}
});
test('different policy requests at one expected version have a single winner',async()=>{
 const a=await gateway(),b=await gateway();
 try {
  const head=(await state(a)).version;
  const results=await Promise.allSettled([publish(a,head,randomUUID()),publish(b,head,randomUUID())]);
  assert.equal(results.filter(r=>r.status==='fulfilled').length,1);
  assert.equal(results.filter(r=>r.status==='rejected'&&r.reason.code==='55000').length,1);
  assert.equal((await state(a)).version,head+1);
 } finally {await Promise.all([release(a),release(b)]);}
});
test('author current policy read waits for in-flight publication',async()=>{
 const a=await gateway(),b=await gateway(),observer=await pool.connect();
 try {
  const head=(await state(a)).version;await a.query('BEGIN');await publish(a,head,randomUUID());
  const pid=(await b.query('SELECT pg_backend_pid() AS pid')).rows[0].pid;
  const pending=state(b);void pending.catch(()=>{});await waitForBlock(observer,pid);
  await a.query('COMMIT');assert.equal((await pending).version,head+1);
 } finally {await a.query('ROLLBACK');await Promise.all([release(a),release(b)]);observer.release();}
});
test('policy publication waits for and observes author revocation',async()=>{
 const a=await gateway(),owner=await pool.connect();
 try {
  const head=(await state(a)).version,pid=(await a.query('SELECT pg_backend_pid() AS pid')).rows[0].pid;
  await owner.query('BEGIN');await owner.query('UPDATE venture_data.org_members SET can_author=false WHERE org_id=$1 AND person_id=$2',[org,author]);
  const pending=assert.rejects(publish(a,head,randomUUID()),{code:'42501'});void pending.catch(()=>{});
  await waitForBlock(owner,pid);await owner.query('COMMIT');await pending;
 } finally {
  await owner.query('ROLLBACK');await owner.query('UPDATE venture_data.org_members SET can_author=true WHERE org_id=$1 AND person_id=$2',[org,author]);
  await release(a);owner.release();
 }
});
