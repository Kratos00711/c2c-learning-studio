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

const org=randomUUID(),course='00000000-0000-4000-8000-000000000001',origin='http://127.0.0.1:54833',learnerIds=Array.from({length:33},(_,n)=>org.slice(0,24)+String(n+1).padStart(12,'0'));

const owner=new Client(config),url=new URL(process.env.VENTURE_DATABASE_URL!);const fixture=new Client({...config,port:Number(url.port),user:url.username,password:syntheticGatewayPassword(process.env.VENTURE_DATABASE_URL!)});

let author:string|undefined,cohortId:string|undefined,seeded=false,server:ChildProcess|undefined,browser:Browser|undefined,cleanSession:(()=>Promise<void>)|undefined,stage='fixture setup';

const write=async(action:string,version:number,target:string|null=null,title:string|null=null)=>(await fixture.query('SELECT venture_cmd.manage_course_cohort($1,$2,$3,$4,$5,$6,$7,$8,$9) AS result',[subject,org,course,cohortId,version,randomUUID(),action,title,target])).rows[0].result;

try{

 assert.equal(await fetch(origin,{signal:AbortSignal.timeout(1000)}).then(()=>true,()=>false),false,'Test port occupied');await owner.connect();author=(await owner.query('SELECT person_id FROM venture_data.people WHERE auth_subject=$1',[subject])).rows[0]?.person_id;assert.ok(author);

 await owner.query('BEGIN');await owner.query('INSERT INTO venture_data.organizations(org_id) VALUES($1)',[org]);await owner.query('INSERT INTO venture_data.org_members(org_id,person_id,can_author) VALUES($1,$2,true)',[org,author]);await owner.query('INSERT INTO venture_data.courses(org_id,course_id,title) VALUES($1,$2,$3)',[org,course,'Timetable browser '+org]);await owner.query('INSERT INTO venture_data.course_staff(org_id,course_id,person_id) VALUES($1,$2,$3)',[org,course,author]);await owner.query("INSERT INTO venture_data.courses(org_id,course_id,title) SELECT $1,('00000000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,'Course page fixture '||n FROM generate_series(2,27)n",[org]);await owner.query("INSERT INTO venture_data.course_staff(org_id,course_id,person_id) SELECT $1,course_id,$2 FROM venture_data.courses WHERE org_id=$1 AND course_id<>$3",[org,author,course]);

 await owner.query("INSERT INTO venture_data.people(person_id,auth_subject,eligible_until) SELECT id,id,now()+interval '1 day' FROM unnest($1::uuid[]) id",[learnerIds]);await owner.query('INSERT INTO venture_data.org_members(org_id,person_id) SELECT $1,unnest($2::uuid[])',[org,learnerIds]);await owner.query('INSERT INTO venture_data.enrollments(org_id,course_id,person_id) SELECT $1,$2,unnest($3::uuid[])',[org,course,learnerIds]);

 await owner.query("INSERT INTO venture_data.course_cohorts(org_id,course_id,cohort_id,title,created_by) SELECT $1,$2,gen_random_uuid(),'Seed group '||n,$3 FROM generate_series(1,30)n",[org,course,author]);await owner.query('INSERT INTO venture_data.enrollments(org_id,course_id,person_id) VALUES($1,$2,$3)',[org,course,author]);await owner.query('COMMIT');seeded=true;await fixture.connect();

 const env={...process.env,VENTURE_ORIGIN:origin,NEXT_TELEMETRY_DISABLED:'1'};for(const key of Object.keys(env))if(key.startsWith('VENTURE_PREVIEW_')||key.startsWith('VENTURE_STAGING_'))delete env[key as keyof typeof env];

 server=spawn(process.execPath,['node_modules/next/dist/bin/next','start','-H','127.0.0.1','-p','54833'],{env,stdio:['ignore','ignore','pipe']});attachSafeDiagnostics(server);let ready=false;for(let n=0;n<60;n++){if(await fetch(origin+'/studio').then(r=>r.ok,()=>false)){ready=true;break;}await delay(500);}assert.ok(ready);

 browser=await chromium.launch({channel:'msedge',headless:true});const context=await browser.newContext({viewport:{width:1280,height:900},timezoneId:'Asia/Kolkata'});await context.route('**/*',route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());const page=await context.newPage();page.setDefaultTimeout(25_000);await page.goto(origin+'/studio');

 cleanSession=async()=>{assert.equal((await page.request.post(origin+'/api/auth/sign-out',{headers:{Origin:origin,'Content-Type':'application/json','X-Venture-Request':'1'},data:{},timeout:10_000})).status(),200);};

 const account=page.getByRole('region',{name:'Workspace access'}),accountStatus=account.locator('[data-account-status]');stage='staff MFA sign-in';await delay(30_000-Date.now()%30_000+500);

 stage='staff sign-in email field';await account.getByLabel('Email',{exact:true}).fill(email);stage='staff sign-in password field';await account.getByLabel('Password',{exact:true}).fill(password);stage='staff sign-in authenticator field';await account.getByLabel('Authenticator code for staff and admins').fill(previewTotp(secret));stage='staff sign-in submit/response';const [signInResponse]=await Promise.all([page.waitForResponse(r=>r.url()===origin+'/api/auth/sign-in'),account.getByRole('button',{name:'Sign in',exact:true}).click()]);if(signInResponse.status()!==200)console.error('Synthetic cohort sign-in HTTP '+signInResponse.status());assert.equal(signInResponse.status(),200,'Cohort sign-in status');stage='staff sign-in status';await expect(accountStatus).toHaveText('Signed in.',{timeout:30_000});

 stage='organisation workspace discovery';const access=account.locator('form').filter({has:page.getByRole('heading',{name:'Check workspace access'})});await access.getByRole('combobox').first().selectOption('organisation');await access.getByRole('button',{name:'Find my organisations'}).click();await expect(accountStatus).toHaveText('Choose an available organisation.');await access.locator('select[name="organisation"]').selectOption(org);await access.getByRole('button',{name:'Check access'}).click();stage='organisation People navigation';const nav=page.getByRole('navigation',{name:'Organisation workspace navigation'});await nav.getByRole('button',{name:'People',exact:true}).click();

 stage='cohort course picker and assigned-course pagination';const cohorts=page.getByRole('region',{name:'Course cohorts'});const [courseResponse]=await Promise.all([page.waitForResponse(r=>r.url()===origin+'/api/workflow/studioCoursePage'),cohorts.getByRole('button',{name:'Load cohort courses',exact:true}).click()]);assert.equal(courseResponse.status(),200,'Cohort assigned-course HTTP status');const courseResult=(await courseResponse.json()).result;assert.equal(courseResult.courses.length,25);assert.ok(courseResult.courses.some((item:{courseId:string})=>item.courseId===course),'Assigned cohort fixture is discoverable');await cohorts.getByLabel('Cohort course',{exact:true}).selectOption(course);const [moreCourses]=await Promise.all([page.waitForResponse(r=>r.url()===origin+'/api/workflow/studioCoursePage'),cohorts.getByRole('button',{name:'Load more assigned courses',exact:true}).click()]);assert.equal(moreCourses.status(),200);await expect(cohorts.getByLabel('Cohort course',{exact:true}).locator('option')).toHaveCount(28);console.log('ok - real MFA sign-in and paged assigned cohort course discovery');



 stage='create group and enroll preview learner in own group';await cohorts.getByLabel('New cohort name',{exact:true}).fill('Timetable group');await cohorts.getByRole('button',{name:'Create cohort',exact:true}).click();await expect(cohorts.getByRole('heading',{name:'Timetable group',exact:true})).toBeVisible();await expect(cohorts.getByLabel('Cohort name',{exact:true})).toBeEnabled();

 cohortId=(await owner.query("SELECT cohort_id FROM venture_data.course_cohorts WHERE org_id=$1 AND title='Timetable group'",[org])).rows[0].cohort_id;await write('add',1,author!);

 const timetable=cohorts.getByRole('region',{name:'Cohort timetable editor'});await timetable.getByRole('button',{name:'Load timetable',exact:true}).click();await expect(timetable.getByText('No sessions match this timetable filter.',{exact:true})).toBeVisible();

 stage='real session create with lost response';const requests:unknown[]=[];await page.route('**/api/workflow/manageCohortSession',async route=>{requests.push(route.request().postDataJSON());if(requests.length===1){const response=await route.fetch();assert.equal(response.status(),200);return route.fulfill({status:503,json:{error:'temporarily_unavailable'}});}await route.continue();});

 await timetable.getByLabel('Session title',{exact:true}).fill('First session');await timetable.getByLabel('Session notes',{exact:true}).fill('Original agenda');await timetable.getByLabel('Session start (device local)',{exact:true}).fill('2090-01-01T09:00');await timetable.getByLabel('Session end (device local)',{exact:true}).fill('2090-01-01T10:00');await expect(timetable.getByText(/^UTC preview: 2090-01-01T03:30:00\.000Z.*2090-01-01T04:30:00\.000Z$/)).toBeVisible();await expect(cohorts.getByLabel('Cohort name',{exact:true})).toBeDisabled();

 await timetable.getByRole('button',{name:'Create session',exact:true}).click();await expect(timetable.getByRole('button',{name:'Retry same session change',exact:true})).toBeEnabled();await expect(nav.getByRole('button',{name:'Build',exact:true})).toBeDisabled();await timetable.getByRole('button',{name:'Retry same session change',exact:true}).click();await expect(timetable.getByText('Session change confirmed.',{exact:true})).toBeVisible();assert.deepEqual(requests[0],requests[1]);await page.unroute('**/api/workflow/manageCohortSession');

 const session=(await owner.query('SELECT session_id FROM venture_data.cohort_sessions WHERE org_id=$1',[org])).rows[0].session_id;assert.equal((await owner.query('SELECT count(*)::int AS n FROM venture_audit.cohort_session_events WHERE org_id=$1',[org])).rows[0].n,1);

 stage='real edit cancel restore and stale epoch';await timetable.getByRole('button',{name:'Edit session First session '+session,exact:true}).click();await expect(timetable.locator('textarea')).toBeVisible();await timetable.locator('textarea').fill('Revised agenda');await timetable.getByRole('button',{name:'Save session changes',exact:true}).click();await expect(timetable.getByText('Revised agenda',{exact:true})).toBeVisible();await expect(timetable.getByRole('button',{name:'Load timetable',exact:true})).toBeEnabled();await timetable.getByRole('button',{name:'Cancel session First session '+session,exact:true}).click();await expect(timetable.getByText(/Cancelled.*session version 3/)).toBeVisible();await expect(timetable.getByRole('button',{name:'Load timetable',exact:true})).toBeEnabled();await owner.query("DELETE FROM venture_limits.buckets WHERE route='submit' AND subject=$1",[subject]);



 await timetable.getByRole('button',{name:'Restore session First session '+session,exact:true}).click();await expect(timetable.getByText(/Scheduled.*session version 4/)).toBeVisible();await expect(timetable.getByRole('button',{name:'Load timetable',exact:true})).toBeEnabled();await write('rename',6,null,'Concurrent group title');

 await timetable.getByRole('button',{name:'Edit session First session '+session,exact:true}).click();await timetable.locator('textarea').fill('Stale agenda');const [stale]=await Promise.all([page.waitForResponse(r=>r.url()===origin+'/api/workflow/manageCohortSession'),timetable.getByRole('button',{name:'Save session changes',exact:true}).click()]);assert.equal(stale.status(),409);await expect(timetable.getByText('The cohort or timetable changed. Reload the timetable before continuing.',{exact:true})).toBeVisible();page.once('dialog',dialog=>dialog.accept());await timetable.getByRole('button',{name:'Discard session changes',exact:true}).click();await timetable.getByRole('button',{name:'Load timetable',exact:true}).click();await expect(timetable.getByText('Revised agenda',{exact:true})).toBeVisible();

 console.log('ok - real MFA author session create/update/cancel/restore, UTC conversion, exact lost-response retry, one audit and stale-cohort conflict');

 stage='real chronological pages and reschedule invalidation';let epoch=7;let lastSession='';

 for(let n=0;n<31;n++){lastSession=randomUUID();await fixture.query('SELECT venture_cmd.manage_cohort_session($1,$2,$3,$4,$5,0,$6,$7,$8,$9,$10,$11,$12)',[subject,org,course,cohortId,lastSession,epoch++,randomUUID(),'create','Paged session '+String(n).padStart(2,'0'),'Paged agenda','2090-01-02T09:00:00Z','2090-01-02T10:00:00Z']);}

 await timetable.getByRole('button',{name:'Load timetable',exact:true}).click();await expect(timetable.getByText(/25 sessions loaded.*applied filter: all.*cohort version \d+/)).toBeVisible();const cursors:unknown[]=[];await page.route('**/api/workflow/cohortTimetable',async route=>{cursors.push(route.request().postDataJSON());if(cursors.length===1)return route.fulfill({status:503,json:{error:'temporarily_unavailable'}});await route.continue();});await timetable.getByRole('button',{name:'Load more sessions',exact:true}).click();await expect(timetable.getByText('The development service is temporarily unavailable.',{exact:true})).toBeVisible();await expect(timetable.locator('li')).toHaveCount(25);await timetable.getByRole('button',{name:'Load more sessions',exact:true}).click();await expect(timetable.getByText(/32 sessions loaded.*applied filter: all.*cohort version \d+/)).toBeVisible();

 assert.deepEqual(cursors[0],cursors[1]);await page.unroute('**/api/workflow/cohortTimetable');
 await timetable.getByRole('button',{name:'Load timetable',exact:true}).click();await expect(timetable.getByText(/25 sessions loaded.*applied filter: all.*cohort version \d+/)).toBeVisible();await fixture.query('SELECT venture_cmd.manage_cohort_session($1,$2,$3,$4,$5,1,38,$6,$7,$8,$9,$10,$11)',[subject,org,course,cohortId,lastSession,randomUUID(),'update','Rescheduled session','Moved before cursor','2090-01-01T01:00:00Z','2090-01-01T02:00:00Z']);await timetable.getByRole('button',{name:'Load more sessions',exact:true}).click();await expect(timetable.getByText('The cohort or timetable changed. Reload the timetable before continuing.',{exact:true})).toBeVisible();await expect(timetable.locator('li')).toHaveCount(0);await timetable.getByRole('button',{name:'Load timetable',exact:true}).click();await expect(timetable.getByRole('heading',{name:'Rescheduled session',exact:true})).toBeVisible();

 stage='staff mobile and accessibility';await page.setViewportSize({width:390,height:844});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));const staffAxe=(await new AxeBuilder({page}).include('section[aria-label="Cohort timetable editor"]').withTags(['wcag2a','wcag2aa','wcag21a','wcag21aa']).analyze()).violations;assert.deepEqual(staffAxe.map(v=>v.id),[]);

 stage='password-only student sign-in';await page.getByRole('button',{name:'Account and workspace',exact:true}).click();await account.getByRole('button',{name:'Sign out',exact:true}).click();await expect(accountStatus).toHaveText('Signed out.');await account.getByLabel('Email',{exact:true}).fill(email);await account.getByLabel('Password',{exact:true}).fill(password);await account.getByLabel('Authenticator code for staff and admins').fill('');await account.getByRole('button',{name:'Sign in',exact:true}).click();await expect(accountStatus).toHaveText('Signed in.',{timeout:30_000});

 stage='student group privacy and timetable';await access.getByRole('combobox').first().selectOption('student');await access.getByRole('button',{name:'Find my organisations'}).click();await expect(accountStatus).toHaveText('Choose an available organisation.');await access.locator('select[name="organisation"]').selectOption(org);await access.getByRole('button',{name:'Check access'}).click();await page.getByRole('navigation',{name:'Student workspace navigation'}).getByRole('button',{name:'Learn',exact:true}).click();const learn=page.getByRole('region',{name:'Learn',exact:true});const courseSearch=learn.getByRole('searchbox');await expect(courseSearch).toBeVisible();await courseSearch.fill('Timetable browser '+org);const searchCourses=learn.getByRole('button',{name:'Search courses',exact:true});if(await searchCourses.count())await searchCourses.click();await learn.getByRole('button',{name:'Open Timetable browser '+org,exact:true}).click();const ownGroups=learn.getByRole('region',{name:'My course groups'});await ownGroups.getByRole('button',{name:'Load my groups',exact:true}).click();await expect(ownGroups.getByText(/1 groups loaded.*25 per page/)).toBeVisible();await ownGroups.getByRole('button',{name:'Open my group Concurrent group title '+cohortId,exact:true}).click();const mine=ownGroups.getByRole('region',{name:'My cohort timetable'});await mine.getByRole('button',{name:'Load timetable',exact:true}).click();await expect(mine.getByText(/25 sessions loaded.*applied filter: upcoming.*cohort version \d+/)).toBeVisible();await mine.getByRole('button',{name:'Load more sessions',exact:true}).click();await expect(mine.getByText(/32 sessions loaded.*applied filter: upcoming.*cohort version \d+/)).toBeVisible();assert.equal(await mine.getByRole('button',{name:/Edit session/}).count(),0);

 const otherGroup=(await owner.query('SELECT cohort_id FROM venture_data.course_cohorts WHERE org_id=$1 AND cohort_id<>$2 LIMIT 1',[org,cohortId])).rows[0].cohort_id;const denied=await page.request.post(origin+'/api/workflow/studentCohortTimetable',{headers:{Origin:origin,'X-Venture-Request':'1'},data:{orgId:org,courseId:course,cohortId:otherGroup,after:null,expectedCohortVersion:null,status:'all'}});assert.equal(denied.status(),403);

 stage='student mobile accessibility and actual association revocation';assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));const studentAxe=(await new AxeBuilder({page}).include('section[aria-label="My course groups"]').withTags(['wcag2a','wcag2aa','wcag21a','wcag21aa']).analyze()).violations;assert.deepEqual(studentAxe.map(v=>v.id),[]);

 await write('remove',39,author!);await mine.getByRole('button',{name:'Load timetable',exact:true}).click();await expect(ownGroups.getByText('Group access changed. Reload your groups.',{exact:true})).toBeVisible();await expect(ownGroups.getByRole('region',{name:'My cohort timetable'})).toHaveCount(0);

 console.log('ok - real 32-session chronological pages and reschedule reset; password-only student own-group scope, cross-group denial, mobile/accessibility and actual association revocation');

 await page.getByRole('button',{name:'Account and workspace',exact:true}).click();await account.getByRole('button',{name:'Sign out',exact:true}).click();await expect(accountStatus).toHaveText('Signed out.');

}catch(error){console.error('Synthetic timetable browser failed during '+stage+'; credentials omitted.');if(error instanceof Error&&stage.includes('sign-in'))console.error('Safe sign-in classification: '+(/^[A-Za-z]{1,40}$/.test(error.name)?error.name:'Error')+'; responseWait='+error.message.includes('waitForResponse')+'; locatorTimeout='+error.message.includes('locator.'));if(error instanceof Error&&!stage.includes('sign-in'))console.error(error.message.split('\n').slice(0,3).join(' '));process.exitCode=1;}

