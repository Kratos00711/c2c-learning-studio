import test from 'node:test';
import assert from 'node:assert/strict';
import {handle,type Deps,type Input} from './core.ts';
import {databaseCommands} from './adapters.ts';
const id=(n:number)=>`00000000-0000-0000-0000-${String(n).padStart(12,'0')}`;
const origin='http://localhost:3000';
const input:Input={route:'submit',method:'POST',origin,authorization:'Bearer test.token',body:{orgId:id(1),attemptId:id(2),optionId:id(3)}};
function setup(){const calls:unknown[][]=[]; const deps:Deps={
 authenticate:async t=>{calls.push(['auth',t]);return id(99)},
 takeBudget:async(r,s)=>{calls.push(['limit',r,s]);return true},
 readOptions:async(s,c)=>{calls.push(['read',s,c]);return [{option_id:id(3),label:'Option A',is_correct:true} as any]},
 submitAnswer:async(s,c)=>{calls.push(['submit',s,c]);return id(2)}
};return {deps,calls};}
test('valid submission uses server identity, preauth and user budgets before command',async()=>{const {deps,calls}=setup();const r=await handle(input,deps,origin);assert.equal(r.status,200);assert.deepEqual(r.body,{receipt:id(2)});assert.deepEqual(calls,[['limit','preauth',null],['auth','test.token'],['limit','submit',id(99)],['submit',id(99),input.body]]);});
for(const [name,patch,status] of [
 ['forged actor',{body:{...(input.body as object),subject:id(7)}},400],
 ['forged role',{body:{...(input.body as object),role:'admin'}},400],
 ['invalid uuid',{body:{...(input.body as object),orgId:'x'}},400],
 ['missing token',{authorization:null},401],['cross origin',{origin:'https://evil.example'},403],['no origin',{origin:null},403],['method',{method:'GET'},405],['array',{body:[]},400],['unknown route',{route:'admin'},404]
] as const){test(name,async()=>{const {deps,calls}=setup();assert.equal((await handle({...input,...patch} as Input,deps,origin)).status,status);assert.equal(calls.length,0);});}
test('invalid identity never reaches command',async()=>{const {deps,calls}=setup();deps.authenticate=async()=>null;assert.equal((await handle(input,deps,origin)).status,401);assert.equal(calls.length,1);});
test('global limit denies before auth',async()=>{const {deps,calls}=setup();deps.takeBudget=async()=>false;assert.equal((await handle(input,deps,origin)).status,429);assert.equal(calls.length,0);});
test('user limit denies before command',async()=>{const {deps,calls}=setup();deps.takeBudget=async r=>r==='preauth';assert.equal((await handle(input,deps,origin)).status,429);assert.equal(calls.length,1);});
test('limiter failure fails closed',async()=>{const {deps,calls}=setup();deps.takeBudget=async()=>{throw Error('db')};assert.equal((await handle(input,deps,origin)).status,503);assert.equal(calls.length,0);});
test('private answer fields removed even if adapter returns extra fields',async()=>{const {deps}=setup();const r=await handle({...input,route:'read',body:{orgId:id(1),quizId:id(2),questionId:id(3)}},deps,origin);assert.deepEqual(r.body,{options:[{optionId:id(3),label:'Option A'}]});});
for(const [code,status] of [['42501',403],['22023',400],['55000',409],['XX000',503]] as const){test(`SQL ${code} mapped without leaking details`,async()=>{const {deps}=setup();deps.submitAnswer=async()=>{throw {code,message:'private answer key'}};const r=await handle(input,deps,origin);assert.equal(r.status,status);assert.ok(!JSON.stringify(r).includes('private'));});}
test('db adapter uses fixed parameterized SQL and separate queries',async()=>{const calls:unknown[][]=[];const d=databaseCommands(async(sql,params)=>{calls.push([sql,params]);return {rows:[{allowed:true,receipt:id(2)}]}});await d.takeBudget('preauth',null);await d.takeBudget('submit',id(99));await d.submitAnswer(id(99),{orgId:id(1),attemptId:id(2),optionId:id(3)});assert.equal(calls.length,3);assert.ok((calls[2][0] as string).includes('$4::uuid'));assert.deepEqual(calls[2][1],[id(99),id(1),id(2),id(3)]);});
