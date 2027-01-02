import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { Pool } from 'pg';

const pool = new Pool({ host:'127.0.0.1',port:Number(process.env.VENTURE_TEST_PG_PORT??5432),database:'venture_test_local',user:'postgres',password:process.env.VENTURE_TEST_PG_PASSWORD,ssl:false,max:5,connectionTimeoutMillis:2000,statement_timeout:5000,query_timeout:7000 });
const org=randomUUID(),course=randomUUID(),student=randomUUID(),admin=randomUUID(),ticket=randomUUID();
let seeded=false;
async function gateway(){const client=await pool.connect();await client.query('SET ROLE venture_gateway');return client;}
async function release(client){await client.query('RESET ROLE').then(()=>client.release(),()=>client.release(true));}
async function create(client,request=ticket){return (await client.query("SELECT venture_cmd.create_support_request($1,$2,'student',$3,'support','Concurrency request','Test the support retry lock.') AS result",[student,org,request])).rows[0].result;}
async function respond(client,request,state,response){return (await client.query('SELECT venture_cmd.respond_support_request($1,$2,1,$3,$4,$5) AS result',[admin,ticket,request,state,response])).rows[0].result;}

before(async()=>{
 const owner=await pool.connect();try{
  const {rows:[check]}=await owner.query("SELECT current_database()='venture_test_local' AND current_setting('is_superuser')='on' AND inet_server_addr()='127.0.0.1'::inet AS safe");assert.ok(check.safe,'Disposable loopback database required');
  await owner.query('BEGIN');await owner.query('INSERT INTO venture_data.organizations(org_id,approval_state) VALUES($1,\'approved\')',[org]);
  await owner.query('INSERT INTO venture_data.people(person_id,auth_subject,eligible_until) VALUES($1,$1,clock_timestamp()+interval \'1 day\'),($2,$2,clock_timestamp()+interval \'1 day\')',[student,admin]);
  await owner.query('INSERT INTO venture_data.courses(org_id,course_id,title) VALUES($1,$2,\'Support concurrency\')',[org,course]);
  await owner.query('INSERT INTO venture_data.enrollments(org_id,course_id,person_id) VALUES($1,$2,$3)',[org,course,student]);
  await owner.query('INSERT INTO venture_data.platform_admins(person_id,active) VALUES($1,true)',[admin]);
  await owner.query('COMMIT');seeded=true;
 }catch(error){await owner.query('ROLLBACK');throw error;}finally{owner.release();}
});
after(async()=>{try{if(seeded){const owner=await pool.connect();try{await owner.query('BEGIN');await owner.query('DELETE FROM venture_audit.support_request_events WHERE ticket_id=$1',[ticket]);await owner.query('DELETE FROM venture_data.support_requests WHERE ticket_id=$1',[ticket]);await owner.query('DELETE FROM venture_data.platform_admins WHERE person_id=$1',[admin]);await owner.query('DELETE FROM venture_data.enrollments WHERE org_id=$1',[org]);await owner.query('DELETE FROM venture_data.courses WHERE org_id=$1',[org]);await owner.query('DELETE FROM venture_data.organizations WHERE org_id=$1',[org]);await owner.query('DELETE FROM venture_data.people WHERE person_id=ANY($1::uuid[])',[[student,admin]]);await owner.query('COMMIT');}catch(error){await owner.query('ROLLBACK');throw error;}finally{owner.release();}}}finally{await pool.end();}});

test('concurrent identical support submissions create one private ticket',async()=>{
 const a=await gateway(),b=await gateway();try{const results=await Promise.all([create(a),create(b)]);assert.equal(results[0].ticketId,ticket);assert.equal(results[1].ticketId,ticket);assert.equal((await pool.query('SELECT count(*)::int AS n FROM venture_data.support_requests WHERE ticket_id=$1',[ticket])).rows[0].n,1);assert.equal((await pool.query('SELECT count(*)::int AS n FROM venture_audit.support_request_events WHERE ticket_id=$1 AND action=\'submitted\'',[ticket])).rows[0].n,1);}finally{await Promise.all([release(a),release(b)]);}
});

test('concurrent admin responses serialize on support request version',async()=>{
 const a=await gateway(),b=await gateway();try{const results=await Promise.allSettled([respond(a,randomUUID(),'in_progress','We are checking this.'),respond(b,randomUUID(),'resolved','Resolved by another reviewer.')]);assert.equal(results.filter(item=>item.status==='fulfilled').length,1);assert.equal(results.filter(item=>item.status==='rejected'&&item.reason?.code==='55000').length,1);assert.equal((await pool.query('SELECT version FROM venture_data.support_requests WHERE ticket_id=$1',[ticket])).rows[0].version,2);assert.equal((await pool.query('SELECT count(*)::int AS n FROM venture_audit.support_request_events WHERE ticket_id=$1 AND action=\'responded\'',[ticket])).rows[0].n,1);}finally{await Promise.all([release(a),release(b)]);}
});