finally{

 if(cleanSession)try{await cleanSession();}catch{console.error('Timetable browser session cleanup unconfirmed.');process.exitCode=1;}await browser?.close().catch(()=>{});server?.kill();

 if(seeded)try{await owner.query('BEGIN');assert.equal((await owner.query('SELECT count(*)::int AS n FROM venture_data.courses WHERE org_id=$1 AND course_id=$2',[org,course])).rows[0].n,1);assert.equal((await owner.query('SELECT count(*)::int AS n FROM venture_data.org_members WHERE org_id=$1 AND person_id<>$2 AND NOT(person_id=ANY($3::uuid[]))',[org,author,learnerIds])).rows[0].n,0);for(const table of ['venture_audit.cohort_session_events','venture_data.cohort_sessions','venture_audit.cohort_events','venture_data.cohort_members','venture_data.course_cohorts','venture_data.course_staff','venture_data.enrollments','venture_data.courses','venture_data.org_members','venture_data.organizations'])await owner.query('DELETE FROM '+table+' WHERE org_id=$1',[org]);assert.equal((await owner.query('DELETE FROM venture_data.people WHERE person_id=ANY($1::uuid[]) RETURNING person_id',[learnerIds])).rowCount,33);await owner.query('COMMIT');console.log('ok - exact disposable cohort organisation, learner fixtures, groups, memberships and audit removed');}catch{await owner.query('ROLLBACK').catch(()=>{});console.error('Targeted timetable fixture cleanup failed; inspect before rerun.');process.exitCode=1;}

 await fixture.end().catch(()=>{});await owner.end().catch(()=>{});

}
