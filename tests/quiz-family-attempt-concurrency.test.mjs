import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { Pool } from 'pg';

const pool = new Pool({ host:'127.0.0.1',port:Number(process.env.VENTURE_TEST_PG_PORT ?? 5432),database:'venture_test_local',
  user:'postgres',password:process.env.VENTURE_TEST_PG_PASSWORD,ssl:false,max:6,connectionTimeoutMillis:2000,statement_timeout:5000,query_timeout:7000 });
const org=randomUUID(),course=randomUUID(),author=randomUUID(),subject=randomUUID(),learner=randomUUID(),learnerSubject=randomUUID(),secondLearner=randomUUID(),secondLearnerSubject=randomUUID(),thirdLearner=randomUUID(),thirdLearnerSubject=randomUUID();
let rootQuiz,editionQuiz,seeded=false;
async function gateway(){const client=await pool.connect();await client.query('SET ROLE venture_gateway');return client;}
async function release(client){await client.query('RESET ROLE').then(()=>client.release(),()=>client.release(true));}
const start=(client,quiz,who=learnerSubject)=>client.query('SELECT venture_cmd.start_studio_quiz($1,$2,$3) AS result',[who,org,quiz]).then(r=>r.rows[0].result);
async function waitForBlock(observer,pid){const deadline=Date.now()+3000;while(Date.now()<deadline){if((await observer.query('SELECT cardinality(pg_blocking_pids($1))>0 AS blocked',[pid])).rows[0].blocked)return;await delay(25);}throw new Error('Expected family policy lock wait was not observed');}
before(async()=>{
 const owner=await pool.connect();
 try{
  const {rows:[safe]}=await owner.query("SELECT current_database()='venture_test_local' AND current_setting('is_superuser')='on' AND inet_server_addr()='127.0.0.1'::inet AS ok");
  assert.ok(safe.ok,'Disposable loopback database required');
  await owner.query('BEGIN');
  await owner.query('INSERT INTO venture_data.people(person_id,auth_subject,eligible_until) VALUES($1,$2,now()+interval \'1 day\'),($3,$4,now()+interval \'1 day\'),($5,$6,now()+interval \'1 day\'),($7,$8,now()+interval \'1 day\')',[author,subject,learner,learnerSubject,secondLearner,secondLearnerSubject,thirdLearner,thirdLearnerSubject]);
  await owner.query('INSERT INTO venture_data.organizations(org_id,approval_state) VALUES($1,\'approved\')',[org]);
  await owner.query('INSERT INTO venture_data.org_members(org_id,person_id,can_author) VALUES($1,$2,true)',[org,author]);
  await owner.query("INSERT INTO venture_data.courses(org_id,course_id,title) VALUES($1,$2,'Quiz family race')",[org,course]);
  await owner.query('INSERT INTO venture_data.course_staff(org_id,course_id,person_id) VALUES($1,$2,$3)',[org,course,author]);
  await owner.query('INSERT INTO venture_data.enrollments(org_id,course_id,person_id) VALUES($1,$2,$3),($1,$2,$4),($1,$2,$5)',[org,course,learner,secondLearner,thirdLearner]);
  const created=await owner.query("SELECT venture_cmd.create_studio_quiz($1,$2,$3,'Original quiz','Original prompt',ARRAY['A','B'],0) AS id",[subject,org,course]);
  rootQuiz=created.rows[0].id;
  await owner.query("SELECT venture_cmd.save_quiz_revision_draft($1,$2,$3,0,'Edition two','Updated prompt',ARRAY['New A','New B'],1)",[subject,org,rootQuiz]);
  const published=await owner.query('SELECT venture_cmd.publish_quiz_revision($1,$2,$3,1,$4) AS result',[subject,org,rootQuiz,randomUUID()]);
  editionQuiz=published.rows[0].result.quizId;
  await owner.query('COMMIT');seeded=true;
 }catch(error){await owner.query('ROLLBACK');throw error;}finally{owner.release();}
});
after(async()=>{
 try{
  if(seeded){const owner=await pool.connect();try{
   await owner.query('BEGIN');
   for(const table of ['venture_data.attempts','venture_data.quiz_attempt_policies','venture_data.quiz_published_revisions','venture_data.quiz_revision_drafts','venture_secret.answer_keys','venture_data.options','venture_data.studio_quizzes','venture_data.questions','venture_data.quizzes','venture_data.course_staff','venture_data.enrollments','venture_data.org_members','venture_data.courses','venture_data.organizations']) await owner.query('DELETE FROM '+table+' WHERE org_id=$1',[org]);
   await owner.query('DELETE FROM venture_data.people WHERE person_id IN ($1,$2,$3,$4)',[author,learner,secondLearner,thirdLearner]);
   await owner.query('COMMIT');
  }catch(error){await owner.query('ROLLBACK');throw error;}finally{owner.release();}}
 }finally{await pool.end();}
});

