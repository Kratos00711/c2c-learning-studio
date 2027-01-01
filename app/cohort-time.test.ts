import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import test from 'node:test';
import {localSessionTime,sessionTimeInput,validSessionRange} from './cohort-time.ts';
test('session input rejects invalid calendar times, explicit offsets and unsupported years',()=>{
 for(const value of ['','2090-02-30T10:00','2090-01-01T25:00','2090-01-01T09:00Z','1990-01-01T09:00','2200-01-01T09:00'])assert.equal(localSessionTime(value),null);
 assert.ok(localSessionTime('2088-02-29T09:00'));
 const instant='2090-06-01T09:23:45.123Z';assert.equal(localSessionTime(sessionTimeInput(instant)),instant);
});
test('session input converts device timezone to UTC and rejects DST gaps',()=>{
 const run=(tz:string,value:string)=>execFileSync(process.execPath,['--experimental-strip-types','--input-type=module','-e',`import {localSessionTime} from './app/cohort-time.ts'; console.log(JSON.stringify(localSessionTime(${JSON.stringify(value)})));`],{encoding:'utf8',env:{...process.env,TZ:tz}}).trim();
 assert.equal(run('Asia/Kolkata','2090-01-01T09:00'),'"2090-01-01T03:30:00.000Z"');
 assert.equal(run('America/New_York','2026-03-08T02:30'),'null');
});
test('session duration requires a positive interval of at most 24 hours',()=>{
 assert.equal(validSessionRange('2090-01-01T00:00:00.000Z','2090-01-02T00:00:00.000Z'),true);
 for(const end of ['2090-01-01T00:00:00.000Z','2089-12-31T23:59:59.999Z','2090-01-02T00:00:00.001Z'])assert.equal(validSessionRange('2090-01-01T00:00:00.000Z',end),false);
 assert.equal(validSessionRange(null,'2090-01-01T00:00:00.000Z'),false);
});
