import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { Pool } from 'pg';

const pool=new Pool({host:'127.0.0.1',port:Number(process.env.VENTURE_TEST_PG_PORT??5432),database:'venture_test_local',user:'postgres',password:process.env.VENTURE_TEST_PG_PASSWORD,ssl:false,max:4,connectionTimeoutMillis:2000,statement_timeout:5000,query_timeout:7000});
const org=randomUUID(),course=randomUUID(),person=randomUUID(),subject=randomUUID(),lab=randomUUID(),submission=randomUUID();
let seeded=false;
async function waitForBlock(observer,pid){const deadline=Date.now()+3000;while(Date.now()<deadline){if((await observer.query('SELECT cardinality(pg_blocking_pids($1))>0 AS blocked',[pid])).rows[0].blocked)return;await delay(25);}throw new Error('Expected student lab history lock wait was not observed');}
before(async()=>{
 const owner=await pool.connect();
 try{
  const {rows:[safe]}=await owner.query("SELECT current_database()='venture_test_local' AND current_setting('is_superuser')='on' AND inet_server_addr()='127.0.0.1'::inet AS ok");
  assert.ok(safe.ok,'Disposable loopback database required');
  await owner.query('BEGIN');
  await owner.query('INSERT INTO venture_data.people(person_id,auth_subject,eligible_until) VALUES($1,$2,now()+interval \'1 day\')',[person,subject]);
  await owner.query('INSERT INTO venture_data.organizations(org_id,approval_state) VALUES($1,\'approved\')',[org]);
  await owner.query("INSERT INTO venture_data.courses(org_id,course_id,title) VALUES($1,$2,'History race')",[org,course]);
  await owner.query('INSERT INTO venture_data.enrollments(org_id,course_id,person_id) VALUES($1,$2,$3)',[org,course,person]);
  await owner.query("INSERT INTO venture_data.text_labs(org_id,course_id,lab_id,title,instructions) VALUES($1,$2,$3,'History race lab','Instructions')",[org,course,lab]);
  await owner.query("INSERT INTO venture_data.text_lab_submissions(org_id,course_id,lab_id,person_id,submission_id,content) VALUES($1,$2,$3,$4,$5,'private source')",[org,course,lab,person,submission]);
  await owner.query('COMMIT');seeded=true;
 }catch(error){await owner.query('ROLLBACK');throw error;}finally{owner.release();}
});
after(async()=>{
 try{if(seeded){const owner=await pool.connect();try{await owner.query('BEGIN');for(const table of ['venture_data.text_lab_submissions','venture_data.text_labs','venture_data.enrollments','venture_data.courses','venture_data.organizations'])await owner.query('DELETE FROM '+table+' WHERE org_id=$1',[org]);await owner.query('DELETE FROM venture_data.people WHERE person_id=$1',[person]);await owner.query('COMMIT');}catch(error){await owner.query('ROLLBACK');throw error;}finally{owner.release();}}}finally{await pool.end();}
});

test('student history waits for enrollment revocation and returns no rows after commit',async()=>{
 const actor=await pool.connect(),observer=await pool.connect(),owner=await pool.connect();
 try{
  await actor.query('SET ROLE venture_gateway');
  await owner.query('BEGIN');
  await owner.query('UPDATE venture_data.enrollments SET active=false WHERE org_id=$1 AND course_id=$2 AND person_id=$3',[org,course,person]);
  const pid=(await actor.query('SELECT pg_backend_pid() AS pid')).rows[0].pid;
  const pending=actor.query('SELECT venture_cmd.student_lab_submission_history_page($1,$2,NULL,NULL) AS result',[subject,org]);
  void pending.catch(()=>{});
  await waitForBlock(observer,pid);
  await owner.query('COMMIT');
  assert.deepEqual((await pending).rows[0].result,{submissions:[],nextAfter:null});
 }finally{
  await owner.query('ROLLBACK').catch(()=>{});
  await actor.query('RESET ROLE').catch(()=>{});
  actor.release();observer.release();owner.release();
 }
});
