import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {before,after,test} from 'node:test';
import {setTimeout as delay} from 'node:timers/promises';
import {Pool} from 'pg';
const pool=new Pool({host:'127.0.0.1',port:Number(process.env.VENTURE_TEST_PG_PORT??5432),database:'venture_test_local',user:'postgres',password:process.env.VENTURE_TEST_PG_PASSWORD,ssl:false,max:6,connectionTimeoutMillis:2000,statement_timeout:5000,query_timeout:7000});
const org=randomUUID(),course=randomUUID(),author=randomUUID(),learner=randomUUID(),subject=randomUUID(),student=randomUUID();
const attempts=[];let seeded=false;
async function gateway(){const c=await pool.connect();await c.query('SET ROLE venture_gateway');return c;}
async function release(c){await c.query('RESET ROLE').then(()=>c.release(),()=>c.release(true));}
const publish=async(c,id)=>(await c.query('SELECT venture_cmd.release_quiz_grade($1,$2,$3) AS result',[subject,org,id])).rows[0].result;
async function waitForBlock(c,pid){const end=Date.now()+3000;while(Date.now()<end){if((await c.query('SELECT cardinality(pg_blocking_pids($1))>0 AS blocked',[pid])).rows[0].blocked)return;await delay(20);}throw new Error('Expected quiz grade release lock wait');}
before(async()=>{
 const c=await pool.connect();try{
  assert.ok((await c.query("SELECT current_database()='venture_test_local' AND current_setting('is_superuser')='on' AND inet_server_addr()='127.0.0.1'::inet AS safe")).rows[0].safe);
  await c.query('BEGIN');
  await c.query("INSERT INTO venture_data.people(person_id,auth_subject,eligible_until) VALUES($1,$2,now()+interval '1 day'),($3,$4,now()+interval '1 day')",[author,subject,learner,student]);
  await c.query('INSERT INTO venture_data.organizations(org_id,approval_state) VALUES($1,\'approved\')',[org]);
  await c.query('INSERT INTO venture_data.org_members(org_id,person_id,can_author) VALUES($1,$2,true)',[org,author]);
  await c.query("INSERT INTO venture_data.courses(org_id,course_id,title) VALUES($1,$2,'Quiz grade races')",[org,course]);
  await c.query('INSERT INTO venture_data.course_staff(org_id,course_id,person_id,can_grade) VALUES($1,$2,$3,true)',[org,course,author]);
  await c.query('INSERT INTO venture_data.enrollments(org_id,course_id,person_id) VALUES($1,$2,$3)',[org,course,learner]);
  for(let n=0;n<3;n++){
   const quiz=(await c.query("SELECT venture_cmd.create_studio_quiz($1,$2,$3,'Race quiz','Prompt',ARRAY['A','B'],0) AS id",[subject,org,course])).rows[0].id;
   const option=(await c.query('SELECT correct_option_id AS id FROM venture_secret.answer_keys WHERE org_id=$1 AND quiz_id=$2',[org,quiz])).rows[0].id;
   const id=(await c.query("SELECT venture_cmd.start_studio_quiz($1,$2,$3)->>'attemptId' AS id",[student,org,quiz])).rows[0].id;
   attempts.push({id,option});if(n>0)await c.query('SELECT venture_cmd.submit_answer($1,$2,$3,$4)',[student,org,id,option]);
  }
  await c.query('COMMIT');seeded=true;
 }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
});
after(async()=>{try{if(seeded){const c=await pool.connect();try{await c.query('BEGIN');for(const table of ['venture_audit.quiz_release_events','venture_data.quiz_grade_releases','venture_audit.submission_events','venture_secret.graded_answers','venture_data.attempts','venture_data.quiz_attempt_policies','venture_secret.answer_keys','venture_data.options','venture_data.studio_quizzes','venture_data.questions','venture_data.quizzes','venture_data.enrollments','venture_data.course_staff','venture_data.courses','venture_data.org_members','venture_data.organizations'])await c.query('DELETE FROM '+table+' WHERE org_id=$1',[org]);await c.query('DELETE FROM venture_data.people WHERE person_id IN($1,$2)',[author,learner]);await c.query('COMMIT');}catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}}}finally{await pool.end();}});
test('release waits for submitted score commit and does not expose an in-flight grade',async()=>{
 const writer=await gateway(),reviewer=await gateway(),observer=await pool.connect();try{
  const a=attempts[0];await writer.query('BEGIN');await writer.query('SELECT venture_cmd.submit_answer($1,$2,$3,$4)',[student,org,a.id,a.option]);
  const pid=(await reviewer.query('SELECT pg_backend_pid() AS pid')).rows[0].pid;
  const pending=publish(reviewer,a.id);void pending.catch(()=>{});await waitForBlock(observer,pid);
  const before=(await observer.query('SELECT venture_cmd.student_quiz_grade_page($1,$2,$3,NULL) AS result',[student,org,course])).rows[0].result;assert.equal(before.grades.length,0);
  await writer.query('COMMIT');assert.equal((await pending).attemptId,a.id);
 }finally{await writer.query('ROLLBACK');await Promise.all([release(writer),release(reviewer)]);observer.release();}
});
test('two simultaneous score releases create one release and one audit event',async()=>{
 const a=await gateway(),b=await gateway(),owner=await pool.connect();try{
  const id=attempts[1].id;const results=await Promise.all([publish(a,id),publish(b,id)]);assert.deepEqual(results[0],results[1]);
  for(const table of ['venture_data.quiz_grade_releases','venture_audit.quiz_release_events'])assert.equal((await owner.query('SELECT count(*)::int AS n FROM '+table+' WHERE org_id=$1 AND attempt_id=$2',[org,id])).rows[0].n,1);
 }finally{await Promise.all([release(a),release(b)]);owner.release();}
});
for(const target of ['grading','enrollment','organisation'])test('release observes concurrent '+target+' revocation',async()=>{
 const writer=await gateway(),owner=await pool.connect();try{
  const pid=(await writer.query('SELECT pg_backend_pid() AS pid')).rows[0].pid;await owner.query('BEGIN');
  if(target==='grading')await owner.query('UPDATE venture_data.course_staff SET can_grade=false WHERE org_id=$1 AND person_id=$2',[org,author]);
  if(target==='enrollment')await owner.query('UPDATE venture_data.enrollments SET active=false WHERE org_id=$1 AND person_id=$2',[org,learner]);
  if(target==='organisation')await owner.query('UPDATE venture_data.organizations SET active=false WHERE org_id=$1',[org]);
  const pending=assert.rejects(publish(writer,attempts[2].id),{code:'42501'});void pending.catch(()=>{});await waitForBlock(owner,pid);await owner.query('COMMIT');await pending;
 }finally{
  await owner.query('ROLLBACK');await owner.query('UPDATE venture_data.course_staff SET can_grade=true WHERE org_id=$1',[org]);await owner.query('UPDATE venture_data.enrollments SET active=true WHERE org_id=$1',[org]);await owner.query('UPDATE venture_data.organizations SET active=true WHERE org_id=$1',[org]);await release(writer);owner.release();
 }
});
test('eligibility expiry while waiting for release lock denies publication',async()=>{
 const writer=await gateway(),owner=await pool.connect();try{
  await owner.query("UPDATE venture_data.people SET eligible_until=clock_timestamp()+interval '2 seconds' WHERE person_id=$1",[learner]);
  await owner.query('BEGIN');await owner.query('SELECT pg_advisory_xact_lock(hashtextextended($1,632))',[org+':'+attempts[2].id]);
  const pid=(await writer.query('SELECT pg_backend_pid() AS pid')).rows[0].pid;
  const pending=assert.rejects(publish(writer,attempts[2].id),{code:'42501'});void pending.catch(()=>{});await waitForBlock(owner,pid);await delay(2100);await owner.query('COMMIT');await pending;
 }finally{await owner.query('ROLLBACK');await owner.query("UPDATE venture_data.people SET eligible_until=clock_timestamp()+interval '1 day' WHERE person_id=$1",[learner]);await release(writer);owner.release();}
});