test('concurrent starts in two editions cannot exceed a family cap of one',async()=>{
 const authorClient=await gateway(),first=await gateway(),second=await gateway(),observer=await pool.connect();
 try{
  await authorClient.query('SELECT venture_cmd.save_quiz_attempt_policy($1,$2,$3,1)',[subject,org,rootQuiz]);
  const results=await Promise.allSettled([start(first,rootQuiz),start(second,editionQuiz)]);
  assert.equal(results.filter(result=>result.status==='fulfilled').length,1);
  assert.equal(results.filter(result=>result.status==='rejected'&&result.reason.code==='P6401').length,1);
  const count=await observer.query('SELECT count(*)::int AS count FROM venture_data.attempts WHERE org_id=$1 AND person_id=$2 AND workflow_attempt',[org,learner]);
  assert.equal(count.rows[0].count,1);
  const successfulIndex=results.findIndex(result=>result.status==='fulfilled');
  const allowedQuiz=successfulIndex===0?rootQuiz:editionQuiz;
  assert.equal((await start(first,allowedQuiz)).attemptId,results[successfulIndex].value.attemptId,'same-edition retry remains idempotent at the family cap');
 }finally{await Promise.all([release(authorClient),release(first),release(second)]);observer.release();}
});

test('concurrent duplicate starts of the same edition share one attempt',async()=>{
 const authorClient=await gateway(),first=await gateway(),second=await gateway(),observer=await pool.connect();
 try{
  await authorClient.query('SELECT venture_cmd.save_quiz_attempt_policy($1,$2,$3,1)',[subject,org,rootQuiz]);
  const results=await Promise.all([start(first,rootQuiz,secondLearnerSubject),start(second,rootQuiz,secondLearnerSubject)]);
  assert.equal(results[0].attemptId,results[1].attemptId);
  const count=await observer.query('SELECT count(*)::int AS count FROM venture_data.attempts WHERE org_id=$1 AND person_id=$2 AND workflow_attempt',[org,secondLearner]);
  assert.equal(count.rows[0].count,1);
 }finally{await Promise.all([release(authorClient),release(first),release(second)]);observer.release();}
});

test('start waits for a cap increase and observes the committed policy',async()=>{
 const authorClient=await gateway(),learnerClient=await gateway(),observer=await pool.connect();
 try{
  const learnerStart=async quiz=>learnerClient.query('SELECT venture_cmd.start_studio_quiz($1,$2,$3) AS result',[thirdLearnerSubject,org,quiz]).then(r=>r.rows[0].result);
  await learnerStart(rootQuiz);
  await authorClient.query('SELECT venture_cmd.save_quiz_attempt_policy($1,$2,$3,1)',[subject,org,rootQuiz]);
  await authorClient.query('BEGIN');
  await authorClient.query('SELECT venture_cmd.save_quiz_attempt_policy($1,$2,$3,2)',[subject,org,rootQuiz]);
  const pid=(await learnerClient.query('SELECT pg_backend_pid() AS pid')).rows[0].pid;
  const pending=learnerStart(editionQuiz);void pending.catch(()=>{});
  await waitForBlock(observer,pid);
  await authorClient.query('COMMIT');
  assert.ok((await pending).attemptId,'start proceeds after serialized cap increase');
 }finally{await authorClient.query('ROLLBACK').catch(()=>{});await Promise.all([release(authorClient),release(learnerClient)]);observer.release();}
});
