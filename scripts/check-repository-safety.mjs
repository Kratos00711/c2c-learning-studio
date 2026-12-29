import assert from 'node:assert/strict';
import fs from 'node:fs';
import {execFileSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';
import {parseEnv} from 'node:util';

export function unsafeTrackedPaths(paths){
 return paths.filter(path=>{
  const name=path.split('/').at(-1).toLowerCase();
  return (name.startsWith('.env')&&path!=='.env.example')||/\.(pem|key|p12|pfx|jks|dump|backup|har)$/i.test(name)||['credentials.json','service-account.json','api-keys.json','.npmrc'].includes(name)||/^service-account.*\.json$/.test(name);
 });
}
export function workflowProblems(source){
 const problems=[];
 if(/pull_request_target/.test(source))problems.push('Privileged PR trigger is forbidden');
 if(/secrets\./.test(source))problems.push('Hosted secrets are forbidden in public development CI');
 if(/actions\/(cache|upload-artifact)@/.test(source)||/^\s+cache:/m.test(source))problems.push('Persistent CI cache/artifact storage is disabled');
 for(const line of source.split('\n')){
  const action=/^\s*-?\s*uses:\s*([^\s#]+)/.exec(line)?.[1];
  if(action&&!/^[a-zA-Z0-9_.-]+\/[a-zA-Z0-9_./-]+@[a-f0-9]{40}$/.test(action))problems.push('Action must use an immutable full commit SHA');
  const runner=/^\s*runs-on:\s*(.+)$/.exec(line)?.[1];
  if(runner&&runner.trim()!=='ubuntu-latest')problems.push('Only standard public ubuntu-latest runners are allowed');
 }
 return problems;
}
export function checkRepository(){
 const tracked=execFileSync('git',['ls-files','-z'],{encoding:'utf8'}).split('\0').filter(Boolean);
 assert.deepEqual(unsafeTrackedPaths(tracked),[],'Private credential/dump paths must not be tracked');
 const env=parseEnv(fs.readFileSync('.env.example','utf8'));
 for(const [name,value] of Object.entries(env))assert.ok(!value||(name==='VENTURE_ORIGIN'&&value==='http://localhost:3000'),'Environment examples must contain placeholders only');
 for(const path of ['.env.local','.env.preview.local','.env.staging-admin.local','.env.staging-auth.local'])assert.equal(execFileSync('git',['check-ignore',path],{encoding:'utf8'}).trim(),path,'Private environments must remain ignored');
 const workflows=tracked.filter(path=>/^\.github\/workflows\/.+\.ya?ml$/.test(path));assert.ok(workflows.length);
 for(const path of workflows)assert.deepEqual(workflowProblems(fs.readFileSync(path,'utf8')),[],path+' violates repository CI rules');
 console.log('PASS: tracked credential paths, placeholder env, private ignores and pinned/free/no-secret CI policy');
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url)checkRepository();
