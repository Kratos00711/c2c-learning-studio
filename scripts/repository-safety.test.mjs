import assert from 'node:assert/strict';
import {test} from 'node:test';
import {unsafeTrackedPaths,workflowProblems} from './check-repository-safety.mjs';
test('tracked secrets are rejected in nested/case-varied paths while source API routes stay public',()=>{
 const bad=['.env.local','app/.env.production','keys/private.KEY','credentials.json','service-account-dev.json','dump.backup','capture.har','.npmrc'];
 assert.deepEqual(unsafeTrackedPaths([...bad,'.env.example','app/api/auth/sign-in/route.ts','supabase/migrations/example.sql']),bad);
});
test('CI enforces immutable actions, public standard runners and no stored credentials or storage',()=>{
 const good='on: pull_request\njobs:\n  test:\n    runs-on: ubuntu-latest\n    steps:\n      - uses: actions/checkout@'+'a'.repeat(40);assert.deepEqual(workflowProblems(good),[]);
 for(const source of ['- uses: actions/checkout@v4','runs-on: self-hosted','runs-on: ubuntu-8-cores','on: pull_request_target','token: $'+'{{ secrets.PRIVATE_KEY }}','- uses: actions/upload-artifact@'+'a'.repeat(40),'    cache: npm'])assert.ok(workflowProblems(source).length,source);
});
