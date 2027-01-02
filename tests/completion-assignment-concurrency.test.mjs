import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { Pool } from 'pg';

const pool = new Pool({ host:'127.0.0.1', port:Number(process.env.VENTURE_TEST_PG_PORT??5432), database:'venture_test_local',
  user:'postgres', password:process.env.VENTURE_TEST_PG_PASSWORD, ssl:false, max:10,
  connectionTimeoutMillis:2000, statement_timeout:5000, query_timeout:7000 });
const org=randomUUID(), author=randomUUID(), learner=randomUUID(), subject=randomUUID(), learnerSubject=randomUUID();
let seeded=false;
async function gateway(){const c=await pool.connect();await c.query('SET ROLE venture_gateway');return c;}
async function release(c){await c.query('RESET ROLE').then(()=>c.release(),()=>c.release(true));}
async function waitForBlock(observer,pid){
 const deadline=Date.now()+3000;
 while(Date.now()<deadline){
  if((await observer.query('SELECT cardinality(pg_blocking_pids($1))>0 AS blocked',[pid])).rows[0].blocked)return;
  await delay(20);
 }
 throw new Error('Expected completion assignment lock wait was not observed');
}
async function context(){
 const course=randomUUID(),c=await pool.connect();
 await c.query('BEGIN');
 try{
  await c.query('INSERT INTO venture_data.organizations(org_id,approval_state) VALUES($1,\'approved\') ON CONFLICT DO NOTHING',[org]);
  await c.query('INSERT INTO venture_data.people(person_id,auth_subject,eligible_until) VALUES($1,$2,clock_timestamp()+interval \'1 day\') ON CONFLICT DO NOTHING',[author,subject]);
  await c.query('INSERT INTO venture_data.people(person_id,auth_subject,eligible_until) VALUES($1,$2,clock_timestamp()+interval \'1 day\') ON CONFLICT DO NOTHING',[learner,learnerSubject]);
  await c.query('INSERT INTO venture_data.org_members(org_id,person_id,can_author) VALUES($1,$2,true) ON CONFLICT DO NOTHING',[org,author]);
  await c.query('INSERT INTO venture_data.courses(org_id,course_id,title) VALUES($1,$2,$3)',[org,course,'Assignment concurrency '+course]);
  await c.query('INSERT INTO venture_data.course_staff(org_id,course_id,person_id,can_grade) VALUES($1,$2,$3,true)',[org,course,author]);
  await c.query('INSERT INTO venture_data.enrollments(org_id,course_id,person_id) VALUES($1,$2,$3)',[org,course,learner]);
  const lab=(await c.query("SELECT venture_cmd.create_text_lab($1,$2,$3,'Assignment policy lab','Instructions') AS id",[subject,org,course])).rows[0].id;
  const publish=async(expected,minimumScore)=>c.query('SELECT venture_cmd.publish_completion_policy($1,$2,$3,$4,$5,$6)',[
    subject,org,course,expected,randomUUID(),JSON.stringify({quizzes:[],labs:[{assessmentId:lab,minimumScore}]})]);
  await publish(0,50);await publish(1,75);
  await c.query('COMMIT');
  return {course,lab,policy1:1,policy2:2};
 }catch(error){await c.query('ROLLBACK');throw error;}finally{c.release();}
}
const assign=(client,course,expected,policy,request=randomUUID())=>client.query(
 'SELECT venture_cmd.assign_enrollment_completion_policy($1,$2,$3,$4,$5,$6,$7) AS result',
 [subject,org,course,learner,expected,policy,request]).then(r=>r.rows[0].result);
const issue=(client,course,policy,assignment)=>client.query(
 'SELECT venture_cmd.issue_completion_record_assigned($1,$2,$3,$4,$5) AS result',[learnerSubject,org,course,policy,assignment]).then(r=>r.rows[0].result);

