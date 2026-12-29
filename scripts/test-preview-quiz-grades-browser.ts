import assert from 'node:assert/strict';
import {spawn,type ChildProcess} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
import {chromium,expect,type Browser} from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import {Client} from 'pg';
import {syntheticAdminConfig,syntheticGatewayPassword} from './synthetic-config.ts';
import {previewTotp} from './preview-totp.ts';
import {attachSafeDiagnostics} from './safe-test-server-diagnostics.ts';
const config=syntheticAdminConfig();syntheticGatewayPassword(process.env.VENTURE_DATABASE_URL??'');
const {VENTURE_PREVIEW_EMAIL:email,VENTURE_PREVIEW_PASSWORD:password,VENTURE_PREVIEW_SUBJECT:subject,VENTURE_PREVIEW_TOTP_SECRET:secret}=process.env;
assert.ok(email&&email.startsWith('preview-')&&email.endsWith('@example.test')&&password&&subject&&secret);
const org=randomUUID(),course=randomUUID(),learner=randomUUID(),learnerSubject=randomUUID(),helper=randomUUID(),helperSubject=randomUUID();
const courseTitle='Quiz release browser '+course,title='Release browser quiz '+course.slice(0,8),origin='http://127.0.0.1:54826';
const owner=new Client(config);let author:string|undefined,attempt:string|undefined,ownAttempt:string|undefined;
const gatewayUrl=new URL(process.env.VENTURE_DATABASE_URL!);
const fixture=new Client({...config,port:Number(gatewayUrl.port),user:gatewayUrl.username,password:syntheticGatewayPassword(process.env.VENTURE_DATABASE_URL!)});
let server:ChildProcess|undefined,browser:Browser|undefined,seeded=false,stage='fixture setup';
let cleanSession:(()=>Promise<void>)|undefined;
try{
 assert.equal(await fetch(origin,{signal:AbortSignal.timeout(1000)}).then(()=>true,()=>false),false,'Test port occupied');
 await owner.connect();author=(await owner.query('SELECT person_id FROM venture_data.people WHERE auth_subject=$1',[subject])).rows[0]?.person_id;assert.ok(author);
 await owner.query('BEGIN');
 await owner.query('INSERT INTO venture_data.organizations(org_id) VALUES($1)',[org]);
 await owner.query("INSERT INTO venture_data.people(person_id,auth_subject,eligible_until) VALUES($1,$2,now()+interval '1 day'),($3,$4,now()+interval '1 day')",[learner,learnerSubject,helper,helperSubject]);
 await owner.query('INSERT INTO venture_data.org_members(org_id,person_id,can_author) VALUES($1,$2,true),($1,$3,true)',[org,author,helper]);
 await owner.query('INSERT INTO venture_data.courses(org_id,course_id,title) VALUES($1,$2,$3)',[org,course,courseTitle]);
 await owner.query('INSERT INTO venture_data.course_staff(org_id,course_id,person_id,can_grade) VALUES($1,$2,$3,true),($1,$2,$4,true)',[org,course,author,helper]);
 await owner.query('INSERT INTO venture_data.enrollments(org_id,course_id,person_id) VALUES($1,$2,$3),($1,$2,$4)',[org,course,author,learner]);
 await owner.query('COMMIT');seeded=true;await fixture.connect();
 const quiz=(await fixture.query("SELECT venture_cmd.create_studio_quiz($1,$2,$3,$4,'Prompt',ARRAY['A','B'],0) AS id",[subject,org,course,title])).rows[0].id;
 const option=(await owner.query('SELECT correct_option_id AS id FROM venture_secret.answer_keys WHERE org_id=$1 AND quiz_id=$2',[org,quiz])).rows[0].id;
 for(const actor of [learnerSubject,subject]){
  const id=(await fixture.query("SELECT venture_cmd.start_studio_quiz($1,$2,$3)->>'attemptId' AS id",[actor,org,quiz])).rows[0].id;
  await fixture.query('SELECT venture_cmd.submit_answer($1,$2,$3,$4)',[actor,org,id,option]);if(actor===subject)ownAttempt=id;else attempt=id;
 }
 const env={...process.env,VENTURE_ORIGIN:origin,NEXT_TELEMETRY_DISABLED:'1'};
 for(const key of Object.keys(env))if(key.startsWith('VENTURE_PREVIEW_')||key.startsWith('VENTURE_STAGING_'))delete env[key as keyof typeof env];
 server=spawn(process.execPath,['node_modules/next/dist/bin/next','start','-H','127.0.0.1','-p','54826'],{env,stdio:['ignore','ignore','pipe']});attachSafeDiagnostics(server);
 for(let n=0;n<60;n++){if(await fetch(origin+'/studio').then(r=>r.ok,()=>false))break;await delay(500);}
 browser=await chromium.launch({channel:'msedge',headless:true});const context=await browser.newContext({viewport:{width:1280,height:900}});
 await context.route('**/*',route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());
 const page=await context.newPage();page.setDefaultTimeout(20_000);await page.goto(origin+'/studio');
 cleanSession=async()=>{const response=await page.request.post(origin+'/api/auth/sign-out',{headers:{Origin:origin,'Content-Type':'application/json','X-Venture-Request':'1'},data:{},timeout:10_000});assert.equal(response.status(),200);};
 const account=page.getByRole('region',{name:'Workspace access'}),status=account.locator('[data-account-status]');
 stage='staff MFA sign-in';await delay(30_000-Date.now()%30_000+500);
 await account.getByLabel('Email',{exact:true}).fill(email);await account.getByLabel('Password',{exact:true}).fill(password);
 await account.getByLabel('Authenticator code for staff and admins').fill(previewTotp(secret));
 await account.getByRole('button',{name:'Sign in',exact:true}).click();await expect(status).toHaveText('Signed in.',{timeout:30_000});
 const access=account.locator('form').filter({has:page.getByRole('heading',{name:'Check workspace access'})});
 await access.getByRole('combobox').first().selectOption('organisation');await access.getByRole('button',{name:'Find my organisations'}).click();await expect(status).toHaveText('Choose an available organisation.');
 await access.locator('select[name="organisation"]').selectOption(org);await access.getByRole('button',{name:'Check access'}).click();
 const nav=page.getByRole('navigation',{name:'Organisation workspace navigation'});await nav.getByRole('button',{name:'Review',exact:true}).click();
 await page.getByRole('button',{name:'Load my courses',exact:true}).click();
 const review=page.getByRole('region',{name:'Quiz grade review'});await review.getByLabel('Quiz review course',{exact:true}).selectOption(course);
 await review.getByRole('button',{name:'Load quiz grade reviews',exact:true}).click();
 const releaseButton=review.getByRole('button',{name:'Release score for attempt '+attempt,exact:true});await expect(releaseButton).toBeVisible();
 stage='real release commit with lost response';const requests:unknown[]=[];
 await page.route('**/api/workflow/releaseQuizGrade',async route=>{requests.push(route.request().postDataJSON());if(requests.length===1){const r=await route.fetch();if(r.status()!==200)return route.fulfill({response:r});return route.fulfill({status:503,json:{error:'temporarily_unavailable'}});}await route.continue();});
 page.once('dialog',dialog=>dialog.accept());await releaseButton.click();await expect(review.getByRole('button',{name:'Retry same quiz grade release',exact:true})).toBeEnabled();
 await expect(review.getByLabel('Quiz review course',{exact:true})).toBeDisabled();
 await nav.getByRole('button',{name:'Build',exact:true}).click();await nav.getByRole('button',{name:'Review',exact:true}).click();
 await page.getByRole('button',{name:'Account and workspace',exact:true}).click();page.once('dialog',dialog=>dialog.dismiss());await account.getByRole('button',{name:'Sign out',exact:true}).click();await expect(nav).toBeVisible();await page.getByRole('button',{name:'Account and workspace',exact:true}).click();
 await review.getByRole('button',{name:'Retry same quiz grade release',exact:true}).click();await expect(review.getByRole('status')).toHaveText('Quiz score released to the student.');assert.equal(requests.length,2);assert.deepEqual(requests[0],requests[1]);await page.unroute('**/api/workflow/releaseQuizGrade');
 assert.equal((await owner.query('SELECT count(*)::int AS n FROM venture_audit.quiz_release_events WHERE org_id=$1 AND attempt_id=$2',[org,attempt])).rows[0].n,1);
 console.log('ok - real score release/lost-response retry is idempotent; unconfirmed release guards tab/workspace/sign-out state');
 stage='real review pagination';
 for(let n=0;n<20;n++){
  const q=(await fixture.query("SELECT venture_cmd.create_studio_quiz($1,$2,$3,$4,'Prompt',ARRAY['A','B'],0) AS id",[subject,org,course,'Paged browser quiz '+n])).rows[0].id;
  const o=(await owner.query('SELECT correct_option_id AS id FROM venture_secret.answer_keys WHERE org_id=$1 AND quiz_id=$2',[org,q])).rows[0].id;
  const a=(await fixture.query("SELECT venture_cmd.start_studio_quiz($1,$2,$3)->>'attemptId' AS id",[learnerSubject,org,q])).rows[0].id;
  await fixture.query('SELECT venture_cmd.submit_answer($1,$2,$3,$4)',[learnerSubject,org,a,o]);
 }
 await review.getByRole('button',{name:'Load quiz grade reviews',exact:true}).click();await expect(review.locator('li')).toHaveCount(20);
 await review.getByRole('button',{name:'Load more quiz reviews',exact:true}).click();await expect(review.locator('li')).toHaveCount(21);await expect(review.getByRole('button',{name:'Load more quiz reviews',exact:true})).toHaveCount(0);
 await page.setViewportSize({width:390,height:844});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
 const reviewViolations=(await new AxeBuilder({page}).include('section[aria-label="Quiz grade review"]').withTags(['wcag2a','wcag2aa','wcag21a','wcag21aa']).analyze()).violations.map(v=>v.id);
 assert.deepEqual(reviewViolations,[],'Quiz grade review accessibility violations: '+reviewViolations.join(', '));
 console.log('ok - real review pagination reaches final page; mobile width and accessibility passed');
 stage='student released-score privacy and refresh';
 await page.getByRole('button',{name:'Account and workspace',exact:true}).click();await access.getByRole('combobox').first().selectOption('student');await access.getByRole('button',{name:'Find my organisations'}).click();await expect(status).toHaveText('Choose an available organisation.');await access.locator('select[name="organisation"]').selectOption(org);await access.getByRole('button',{name:'Check access'}).click();
 await page.getByRole('navigation',{name:'Student workspace navigation'}).getByRole('button',{name:'Learn',exact:true}).click();await page.getByRole('button',{name:'Open '+courseTitle,exact:true}).click();
 const grades=page.getByRole('region',{name:'Released quiz grades'});await expect(grades.getByText('No quiz scores have been released for this course.',{exact:true})).toBeVisible();
 await fixture.query('SELECT venture_cmd.release_quiz_grade($1,$2,$3)',[helperSubject,org,ownAttempt]);await grades.getByRole('button',{name:'Refresh quiz grades',exact:true}).click();await expect(grades.getByText('Score: 100%',{exact:true})).toBeVisible();await expect(grades.locator('li')).toHaveCount(1);
 assert.deepEqual((await new AxeBuilder({page}).include('section[aria-label="Released quiz grades"]').withTags(['wcag2a','wcag2aa','wcag21a','wcag21aa']).analyze()).violations.map(v=>v.id),[]);
 await page.route('**/api/workflow/studentQuizGradePage',route=>route.fulfill({status:403,json:{error:'not_permitted'}}),{times:1});await grades.getByRole('button',{name:'Refresh quiz grades',exact:true}).click();await expect(grades.getByRole('alert')).toHaveText('You do not have permission for this action.');await expect(grades.locator('li')).toHaveCount(0);
 console.log('ok - student sees no unreleased or other-learner scores; explicit release appears on refresh; denied read clears grades; mobile accessibility passed');
 await page.getByRole('button',{name:'Account and workspace',exact:true}).click();await account.getByRole('button',{name:'Sign out',exact:true}).click();await expect(status).toHaveText('Signed out.');
}catch(error){console.error('Synthetic quiz grade browser failed during '+stage+'; credentials omitted.');if(error instanceof Error&&!stage.includes('sign-in'))console.error(error.message.split('\n').slice(0,3).join(' '));process.exitCode=1;}
finally{
 if(cleanSession)try{await cleanSession();}catch{console.error('Browser session revocation cleanup was not confirmed.');process.exitCode=1;}
 await browser?.close().catch(()=>{});server?.kill();
 if(seeded)try{
  await owner.query('BEGIN');assert.equal((await owner.query('SELECT course_id FROM venture_data.courses WHERE org_id=$1 AND course_id=$2 AND title=$3 FOR UPDATE',[org,course,courseTitle])).rowCount,1);
  assert.equal((await owner.query('SELECT count(*)::int AS n FROM venture_data.courses WHERE org_id=$1',[org])).rows[0].n,1);
  assert.equal((await owner.query('SELECT count(*)::int AS n FROM venture_data.org_members WHERE org_id=$1 AND person_id NOT IN($2,$3)',[org,author,helper])).rows[0].n,0);
  assert.equal((await owner.query('SELECT count(*)::int AS n FROM venture_data.attempts WHERE org_id=$1 AND person_id NOT IN($2,$3)',[org,author,learner])).rows[0].n,0);
  for(const table of ['venture_audit.quiz_release_events','venture_data.quiz_grade_releases','venture_audit.submission_events','venture_secret.graded_answers','venture_data.attempts','venture_secret.answer_keys','venture_data.options','venture_data.studio_quizzes','venture_data.questions','venture_data.quizzes','venture_data.enrollments','venture_data.course_staff','venture_data.courses','venture_data.org_members','venture_data.organizations'])await owner.query('DELETE FROM '+table+' WHERE org_id=$1',[org]);
  assert.equal((await owner.query('DELETE FROM venture_data.people WHERE (person_id=$1 AND auth_subject=$2) OR (person_id=$3 AND auth_subject=$4)',[learner,learnerSubject,helper,helperSubject])).rowCount,2);await owner.query('COMMIT');console.log('ok - exact disposable quiz-grade browser organisation, people, attempts, releases and audit removed');
 }catch{await owner.query('ROLLBACK').catch(()=>{});console.error('Targeted quiz-grade fixture cleanup failed; inspect before rerun.');process.exitCode=1;}
 await fixture.end().catch(()=>{});await owner.end().catch(()=>{});
}
