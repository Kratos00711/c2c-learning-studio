import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { Pool } from 'pg';

const pool = new Pool({ host:'127.0.0.1', port:Number(process.env.VENTURE_TEST_PG_PORT??5432), database:'venture_test_local',
  user:'postgres', password:process.env.VENTURE_TEST_PG_PASSWORD, ssl:false, max:10,
  connectionTimeoutMillis:2000, statement_timeout:5000, query_timeout:7000 });
const org=randomUUID(),author=randomUUID(),learner=randomUUID(),subject=randomUUID(),learnerSubject=randomUUID();
let seeded=false;
async function gateway(){const c=await pool.connect();await c.query('SET ROLE venture_gateway');return c;}
async function release(c){await c.query('RESET ROLE').then(()=>c.release(),()=>c.release(true));}
async function blocked(observer,pid){
 const deadline=Date.now()+3500;
 while(Date.now()<deadline){if((await observer.query('SELECT cardinality(pg_blocking_pids($1))>0 AS blocked',[pid])).rows[0].blocked)return;await delay(20);}
 throw new Error('Expected cohort invitation lock wait was not observed');
}
async function context(){
 const course=randomUUID(),cohort=randomUUID(),c=await pool.connect();
 await c.query('BEGIN');
 try{
  await c.query('INSERT INTO venture_data.courses(org_id,course_id,title) VALUES($1,$2,$3)',[org,course,'Invitation concurrency '+course]);
  await c.query('INSERT INTO venture_data.course_staff(org_id,course_id,person_id,can_grade) VALUES($1,$2,$3,true)',[org,course,author]);
  await c.query('INSERT INTO venture_data.enrollments(org_id,course_id,person_id) VALUES($1,$2,$3)',[org,course,learner]);
  await c.query('INSERT INTO venture_data.course_cohorts(org_id,course_id,cohort_id,title,created_by) VALUES($1,$2,$3,$4,$5)',[org,course,cohort,'Invitation race',author]);
  await c.query('COMMIT');return {course,cohort};
 }catch(error){await c.query('ROLLBACK');throw error;}finally{c.release();}
}
async function createInvite(c,x,tokenHash=randomBytes(32),request=randomUUID()){
 const result=(await c.query('SELECT venture_cmd.create_cohort_invitation($1,$2,$3,$4,$5,1,$6,$7) AS result',
  [subject,org,x.course,x.cohort,learner,tokenHash,request])).rows[0].result;
 return {result,tokenHash};
}
async function accept(c,tokenHash){return (await c.query('SELECT venture_cmd.accept_cohort_invitation($1,$2) AS result',[learnerSubject,tokenHash])).rows[0].result;}
async function manage(c,x,version,action,request=randomUUID()){
 return (await c.query('SELECT venture_cmd.manage_course_cohort($1,$2,$3,$4,$5,$6,$7,NULL,$8) AS result',
  [subject,org,x.course,x.cohort,version,request,action,action==='remove'?learner:null])).rows[0].result;
}
async function holdCourseLock(c,x){await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1::text||\':\'||$2::text,636))',[org,x.course]);}

before(async()=>{
 const c=await pool.connect();
 try{
  const {rows:[check]}=await c.query("SELECT current_database()='venture_test_local' AND current_setting('is_superuser')='on' AND inet_server_addr()='127.0.0.1'::inet AS safe");
  assert.ok(check.safe,'Disposable loopback database required');
  await c.query('INSERT INTO venture_data.organizations(org_id,approval_state) VALUES($1,\'approved\')',[org]);
  await c.query("INSERT INTO venture_data.people(person_id,auth_subject,eligible_until) VALUES($1,$2,clock_timestamp()+interval '1 day'),($3,$4,clock_timestamp()+interval '1 day')",[author,subject,learner,learnerSubject]);
  await c.query('INSERT INTO venture_data.org_members(org_id,person_id,can_author) VALUES($1,$2,true),($1,$3,false)',[org,author,learner]);
  seeded=true;
 }finally{c.release();}
});
after(async()=>{
 try{
  if(seeded){
   await pool.query('DELETE FROM venture_audit.cohort_invitation_events WHERE org_id=$1',[org]);
   await pool.query('DELETE FROM venture_data.cohort_invitations WHERE org_id=$1',[org]);
   await pool.query('DELETE FROM venture_audit.cohort_events WHERE org_id=$1',[org]);
   await pool.query('DELETE FROM venture_data.cohort_members WHERE org_id=$1',[org]);
   await pool.query('DELETE FROM venture_data.course_cohorts WHERE org_id=$1',[org]);
   await pool.query('DELETE FROM venture_data.enrollments WHERE org_id=$1',[org]);
   await pool.query('DELETE FROM venture_data.course_staff WHERE org_id=$1',[org]);
   await pool.query('DELETE FROM venture_data.courses WHERE org_id=$1',[org]);
   await pool.query('DELETE FROM venture_data.org_members WHERE org_id=$1',[org]);
   await pool.query('DELETE FROM venture_data.people WHERE person_id=ANY($1::uuid[])',[[author,learner]]);
   await pool.query('DELETE FROM venture_data.organizations WHERE org_id=$1',[org]);
  }
 }finally{await pool.end();}
});

test('cohort invitation concurrency uses disposable loopback database',()=>{assert.equal(seeded,true);});