test('completion assignment concurrency uses a disposable loopback database',async()=>{
 const {rows:[check]}=await pool.query("SELECT current_database()='venture_test_local' AND current_setting('is_superuser')='on' AND inet_server_addr()='127.0.0.1'::inet AS safe");
 assert.ok(check.safe,'Disposable loopback database required');
 seeded=true;
});
after(async()=>{
 try{
  if(seeded){
   const ids=await pool.query("SELECT course_id FROM venture_data.courses WHERE org_id=$1 AND title LIKE 'Assignment concurrency %'",[org]);
   for(const {course_id:course} of ids.rows){
    for(const table of ['venture_data.enrollment_completion_policy_assignments','venture_audit.completion_issue_events','venture_data.course_completion_records','venture_data.completion_quiz_requirements','venture_data.completion_lab_requirements','venture_data.course_completion_policies','venture_data.lab_starters','venture_data.enrollments','venture_data.course_staff','venture_data.text_labs','venture_data.courses']){
     if(table==='venture_audit.completion_issue_events') await pool.query('DELETE FROM '+table+' WHERE org_id=$1 AND record_id IN(SELECT record_id FROM venture_data.course_completion_records WHERE org_id=$1 AND course_id=$2)',[org,course]);
     else await pool.query('DELETE FROM '+table+' WHERE org_id=$1 AND course_id=$2',[org,course]);
    }
   }
   await pool.query('DELETE FROM venture_data.org_members WHERE org_id=$1 AND person_id=$2',[org,author]);
   await pool.query("DELETE FROM venture_data.people WHERE person_id IN($1,$2) AND NOT EXISTS(SELECT FROM venture_data.enrollments e WHERE e.person_id=venture_data.people.person_id)",[author,learner]);
   await pool.query('DELETE FROM venture_data.organizations WHERE org_id=$1 AND NOT EXISTS(SELECT FROM venture_data.courses c WHERE c.org_id=$1)',[org]);
  }
 }finally{await pool.end();}
});

test('same assignment request concurrently returns one idempotent version',async()=>{
 const x=await context(),a=await gateway(),b=await gateway(),request=randomUUID();
 try{
  const results=await Promise.all([assign(a,x.course,0,x.policy1,request),assign(b,x.course,0,x.policy1,request)]);
  assert.deepEqual(results[0],results[1]);assert.equal(results[0].assignmentVersion,1);
  assert.equal((await pool.query('SELECT count(*)::int AS n FROM venture_data.enrollment_completion_policy_assignments WHERE org_id=$1 AND course_id=$2',[org,x.course])).rows[0].n,1);
 }finally{await Promise.all([release(a),release(b)]);}
});

test('same organization request id cannot race across different courses',async()=>{
 const x=await context(),y=await context(),a=await gateway(),b=await gateway(),request=randomUUID();
 try{
  const results=await Promise.allSettled([assign(a,x.course,0,x.policy1,request),assign(b,y.course,0,y.policy2,request)]);
  assert.equal(results.filter(r=>r.status==='fulfilled').length,1);
  assert.equal(results.filter(r=>r.status==='rejected'&&r.reason.code==='55000').length,1);
  assert.equal((await pool.query('SELECT count(*)::int AS n FROM venture_data.enrollment_completion_policy_assignments WHERE org_id=$1 AND request_id=$2',[org,request])).rows[0].n,1);
 }finally{await Promise.all([release(a),release(b)]);}
});

test('different assignments at one expected version have one winner',async()=>{
 const x=await context(),a=await gateway(),b=await gateway();
 try{
  const results=await Promise.allSettled([assign(a,x.course,0,x.policy1),assign(b,x.course,0,x.policy2)]);
  assert.equal(results.filter(r=>r.status==='fulfilled').length,1);
  assert.equal(results.filter(r=>r.status==='rejected'&&r.reason.code==='P6323').length,1);
  assert.equal((await pool.query('SELECT count(*)::int AS n FROM venture_data.enrollment_completion_policy_assignments WHERE org_id=$1 AND course_id=$2',[org,x.course])).rows[0].n,1);
 }finally{await Promise.all([release(a),release(b)]);}
});

