import assert from 'node:assert/strict';
import {spawn,type ChildProcess} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
import {chromium,expect,type Browser} from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import {Client} from 'pg';
import {syntheticAdminConfig,syntheticGatewayPassword} from './synthetic-config.ts';
import {attachSafeDiagnostics} from './safe-test-server-diagnostics.ts';
import {lessonRevisionsEnabled} from '../app/lesson-revisions.ts';
const config=syntheticAdminConfig();syntheticGatewayPassword(process.env.VENTURE_DATABASE_URL??'');
const {VENTURE_PREVIEW_EMAIL:email,VENTURE_PREVIEW_PASSWORD:password,VENTURE_PREVIEW_SUBJECT:subject}=process.env;
assert.ok(email&&email.startsWith('preview-')&&email.endsWith('@example.test')&&password&&subject);assert.equal(lessonRevisionsEnabled,true);
const org=randomUUID(),course=randomUUID(),ids=Array.from({length:126},(_,n)=>org.slice(0,24)+String(n+1).padStart(12,'0')),target=ids[30],origin='http://127.0.0.1:54830';
const owner=new Client(config);let person:string|undefined,seeded=false,server:ChildProcess|undefined,browser:Browser|undefined,cleanSession:(()=>Promise<void>)|undefined,stage='fixture setup';
try{
 assert.equal(await fetch(origin,{signal:AbortSignal.timeout(1000)}).then(()=>true,()=>false),false,'Test port occupied');
 await owner.connect();person=(await owner.query('SELECT person_id FROM venture_data.people WHERE auth_subject=$1',[subject])).rows[0]?.person_id;assert.ok(person);
 await owner.query('BEGIN');await owner.query('INSERT INTO venture_data.organizations(org_id) VALUES($1)',[org]);
 await owner.query('INSERT INTO venture_data.courses(org_id,course_id,title) VALUES($1,$2,$3)',[org,course,'Lesson navigation browser '+org]);
 await owner.query('INSERT INTO venture_data.enrollments(org_id,course_id,person_id) VALUES($1,$2,$3)',[org,course,person]);
 await owner.query("INSERT INTO venture_data.course_lessons(org_id,course_id,lesson_id,title,content,created_at) SELECT $1,$2,id,'Ordered lesson '||n,'Synthetic ordered lesson content','2026-01-01'::timestamptz+((n-1)/3)*interval '1 second' FROM unnest($3::uuid[]) WITH ORDINALITY item(id,n)",[org,course,ids]);
 await owner.query("INSERT INTO venture_data.lesson_published_revisions(org_id,course_id,lesson_id,version,title,content,published_by) VALUES($1,$2,$3,2,'Late revised lesson 31','Current revision content',$4)",[org,course,target,person]);
 await owner.query('INSERT INTO venture_data.lesson_progress(org_id,course_id,lesson_id,person_id) SELECT $1,$2,unnest($3::uuid[]),$4',[org,course,ids.slice(0,30),person]);
 await owner.query('COMMIT');seeded=true;
 const env={...process.env,VENTURE_ORIGIN:origin,NEXT_TELEMETRY_DISABLED:'1'};for(const key of Object.keys(env))if(key.startsWith('VENTURE_PREVIEW_')||key.startsWith('VENTURE_STAGING_'))delete env[key as keyof typeof env];
 server=spawn(process.execPath,['node_modules/next/dist/bin/next','start','-H','127.0.0.1','-p','54830'],{env,stdio:['ignore','ignore','pipe']});attachSafeDiagnostics(server);
 let ready=false;for(let n=0;n<60;n++){if(await fetch(origin+'/studio').then(r=>r.ok,()=>false)){ready=true;break;}await delay(500);}assert.ok(ready,'Test server unavailable');
 browser=await chromium.launch({channel:'msedge',headless:true});const context=await browser.newContext({viewport:{width:1280,height:900}});await context.route('**/*',route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());
 const page=await context.newPage();page.setDefaultTimeout(20_000);await page.goto(origin+'/studio');
 cleanSession=async()=>{assert.equal((await page.request.post(origin+'/api/auth/sign-out',{headers:{Origin:origin,'Content-Type':'application/json','X-Venture-Request':'1'},data:{},timeout:10_000})).status(),200);};
 const account=page.getByRole('region',{name:'Workspace access'}),status=account.locator('[data-account-status]');stage='student sign-in';
 await account.getByLabel('Email',{exact:true}).fill(email);await account.getByLabel('Password',{exact:true}).fill(password);
 for(let attempt=0;attempt<3;attempt++){
  const [response]=await Promise.all([page.waitForResponse(r=>r.url()===origin+'/api/auth/sign-in'),account.getByRole('button',{name:'Sign in',exact:true}).click()]);
  if(response.status()===503&&attempt<2){console.log('retry - transient synthetic sign-in 503');await expect(status).toHaveText('The development service is temporarily unavailable.');await delay(1000*(attempt+1));continue;}
  if(response.status()!==200)console.error('Synthetic sign-in HTTP '+response.status());assert.equal(response.status(),200,'Synthetic sign-in HTTP status');break;
 }
 await expect(status).toHaveText('Signed in.',{timeout:30_000});
 const access=account.locator('form').filter({has:page.getByRole('heading',{name:'Check workspace access'})});await access.getByRole('combobox').first().selectOption('student');await access.getByRole('button',{name:'Find my organisations'}).click();await expect(status).toHaveText('Choose an available organisation.');await access.locator('select[name="organisation"]').selectOption(org);const [dashboardResponse]=await Promise.all([page.waitForResponse(r=>r.url()===origin+'/api/workflow/studentDashboardLessonPage'),access.getByRole('button',{name:'Check access'}).click()]);assert.equal(dashboardResponse.status(),200,'Dashboard lesson page HTTP status');assert.equal((await dashboardResponse.json()).result.nextUnfinished.lessonId,target,'Dashboard finds the first unfinished lesson beyond the first completed page');

 const nav=page.getByRole('navigation',{name:'Student workspace navigation'});stage='dashboard focus beyond first page';
 const [focusResponse]=await Promise.all([page.waitForResponse(r=>r.url()===origin+'/api/workflow/studentCourseLessonSearchPageV1'),page.getByRole('button',{name:'Continue lesson',exact:true}).click()]);
 assert.equal(focusResponse.url(),origin+'/api/workflow/studentCourseLessonSearchPageV1','Learn must use the revision-aware paginated lesson endpoint by default');
 assert.equal(focusResponse.request().postDataJSON().focus,target,'Dashboard selects first unfinished fixture beyond initial page');assert.equal(focusResponse.status(),200,'Focused lesson page HTTP status');
 const focusPayload=await focusResponse.json();assert.equal(focusPayload.result.focusedLesson?.lessonId,target,'Response contains authorized focused lesson');assert.equal(focusPayload.result.focusedLesson?.title,'Late revised lesson 31');
 const learn=page.getByRole('region',{name:'Learn',exact:true});
 await expect(learn.getByRole('heading',{name:'Late revised lesson 31',exact:true})).toBeVisible();await expect(learn.getByText('Published version 2',{exact:true})).toBeVisible();
 await expect(learn.getByRole('button',{name:'Next lesson',exact:true})).toBeDisabled();await learn.getByRole('button',{name:'Mark complete',exact:true}).click();await expect(learn.getByRole('button',{name:'Self-marked complete',exact:true})).toBeDisabled();
 await learn.getByRole('button',{name:'Back to lessons',exact:true}).click();await expect(learn.locator('ol > li')).toHaveCount(25);
 stage='same-cursor lesson retry';const requests:unknown[]=[];
 await page.route('**/api/workflow/studentCourseLessonSearchPageV1',async route=>{requests.push(route.request().postDataJSON());if(requests.length===1)return route.fulfill({status:503,json:{error:'temporarily_unavailable'}});await route.continue();});
 await learn.getByRole('button',{name:'Load more lessons',exact:true}).click();await expect(learn.getByRole('alert')).toHaveText('The development service is temporarily unavailable.');await expect(learn.locator('ol > li')).toHaveCount(25);
 await learn.getByRole('button',{name:'Load more lessons',exact:true}).click();await expect(learn.locator('ol > li')).toHaveCount(50);assert.deepEqual(requests[0],requests[1]);await page.unroute('**/api/workflow/studentCourseLessonSearchPageV1');
 stage='page-boundary reader navigation';await learn.getByRole('button',{name:'Open Ordered lesson 50',exact:true}).click();await learn.getByRole('button',{name:'Load next lessons',exact:true}).click();await expect(learn.getByRole('heading',{name:'Ordered lesson 51',exact:true})).toBeVisible();
 await learn.getByRole('button',{name:'Previous lesson',exact:true}).click();await expect(learn.getByRole('heading',{name:'Ordered lesson 50',exact:true})).toBeVisible();await learn.getByRole('button',{name:'Next lesson',exact:true}).click();await expect(learn.getByRole('heading',{name:'Ordered lesson 51',exact:true})).toBeVisible();
 await learn.getByRole('button',{name:'Back to lessons',exact:true}).click();await expect(learn.locator('ol > li')).toHaveCount(75);
 for(const count of [100,125,126]){await learn.getByRole('button',{name:'Load more lessons',exact:true}).click();await expect(learn.locator('ol > li')).toHaveCount(count);}await expect(learn.getByRole('button',{name:'Load more lessons',exact:true})).toHaveCount(0);
 console.log('ok - real 126-lesson outline preserves equal-timestamp ordering, same-cursor retry and page-boundary next/previous navigation');
 stage='server-applied filters and current progress';await learn.getByRole('searchbox',{name:'Search all lessons in this course'}).fill('31');await learn.getByRole('button',{name:'Filter lessons'}).click();await expect(learn.locator('ol > li')).toHaveCount(1);await learn.getByRole('combobox',{name:'Lesson progress'}).selectOption('complete');await learn.getByRole('button',{name:'Filter lessons'}).click();await expect(learn.locator('ol > li')).toHaveCount(1);await learn.getByRole('combobox',{name:'Lesson progress'}).selectOption('unfinished');await learn.getByRole('button',{name:'Filter lessons'}).click();await expect(learn.locator('ol > li')).toHaveCount(0);await learn.getByRole('combobox',{name:'Lesson progress'}).selectOption('all');await learn.getByRole('searchbox',{name:'Search all lessons in this course'}).fill('');await learn.getByRole('button',{name:'Filter lessons'}).click();await expect(learn.locator('ol > li')).toHaveCount(25);
 await page.setViewportSize({width:390,height:844});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));assert.deepEqual((await new AxeBuilder({page}).include('section[aria-label="Learn"]').withTags(['wcag2a','wcag2aa','wcag21a','wcag21aa']).analyze()).violations.map(v=>v.id),[]);
 await learn.getByRole('button',{name:'Back to courses',exact:true}).click();await expect(learn.getByText('31 of 126 lessons self-marked complete',{exact:true})).toBeVisible();await learn.getByRole('button',{name:'Open Lesson navigation browser '+org,exact:true}).click();await expect(learn.locator('ol > li')).toHaveCount(25);
 stage='permission loss clearing';await page.route('**/api/workflow/studentCourseLessonSearchPageV1',route=>route.fulfill({status:403,json:{error:'not_permitted'}}),{times:1});await learn.getByRole('button',{name:'Load more lessons',exact:true}).click();await expect(learn.getByRole('alert')).toContainText('You do not have permission for this action.');await expect(learn.locator('ol > li')).toHaveCount(0);
 console.log('ok - real late dashboard focus/current revision completion, loaded filters, refreshed course progress, mobile accessibility and denied-page clearing passed');
 await page.getByRole('button',{name:'Account and workspace',exact:true}).click();await account.getByRole('button',{name:'Sign out',exact:true}).click();await expect(status).toHaveText('Signed out.');
}catch(error){console.error('Synthetic lesson navigation browser failed during '+stage+'; credentials omitted.');if(error instanceof Error&&!stage.includes('sign-in'))console.error(error.message.split('\n').slice(0,3).join(' '));process.exitCode=1;}
finally{
 if(cleanSession)try{await cleanSession();}catch{console.error('Lesson browser session cleanup not confirmed.');process.exitCode=1;}await browser?.close().catch(()=>{});server?.kill();
 if(seeded)try{await owner.query('BEGIN');assert.equal((await owner.query('SELECT count(*)::int AS n FROM venture_data.courses WHERE org_id=$1 AND course_id=$2',[org,course])).rows[0].n,1);assert.equal((await owner.query('SELECT count(*)::int AS n FROM venture_data.courses WHERE org_id=$1',[org])).rows[0].n,1);assert.equal((await owner.query('SELECT count(*)::int AS n FROM venture_data.course_lessons WHERE org_id=$1 AND lesson_id=ANY($2::uuid[])',[org,ids])).rows[0].n,126);assert.equal((await owner.query('SELECT count(*)::int AS n FROM venture_data.course_lessons WHERE org_id=$1',[org])).rows[0].n,126);assert.equal((await owner.query('SELECT count(*)::int AS n FROM venture_data.enrollments WHERE org_id=$1 AND person_id IS DISTINCT FROM $2::uuid',[org,person])).rows[0].n,0);
 for(const table of ['venture_audit.lesson_revision_progress_events','venture_data.lesson_revision_progress','venture_audit.lesson_events','venture_data.lesson_progress','venture_audit.lesson_revision_events','venture_data.lesson_revision_drafts','venture_data.lesson_published_revisions','venture_audit.lesson_publication_events','venture_data.course_lessons','venture_data.enrollments','venture_data.courses','venture_data.organizations'])await owner.query('DELETE FROM '+table+' WHERE org_id=$1',[org]);await owner.query('COMMIT');console.log('ok - exact disposable lesson navigation organisation, lessons, revisions, progress and enrollment removed');
 }catch{await owner.query('ROLLBACK').catch(()=>{});console.error('Targeted lesson navigation cleanup failed; inspect before rerun.');process.exitCode=1;}await owner.end().catch(()=>{});
}
