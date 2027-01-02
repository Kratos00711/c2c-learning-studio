import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {before,after,test} from 'node:test';
import {setTimeout as delay} from 'node:timers/promises';
import {Pool} from 'pg';
const pool=new Pool({host:'127.0.0.1',port:Number(process.env.VENTURE_TEST_PG_PORT??5432),database:'venture_test_local',user:'postgres',password:process.env.VENTURE_TEST_PG_PASSWORD,ssl:false,max:6,connectionTimeoutMillis:2000,statement_timeout:5000,query_timeout:7000});
const org=randomUUID(),author=randomUUID(),learner=randomUUID(),reviewer=randomUUID(),subject=randomUUID(),student=randomUUID(),reviewerSubject=randomUUID();let seeded=false;
async function gateway(){const c=await pool.connect();await c.query('SET ROLE venture_gateway');return c;}
async function release(c){await c.query('RESET ROLE').then(()=>c.release(),()=>c.release(true));}
const issue=async(c,course)=>(await c.query('SELECT venture_cmd.issue_completion_record($1,$2,$3,1) AS result',[student,org,course])).rows[0].result;
async function waitForBlock(c,pid){const end=Date.now()+3000;while(Date.now()<end){if((await c.query('SELECT cardinality(pg_blocking_pids($1))>0 AS blocked',[pid])).rows[0].blocked)return;await delay(20);}throw new Error('Expected completion lock wait');}
before(async()=>{const c=await pool.connect();try{
 assert.ok((await c.query("SELECT current_database()='venture_test_local' AND current_setting('is_superuser')='on' AND inet_server_addr()='127.0.0.1'::inet AS safe")).rows[0].safe);
 await c.query('BEGIN');await c.query('INSERT INTO venture_data.organizations(org_id,approval_state) VALUES($1,\'approved\')',[org]);
 await c.query("INSERT INTO venture_data.people(person_id,auth_subject,eligible_until) VALUES($1,$2,now()+interval '1 day'),($3,$4,now()+interval '1 day'),($5,$6,now()+interval '1 day')",[author,subject,learner,student,reviewer,reviewerSubject]);
 await c.query('INSERT INTO venture_data.org_members(org_id,person_id,can_author) VALUES($1,$2,true),($1,$3,true)',[org,author,reviewer]);await c.query('COMMIT');seeded=true;
}catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}});
async function context({released=true,quizOnly=false}={}){const c=await pool.connect();const course=randomUUID();try{
 await c.query('INSERT INTO venture_data.courses(org_id,course_id,title) VALUES($1,$2,$3)',[org,course,'Completion race '+course]);
 await c.query('INSERT INTO venture_data.course_staff(org_id,course_id,person_id,can_grade) VALUES($1,$2,$3,true),($1,$2,$4,true)',[org,course,author,reviewer]);
 await c.query('INSERT INTO venture_data.enrollments(org_id,course_id,person_id) VALUES($1,$2,$3)',[org,course,learner]);
 let rules,submission,attempt;
 if(quizOnly){
  const q=(await c.query("SELECT venture_cmd.create_studio_quiz($1,$2,$3,'Required quiz','Prompt',ARRAY['A','B'],0) AS id",[subject,org,course])).rows[0].id;
  attempt=(await c.query("SELECT venture_cmd.start_studio_quiz($1,$2,$3)->>'attemptId' AS id",[student,org,q])).rows[0].id;
  const option=(await c.query('SELECT correct_option_id AS id FROM venture_secret.answer_keys WHERE org_id=$1 AND quiz_id=$2',[org,q])).rows[0].id;
  await c.query('SELECT venture_cmd.submit_answer($1,$2,$3,$4)',[student,org,attempt,option]);
  if(released)await c.query('SELECT venture_cmd.release_quiz_grade($1,$2,$3)',[subject,org,attempt]);
  rules={quizzes:[{assessmentId:q,minimumScore:100}],labs:[]};
 }else{
  const lab=(await c.query("SELECT venture_cmd.create_text_lab($1,$2,$3,'Required lab','Instructions') AS id",[subject,org,course])).rows[0].id;
  submission=(await c.query("SELECT venture_cmd.submit_text_lab($1,$2,$3,'Source') AS id",[student,org,lab])).rows[0].id;
  await c.query("SELECT venture_cmd.review_text_lab($1,$2,$3,80,'Reviewed')",[subject,org,submission]);if(released)await c.query('SELECT venture_cmd.release_lab_grade($1,$2,$3)',[subject,org,submission]);
  rules={quizzes:[],labs:[{assessmentId:lab,minimumScore:60}]};
 }
 await c.query('SELECT venture_cmd.publish_completion_policy($1,$2,$3,0,$4,$5)',[subject,org,course,randomUUID(),JSON.stringify(rules)]);return {course,rules,submission,attempt};
}finally{c.release();}}
after(async()=>{try{if(seeded){const c=await pool.connect();try{await c.query('BEGIN');for(const table of ['venture_audit.completion_issue_events','venture_data.course_completion_records','venture_data.completion_quiz_requirements','venture_data.completion_lab_requirements','venture_data.course_completion_policies','venture_audit.quiz_release_events','venture_data.quiz_grade_releases','venture_audit.submission_events','venture_secret.graded_answers','venture_data.attempts','venture_data.quiz_attempt_policies','venture_secret.answer_keys','venture_data.options','venture_data.studio_quizzes','venture_data.questions','venture_data.quizzes','venture_audit.lab_correction_events','venture_data.lab_correction_rejections','venture_data.lab_correction_approvals','venture_data.lab_corrections','venture_audit.lab_review_events','venture_data.lab_grade_releases','venture_data.lab_reviews','venture_audit.text_lab_events','venture_data.text_lab_submissions','venture_data.text_labs','venture_data.enrollments','venture_data.course_staff','venture_data.courses','venture_data.org_members','venture_data.organizations'])await c.query('DELETE FROM '+table+' WHERE org_id=$1',[org]);await c.query('DELETE FROM venture_data.people WHERE person_id IN($1,$2,$3)',[author,learner,reviewer]);await c.query('COMMIT');}catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}}}finally{await pool.end();}});
test('simultaneous completion issuance stores one immutable record and one audit',async()=>{
 const x=await context(),a=await gateway(),b=await gateway(),owner=await pool.connect();try{
  const results=await Promise.all([issue(a,x.course),issue(b,x.course)]);assert.deepEqual(results[0].record,results[1].record);
  assert.equal((await owner.query('SELECT count(*)::int AS n FROM venture_data.course_completion_records WHERE org_id=$1 AND course_id=$2',[org,x.course])).rows[0].n,1);
  assert.equal((await owner.query('SELECT count(*)::int AS n FROM venture_audit.completion_issue_events WHERE org_id=$1 AND record_id=$2',[org,results[0].record.recordId])).rows[0].n,1);
 }finally{await Promise.all([release(a),release(b)]);owner.release();}
});
test('issuance waits for and rejects superseded policy',async()=>{
 const x=await context(),a=await gateway(),owner=await pool.connect();try{
  await owner.query('BEGIN');await owner.query('SELECT venture_cmd.publish_completion_policy($1,$2,$3,1,$4,$5)',[subject,org,x.course,randomUUID(),JSON.stringify(x.rules)]);
  const pid=(await a.query('SELECT pg_backend_pid() AS pid')).rows[0].pid;const pending=assert.rejects(issue(a,x.course),{code:'P6321'});void pending.catch(()=>{});await waitForBlock(owner,pid);await owner.query('COMMIT');await pending;
 }finally{await owner.query('ROLLBACK');await release(a);owner.release();}
});
for(const kind of ['lab','quiz'])test('issuance waits for committed '+kind+' grade release',async()=>{
 const x=await context({released:false,quizOnly:kind==='quiz'}),a=await gateway(),owner=await pool.connect();try{
  await owner.query('BEGIN');await owner.query(kind==='quiz'?'SELECT venture_cmd.release_quiz_grade($1,$2,$3)':'SELECT venture_cmd.release_lab_grade($1,$2,$3)',[subject,org,kind==='quiz'?x.attempt:x.submission]);
  const pid=(await a.query('SELECT pg_backend_pid() AS pid')).rows[0].pid;const pending=issue(a,x.course);void pending.catch(()=>{});await waitForBlock(owner,pid);
  assert.equal((await owner.query('SELECT count(*)::int AS n FROM venture_data.course_completion_records WHERE org_id=$1 AND course_id=$2',[org,x.course])).rows[0].n,0);
  await owner.query('COMMIT');const result=await pending;assert.ok(result.record);assert.equal(result.evaluation.eligible,true);
 }finally{await owner.query('ROLLBACK');await release(a);owner.release();}
});
test('approved downward correction while issuing prevents stale award',async()=>{
 const x=await context(),a=await gateway(),owner=await pool.connect();try{
  const correction=randomUUID();await owner.query("SELECT venture_cmd.propose_lab_correction($1,$2,$3,$4,40,'Lower','Synthetic')",[subject,org,x.submission,correction]);
  await owner.query('BEGIN');await owner.query('SELECT venture_cmd.approve_lab_correction($1,$2,$3,$4)',[reviewerSubject,org,x.submission,correction]);
  const pid=(await a.query('SELECT pg_backend_pid() AS pid')).rows[0].pid;const pending=assert.rejects(issue(a,x.course),{code:'P6322'});void pending.catch(()=>{});await waitForBlock(owner,pid);await owner.query('COMMIT');await pending;
  assert.equal((await owner.query('SELECT count(*)::int AS n FROM venture_data.course_completion_records WHERE org_id=$1 AND course_id=$2',[org,x.course])).rows[0].n,0);
 }finally{await owner.query('ROLLBACK');await release(a);owner.release();}
});
for(const target of ['enrollment','organisation'])test('issuance observes concurrent '+target+' revocation',async()=>{
 const x=await context(),a=await gateway(),owner=await pool.connect();try{
  await owner.query('BEGIN');if(target==='enrollment')await owner.query('UPDATE venture_data.enrollments SET active=false WHERE org_id=$1 AND course_id=$2',[org,x.course]);else await owner.query('UPDATE venture_data.organizations SET active=false WHERE org_id=$1',[org]);
  const pid=(await a.query('SELECT pg_backend_pid() AS pid')).rows[0].pid;const pending=assert.rejects(issue(a,x.course),{code:'42501'});void pending.catch(()=>{});await waitForBlock(owner,pid);await owner.query('COMMIT');await pending;
 }finally{await owner.query('ROLLBACK');await owner.query('UPDATE venture_data.enrollments SET active=true WHERE org_id=$1',[org]);await owner.query('UPDATE venture_data.organizations SET active=true WHERE org_id=$1',[org]);await release(a);owner.release();}
});
test('eligibility expiry while waiting for policy coordination denies issuance',async()=>{
 const x=await context(),a=await gateway(),owner=await pool.connect();try{
  await owner.query("UPDATE venture_data.people SET eligible_until=clock_timestamp()+interval '2 seconds' WHERE person_id=$1",[learner]);await owner.query('BEGIN');await owner.query('SELECT pg_advisory_xact_lock(hashtextextended($1,630))',[org+':'+x.course]);
  const pid=(await a.query('SELECT pg_backend_pid() AS pid')).rows[0].pid;const pending=assert.rejects(issue(a,x.course),{code:'42501'});void pending.catch(()=>{});await waitForBlock(owner,pid);await delay(2100);await owner.query('COMMIT');await pending;
 }finally{await owner.query('ROLLBACK');await owner.query("UPDATE venture_data.people SET eligible_until=clock_timestamp()+interval '1 day' WHERE person_id=$1",[learner]);await release(a);owner.release();}
});