test('assignment waits for and observes enrollment revocation',async()=>{
 const x=await context(),a=await gateway(),owner=await pool.connect();
 try{
  await owner.query('BEGIN');await owner.query('UPDATE venture_data.enrollments SET active=false WHERE org_id=$1 AND course_id=$2 AND person_id=$3',[org,x.course,learner]);
  const pid=(await a.query('SELECT pg_backend_pid() AS pid')).rows[0].pid;
  const pending=assert.rejects(assign(a,x.course,0,x.policy1),{code:'42501'});void pending.catch(()=>{});
  await waitForBlock(owner,pid);await owner.query('COMMIT');await pending;
 }finally{await owner.query('ROLLBACK');await owner.query('UPDATE venture_data.enrollments SET active=true WHERE org_id=$1 AND course_id=$2 AND person_id=$3',[org,x.course,learner]);await release(a);owner.release();}
});

test('assignment waits for and observes Course Studio author revocation',async()=>{
 const x=await context(),a=await gateway(),owner=await pool.connect();
 try{
  await owner.query('BEGIN');await owner.query('UPDATE venture_data.org_members SET can_author=false WHERE org_id=$1 AND person_id=$2',[org,author]);
  const pid=(await a.query('SELECT pg_backend_pid() AS pid')).rows[0].pid;
  const pending=assert.rejects(assign(a,x.course,0,x.policy1),{code:'42501'});void pending.catch(()=>{});
  await waitForBlock(owner,pid);await owner.query('COMMIT');await pending;
 }finally{await owner.query('ROLLBACK');await owner.query('UPDATE venture_data.org_members SET can_author=true WHERE org_id=$1 AND person_id=$2',[org,author]);await release(a);owner.release();}
});

test('learner issue waiting behind a new assignment rejects the stale assignment token',async()=>{
 const x=await context(),authorClient=await gateway(),learnerClient=await gateway(),owner=await pool.connect();
 try{
  await assign(authorClient,x.course,0,x.policy1);
  await owner.query('BEGIN');await owner.query('SELECT pg_advisory_xact_lock(hashtextextended($1,630))',[org+':'+x.course]);
  await owner.query('SET LOCAL ROLE venture_gateway');
  await assign(owner,x.course,1,x.policy2);
  const pid=(await learnerClient.query('SELECT pg_backend_pid() AS pid')).rows[0].pid;
  const pending=assert.rejects(issue(learnerClient,x.course,x.policy1,1),{code:'P6323'});void pending.catch(()=>{});
  await waitForBlock(owner,pid);await owner.query('COMMIT');await pending;
 }finally{await owner.query('ROLLBACK');await Promise.all([release(authorClient),release(learnerClient)]);owner.release();}
});

test('follow-latest assignment waits for publication and resolves the committed policy head',async()=>{
 const x=await context(),a=await gateway(),owner=await pool.connect();
 try{
  await assign(a,x.course,0,x.policy1);
  await owner.query('BEGIN');await owner.query('SELECT pg_advisory_xact_lock(hashtextextended($1,630))',[org+':'+x.course]);
  await owner.query('SET LOCAL ROLE venture_gateway');
  await owner.query('SELECT venture_cmd.publish_completion_policy($1,$2,$3,2,$4,$5)',[
   subject,org,x.course,randomUUID(),JSON.stringify({quizzes:[],labs:[{assessmentId:x.lab,minimumScore:90}]})]);
  const pid=(await a.query('SELECT pg_backend_pid() AS pid')).rows[0].pid;
  const pending=assign(a,x.course,1,null);void pending.catch(()=>{});
  await waitForBlock(owner,pid);await owner.query('COMMIT');
  const result=await pending;assert.equal(result.assignmentVersion,2);assert.equal(result.followsLatest,true);assert.equal(result.policyVersion,null);assert.equal(result.policy.version,3);
 }finally{await owner.query('ROLLBACK');await release(a);owner.release();}
});