test('concurrent exact accepts create one cohort member and one audit event',async()=>{
 const x=await context(),authorClient=await gateway(),a=await gateway(),b=await gateway();
 try{
  const invitation=await createInvite(authorClient,x),results=await Promise.all([accept(a,invitation.tokenHash),accept(b,invitation.tokenHash)]);
  assert.deepEqual(results[0],results[1]);
  assert.equal((await pool.query('SELECT count(*)::int AS n FROM venture_data.cohort_members WHERE org_id=$1 AND course_id=$2 AND cohort_id=$3 AND person_id=$4',[org,x.course,x.cohort,learner])).rows[0].n,1);
  assert.equal((await pool.query("SELECT count(*)::int AS n FROM venture_audit.cohort_invitation_events WHERE org_id=$1 AND invitation_id=$2 AND action='accepted'",[org,invitation.result.inviteId])).rows[0].n,1);
 }finally{await Promise.all([release(authorClient),release(a),release(b)]);}
});

test('accept waits for concurrent revoke and receives generic unavailable denial',async()=>{
 const x=await context(),authorClient=await gateway(),student=await gateway(),owner=await pool.connect();
 try{
  const invitation=await createInvite(authorClient,x);
  await owner.query('BEGIN');await holdCourseLock(owner,x);await owner.query('SET LOCAL ROLE venture_gateway');
  await owner.query('SELECT venture_cmd.revoke_cohort_invitation($1,$2,$3,$4,$5,$6)',[subject,org,x.course,x.cohort,invitation.result.inviteId,randomUUID()]);
  const pid=(await student.query('SELECT pg_backend_pid() AS pid')).rows[0].pid;
  const pending=assert.rejects(accept(student,invitation.tokenHash),{code:'42501',message:'invitation unavailable'});void pending.catch(()=>{});
  await blocked(owner,pid);await owner.query('COMMIT');await pending;
  assert.equal((await pool.query('SELECT count(*)::int AS n FROM venture_data.cohort_members WHERE org_id=$1 AND cohort_id=$2',[org,x.cohort])).rows[0].n,0);
 }finally{await owner.query('ROLLBACK');await Promise.all([release(authorClient),release(student)]);owner.release();}
});

test('archive waits for acceptance, invalidates pending link, and restore does not revive it',async()=>{
 const x=await context(),authorClient=await gateway(),student=await gateway(),owner=await pool.connect();
 try{
  const invitation=await createInvite(authorClient,x);
  await owner.query('BEGIN');await holdCourseLock(owner,x);await owner.query('SET LOCAL ROLE venture_gateway');
  await manage(owner,x,1,'archive');
  const pid=(await student.query('SELECT pg_backend_pid() AS pid')).rows[0].pid;
  const pending=assert.rejects(accept(student,invitation.tokenHash),{code:'42501',message:'invitation unavailable'});void pending.catch(()=>{});
  await blocked(owner,pid);await owner.query('COMMIT');await pending;
  await owner.query('BEGIN');await owner.query('SET LOCAL ROLE venture_gateway');await manage(owner,x,2,'restore');await owner.query('COMMIT');
  await assert.rejects(accept(student,invitation.tokenHash),{code:'42501',message:'invitation unavailable'});
  assert.equal((await pool.query('SELECT count(*)::int AS n FROM venture_data.cohort_members WHERE org_id=$1 AND cohort_id=$2',[org,x.cohort])).rows[0].n,0);
 }finally{await owner.query('ROLLBACK');await Promise.all([release(authorClient),release(student)]);owner.release();}
});

test('accepted replay waiting behind cohort removal does not recreate membership',async()=>{
 const x=await context(),authorClient=await gateway(),student=await gateway(),owner=await pool.connect();
 try{
  const invitation=await createInvite(authorClient,x),original=await accept(student,invitation.tokenHash);
  await owner.query('BEGIN');await holdCourseLock(owner,x);await owner.query('SET LOCAL ROLE venture_gateway');await manage(owner,x,2,'remove',randomUUID());
  const pid=(await student.query('SELECT pg_backend_pid() AS pid')).rows[0].pid;
  const replay=accept(student,invitation.tokenHash);void replay.catch(()=>{});
  await blocked(owner,pid);await owner.query('COMMIT');
  assert.deepEqual(await replay,original);
  assert.equal((await pool.query('SELECT count(*)::int AS n FROM venture_data.cohort_members WHERE org_id=$1 AND cohort_id=$2',[org,x.cohort])).rows[0].n,0);
 }finally{await owner.query('ROLLBACK');await Promise.all([release(authorClient),release(student)]);owner.release();}
});

test('acceptance waits for enrollment revocation and rejects after committed change',async()=>{
 const x=await context(),authorClient=await gateway(),student=await gateway(),owner=await pool.connect();
 try{
  const invitation=await createInvite(authorClient,x);
  await owner.query('BEGIN');await owner.query('UPDATE venture_data.enrollments SET active=false WHERE org_id=$1 AND course_id=$2 AND person_id=$3',[org,x.course,learner]);
  const pid=(await student.query('SELECT pg_backend_pid() AS pid')).rows[0].pid;
  const pending=assert.rejects(accept(student,invitation.tokenHash),{code:'42501',message:'invitation unavailable'});void pending.catch(()=>{});
  await blocked(owner,pid);await owner.query('COMMIT');await pending;
  assert.equal((await pool.query('SELECT count(*)::int AS n FROM venture_data.cohort_members WHERE org_id=$1 AND cohort_id=$2',[org,x.cohort])).rows[0].n,0);
 }finally{await owner.query('ROLLBACK');await Promise.all([release(authorClient),release(student)]);owner.release();}
});
