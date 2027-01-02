import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { Pool } from 'pg';

const pool = new Pool({ host:'127.0.0.1',port:Number(process.env.VENTURE_TEST_PG_PORT??5432),database:'venture_test_local',user:'postgres',password:process.env.VENTURE_TEST_PG_PASSWORD,ssl:false,max:5,connectionTimeoutMillis:2000,statement_timeout:5000,query_timeout:7000 });
const admin=randomUUID(),subject=randomUUID(),target=randomUUID(),revokedTarget=randomUUID(),actorRaceTarget=randomUUID(),request=randomUUID();
let seeded=false;
async function gateway(){const client=await pool.connect();await client.query('SET ROLE venture_gateway');return client;}
async function release(client){await client.query('RESET ROLE').then(()=>client.release(),()=>client.release(true));}
async function renew(client,person,requestId,days,reason='Concurrency eligibility check'){
 return (await client.query('SELECT venture_cmd.admin_renew_person_eligibility($1,$2,$3,$4,$5) AS result',[subject,person,requestId,days,reason])).rows[0].result;
}
async function waitForBlock(client,pid){const end=Date.now()+3000;while(Date.now()<end){if((await client.query('SELECT cardinality(pg_blocking_pids($1))>0 AS blocked',[pid])).rows[0].blocked)return;await delay(20);}throw new Error('Expected eligibility-renewal lock wait');}

before(async()=>{
 const owner=await pool.connect();try{
  assert.ok((await owner.query("SELECT current_database()='venture_test_local' AND current_setting('is_superuser')='on' AND inet_server_addr()='127.0.0.1'::inet AS safe")).rows[0].safe,'Disposable loopback database required');
  await owner.query('BEGIN');
  await owner.query("INSERT INTO venture_data.people(person_id,auth_subject,eligible_until) VALUES($1,$2,clock_timestamp()+interval '1 day'),($3,$3,clock_timestamp()+interval '1 day'),($4,$4,clock_timestamp()+interval '1 day'),($5,$5,clock_timestamp()+interval '1 day')",[admin,subject,target,revokedTarget,actorRaceTarget]);
  await owner.query('INSERT INTO venture_data.platform_admins(person_id,active) VALUES($1,true)',[admin]);
  await owner.query('COMMIT');seeded=true;
 }catch(error){await owner.query('ROLLBACK');throw error;}finally{owner.release();}
});
after(async()=>{try{if(seeded){const owner=await pool.connect();try{await owner.query('BEGIN');await owner.query('DELETE FROM venture_audit.person_eligibility_events WHERE actor=$1 OR target_person=ANY($2::uuid[])',[admin,[target,revokedTarget,actorRaceTarget]]);await owner.query('DELETE FROM venture_data.platform_admins WHERE person_id=$1',[admin]);await owner.query('DELETE FROM venture_data.people WHERE person_id=ANY($1::uuid[])',[[admin,target,revokedTarget,actorRaceTarget]]);await owner.query('COMMIT');}catch(error){await owner.query('ROLLBACK');throw error;}finally{owner.release();}}}finally{await pool.end();}});

test('concurrent identical eligibility renewals write one audit row and replay',async()=>{
 const a=await gateway(),b=await gateway();try{const results=await Promise.all([renew(a,target,request,90),renew(b,target,request,90)]);assert.equal(results[0].eligibleUntil,results[1].eligibleUntil);assert.equal(results.filter(item=>item.replayed).length,1);assert.equal((await pool.query('SELECT count(*)::int AS n FROM venture_audit.person_eligibility_events WHERE request_id=$1',[request])).rows[0].n,1);}finally{await Promise.all([release(a),release(b)]);}
});

test('different concurrent eligibility requests serialize without shortening expiry',async()=>{
 const a=await gateway(),b=await gateway(),first=randomUUID(),second=randomUUID();try{
  const results=await Promise.all([renew(a,target,first,30),renew(b,target,second,90)]);assert.equal(results.length,2);
  const {rows:[state]}=await pool.query('SELECT eligible_until>clock_timestamp()+interval \'89 days\' AS long_enough FROM venture_data.people WHERE person_id=$1',[target]);assert.equal(state.long_enough,true);
  assert.equal((await pool.query('SELECT count(*)::int AS n FROM venture_audit.person_eligibility_events WHERE request_id=ANY($1::uuid[])',[[first,second]])).rows[0].n,2);
 }finally{await Promise.all([release(a),release(b)]);}
});

test('renewal rechecks target activity after waiting for the account lock',async()=>{
 const reader=await gateway(),owner=await pool.connect();try{
  await owner.query('BEGIN');await owner.query('SELECT person_id FROM venture_data.people WHERE person_id=$1 FOR UPDATE',[revokedTarget]);
  const pid=(await reader.query('SELECT pg_backend_pid() AS pid')).rows[0].pid;
  const pending=assert.rejects(renew(reader,revokedTarget,randomUUID(),30),{code:'42501'});void pending.catch(()=>{});
  await waitForBlock(owner,pid);await owner.query('UPDATE venture_data.people SET active=false WHERE person_id=$1',[revokedTarget]);await owner.query('COMMIT');await pending;
 }finally{await owner.query('ROLLBACK').catch(()=>{});await owner.query('UPDATE venture_data.people SET active=true WHERE person_id=$1',[revokedTarget]);await release(reader);owner.release();}
});

test('renewal rechecks administrator access after waiting for the account lock',async()=>{
 const reader=await gateway(),owner=await pool.connect();try{
  await owner.query('BEGIN');await owner.query('SELECT person_id FROM venture_data.people WHERE person_id=$1 FOR UPDATE',[actorRaceTarget]);
  const pid=(await reader.query('SELECT pg_backend_pid() AS pid')).rows[0].pid;
  const pending=assert.rejects(renew(reader,actorRaceTarget,randomUUID(),30),{code:'42501'});void pending.catch(()=>{});
  await waitForBlock(owner,pid);await owner.query('UPDATE venture_data.people SET active=false WHERE person_id=$1',[admin]);await owner.query('UPDATE venture_data.platform_admins SET active=false WHERE person_id=$1',[admin]);await owner.query('COMMIT');await pending;
 }finally{await owner.query('ROLLBACK').catch(()=>{});await owner.query('UPDATE venture_data.people SET active=true WHERE person_id=$1',[admin]);await owner.query('UPDATE venture_data.platform_admins SET active=true WHERE person_id=$1',[admin]);await release(reader);owner.release();}
});
