import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { Pool } from 'pg';

const pool = new Pool({ host:'127.0.0.1',port:Number(process.env.VENTURE_TEST_PG_PORT??5432),database:'venture_test_local',user:'postgres',password:process.env.VENTURE_TEST_PG_PASSWORD,ssl:false,max:6,connectionTimeoutMillis:2000,statement_timeout:5000,query_timeout:7000 });
const org=randomUUID(),course=randomUUID(),student=randomUUID(),admin=randomUUID(),ticket=randomUUID();
let seeded=false;

async function gateway(){const client=await pool.connect();try{await client.query('SET ROLE venture_gateway');return client;}catch(error){client.release(true);throw error;}}
async function release(client){await client.query('RESET ROLE').then(()=>client.release(),()=>client.release(true));}
async function page(client){return (await client.query('SELECT venture_cmd.student_notifications_page($1,$2,NULL,NULL,NULL) AS result',[student,org])).rows[0].result;}
async function mark(client){return (await client.query('SELECT venture_cmd.mark_student_notifications_read($1,$2) AS result',[student,org])).rows[0].result;}
async function respond(client,expectedVersion,requestId,response){return (await client.query("SELECT venture_cmd.respond_support_request($1,$2,$3,$4,'resolved',$5) AS result",[admin,ticket,expectedVersion,requestId,response])).rows[0].result;}

before(async()=>{
 const owner=await pool.connect();try{
  const {rows:[check]}=await owner.query("SELECT current_database()='venture_test_local' AND current_setting('is_superuser')='on' AND inet_server_addr()='127.0.0.1'::inet AS safe");assert.ok(check.safe,'Disposable loopback database required');
  await owner.query('BEGIN');
  await owner.query("INSERT INTO venture_data.organizations(org_id,approval_state) VALUES($1,'approved')",[org]);
  await owner.query('INSERT INTO venture_data.people(person_id,auth_subject,eligible_until) VALUES($1,$1,clock_timestamp()+interval \'1 day\'),($2,$2,clock_timestamp()+interval \'1 day\')',[student,admin]);
  await owner.query("INSERT INTO venture_data.courses(org_id,course_id,title) VALUES($1,$2,'Support notice lock test')",[org,course]);
  await owner.query('INSERT INTO venture_data.enrollments(org_id,course_id,person_id) VALUES($1,$2,$3)',[org,course,student]);
  await owner.query('INSERT INTO venture_data.platform_admins(person_id,active) VALUES($1,true)',[admin]);
  await owner.query("INSERT INTO venture_data.support_requests(ticket_id,requester_id,org_id,workspace,category,title,details) VALUES($1,$2,$3,'student','support','Private title','Private body')",[ticket,student,org]);
  await owner.query('COMMIT');seeded=true;
 }catch(error){await owner.query('ROLLBACK');throw error;}finally{owner.release();}
});

after(async()=>{try{if(seeded){const owner=await pool.connect();try{await owner.query('BEGIN');await owner.query('DELETE FROM venture_audit.support_request_events WHERE ticket_id=$1',[ticket]);await owner.query('DELETE FROM venture_data.support_requests WHERE ticket_id=$1',[ticket]);await owner.query('DELETE FROM venture_data.student_notification_reads WHERE org_id=$1 AND person_id=$2',[org,student]);await owner.query('DELETE FROM venture_data.platform_admins WHERE person_id=$1',[admin]);await owner.query('DELETE FROM venture_data.enrollments WHERE org_id=$1',[org]);await owner.query('DELETE FROM venture_data.courses WHERE org_id=$1',[org]);await owner.query('DELETE FROM venture_data.organizations WHERE org_id=$1',[org]);await owner.query('DELETE FROM venture_data.people WHERE person_id=ANY($1::uuid[])',[[student,admin]]);await owner.query('COMMIT');}catch(error){await owner.query('ROLLBACK');throw error;}finally{owner.release();}}}finally{await pool.end();}});

test('mark-read and support response serialize on the per-learner notification lock',async()=>{
 // A read that obtains the lock first must commit before a response. That later
 // response receives a timestamp after the watermark and stays unread.
 const readFirst=await gateway(),respondAfter=await gateway();
 try{
  await readFirst.query('BEGIN');await mark(readFirst);
  let settled=false;const response=respond(respondAfter,1,randomUUID(),'Visible reply after read').finally(()=>{settled=true;});
  await delay(60);assert.equal(settled,false,'response waits while mark-read holds the shared lock');
  await readFirst.query('COMMIT');await response;
  assert.equal((await page(respondAfter)).unreadCount,1,'response after read remains unread');
 }catch(error){await readFirst.query('ROLLBACK').catch(()=>{});throw error;}finally{await release(readFirst);await release(respondAfter);}

 // If response publication obtains the lock first, mark-read must wait and
 // write a watermark after publication, so that notice is marked read.
 const responseFirst=await gateway(),readAfter=await gateway();
 try{
  await responseFirst.query('BEGIN');await respond(responseFirst,2,randomUUID(),'Second visible reply');
  let settled=false;const read=mark(readAfter).finally(()=>{settled=true;});
  await delay(60);assert.equal(settled,false,'mark-read waits while response publication holds the shared lock');
  await responseFirst.query('COMMIT');await read;
  const result=await page(readAfter);assert.equal(result.unreadCount,0);assert.equal(result.notifications[0].read,true);
 }catch(error){await responseFirst.query('ROLLBACK').catch(()=>{});throw error;}finally{await release(responseFirst);await release(readAfter);}
});
