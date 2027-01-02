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
const config=syntheticAdminConfig(),passwordForGateway=syntheticGatewayPassword(process.env.VENTURE_DATABASE_URL??'');
const {VENTURE_PREVIEW_EMAIL:email,VENTURE_PREVIEW_PASSWORD:password,VENTURE_PREVIEW_SUBJECT:subject}=process.env;
assert.ok(email&&email.startsWith('preview-')&&email.endsWith('@example.test')&&password&&subject);assert.equal(lessonRevisionsEnabled,true);
const org=randomUUID(),ids=Array.from({length:126},(_,n)=>org.slice(0,24)+String(n+1).padStart(12,'0')),target=ids[125],origin='http://127.0.0.1:54829';
const owner=new Client(config),url=new URL(process.env.VENTURE_DATABASE_URL!);
const fixture=new Client({...config,user:url.username,port:Number(url.port),password:passwordForGateway});
let person:string|undefined,lesson:string|undefined,seeded=false,server:ChildProcess|undefined,browser:Browser|undefined,cleanSession:(()=>Promise<void>)|undefined,stage='fixture setup';
try{
 assert.equal(await fetch(origin,{signal:AbortSignal.timeout(1000)}).then(()=>true,()=>false),false,'Test port occupied');
 await owner.connect();person=(await owner.query('SELECT person_id FROM venture_data.people WHERE auth_subject=$1',[subject])).rows[0]?.person_id;assert.ok(person);
 await owner.query('BEGIN');await owner.query('INSERT INTO venture_data.organizations(org_id) VALUES($1)',[org]);
 await owner.query("INSERT INTO venture_data.courses(org_id,course_id,title) SELECT $1,id,CASE WHEN n=126 THEN 'Beyond 100 target' ELSE 'Navigation course '||n END FROM unnest($2::uuid[]) WITH ORDINALITY course(id,n)",[org,ids]);
 await owner.query('INSERT INTO venture_data.enrollments(org_id,course_id,person_id) SELECT $1,unnest($2::uuid[]),$3',[org,ids,person]);
 await owner.query('INSERT INTO venture_data.org_members(org_id,person_id,can_author) VALUES($1,$2,true)',[org,person]);await owner.query('INSERT INTO venture_data.course_staff(org_id,course_id,person_id) VALUES($1,$2,$3)',[org,target,person]);
 await owner.query('COMMIT');seeded=true;await fixture.connect();lesson=(await fixture.query("SELECT venture_cmd.create_lesson($1,$2,$3,'Late catalog lesson','Synthetic course navigation content') AS id",[subject,org,target])).rows[0].id;
 const env={...process.env,VENTURE_ORIGIN:origin,NEXT_TELEMETRY_DISABLED:'1'};for(const key of Object.keys(env))if(key.startsWith('VENTURE_PREVIEW_')||key.startsWith('VENTURE_STAGING_'))delete env[key as keyof typeof env];
 server=spawn(process.execPath,['node_modules/next/dist/bin/next','start','-H','127.0.0.1','-p','54829'],{env,stdio:['ignore','ignore','pipe']});attachSafeDiagnostics(server);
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
 const access=account.locator('form').filter({has:page.getByRole('heading',{name:'Check workspace access'})});await access.getByRole('combobox').first().selectOption('student');await access.getByRole('button',{name:'Find my organisations'}).click();await expect(status).toHaveText('Choose an available organisation.');await access.locator('select[name="organisation"]').selectOption(org);await access.getByRole('button',{name:'Check access'}).click();
 await page.getByRole('navigation',{name:'Student workspace navigation'}).getByRole('button',{name:'Learn',exact:true}).click();const learn=page.getByRole('region',{name:'Learn',exact:true});await expect(learn.locator('li')).toHaveCount(25);
 stage='same-cursor retry with applied search';const requests:{after:string;query:string}[]=[];
 await page.route('**/api/workflow/courseProgressPageV2',async route=>{requests.push(route.request().postDataJSON());if(requests.length===1)return route.fulfill({status:503,json:{error:'temporarily_unavailable'}});await route.continue();});
 await learn.getByRole('searchbox',{name:'Search enrolled courses'}).fill('Unapplied search');await learn.getByRole('button',{name:'Load more courses',exact:true}).click();await expect(learn.getByRole('alert')).toHaveText('The development service is temporarily unavailable.');await expect(learn.locator('li')).toHaveCount(25);
 await learn.getByRole('button',{name:'Load more courses',exact:true}).click();await expect(learn.locator('li')).toHaveCount(50);assert.deepEqual(requests[0],requests[1]);assert.equal(requests[1].query,'');await page.unroute('**/api/workflow/courseProgressPageV2');
 stage='complete catalog beyond 100';for(const count of [75,100,125,126]){await learn.getByRole('button',{name:'Load more courses',exact:true}).click();await expect(learn.locator('li')).toHaveCount(count);}await expect(learn.getByRole('button',{name:'Load more courses',exact:true})).toHaveCount(0);
 console.log('ok - real 126-course catalog reaches final page; temporary failure preserves rows and identical applied-search cursor');
 stage='server search and empty-state recovery';await learn.getByRole('searchbox',{name:'Search enrolled courses'}).fill('Beyond 100');await learn.getByRole('button',{name:'Search courses',exact:true}).click();await expect(learn.locator('li')).toHaveCount(1);await expect(learn.getByRole('button',{name:'Open Beyond 100 target',exact:true})).toBeVisible();
 await learn.getByRole('searchbox',{name:'Search enrolled courses'}).fill('No matching catalog');await learn.getByRole('button',{name:'Search courses',exact:true}).click();await expect(learn.getByText('No enrolled courses match your search.',{exact:true})).toBeVisible();
 await learn.getByRole('searchbox',{name:'Search enrolled courses'}).fill(target);await learn.getByRole('button',{name:'Search courses',exact:true}).click();await expect(learn.locator('li')).toHaveCount(1);
 stage='opening late-course lesson and refreshed progress';await learn.getByRole('button',{name:'Open Beyond 100 target',exact:true}).click();await learn.getByRole('button',{name:'Open Late catalog lesson',exact:true}).click();await learn.getByRole('button',{name:'Mark complete',exact:true}).click();await expect(learn.getByRole('button',{name:'Self-marked complete',exact:true})).toBeDisabled();await learn.getByRole('button',{name:'Back to lessons',exact:true}).click();await learn.getByRole('button',{name:'Back to courses',exact:true}).click();await expect(learn.getByText('1 of 1 lessons self-marked complete',{exact:true})).toBeVisible();
 stage='mobile catalog accessibility and permission loss';await page.setViewportSize({width:390,height:844});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));const violations=(await new AxeBuilder({page}).include('section[aria-label="Learn"]').withTags(['wcag2a','wcag2aa','wcag21a','wcag21aa']).analyze()).violations.map(v=>v.id);assert.deepEqual(violations,[],'Catalog accessibility violations: '+violations.join(', '));
 await learn.getByRole('searchbox',{name:'Search enrolled courses'}).fill('');await learn.getByRole('button',{name:'Search courses',exact:true}).click();await expect(learn.locator('li')).toHaveCount(25);
 await page.route('**/api/workflow/courseProgressPageV2',route=>route.fulfill({status:403,json:{error:'not_permitted'}}),{times:1});await learn.getByRole('button',{name:'Load more courses',exact:true}).click();await expect(learn.getByRole('alert')).toContainText('You do not have permission for this action.');await expect(learn.locator('li')).toHaveCount(0);
 console.log('ok - real server title/UUID search, empty-state recovery, late-course lesson/progress, mobile accessibility and denied-page clearing passed');
 await page.getByRole('button',{name:'Account and workspace',exact:true}).click();await account.getByRole('button',{name:'Sign out',exact:true}).click();await expect(status).toHaveText('Signed out.');
}catch(error){console.error('Synthetic course catalog browser failed during '+stage+'; credentials omitted.');if(error instanceof Error&&!stage.includes('sign-in'))console.error(error.message.split('\n').slice(0,3).join(' '));process.exitCode=1;}
finally{
 if(cleanSession)try{await cleanSession();}catch{console.error('Course browser session cleanup not confirmed.');process.exitCode=1;}await browser?.close().catch(()=>{});server?.kill();
 if(seeded)try{await owner.query('BEGIN');assert.equal((await owner.query('SELECT count(*)::int AS n FROM venture_data.courses WHERE org_id=$1 AND course_id=ANY($2::uuid[])',[org,ids])).rows[0].n,126);assert.equal((await owner.query('SELECT count(*)::int AS n FROM venture_data.courses WHERE org_id=$1',[org])).rows[0].n,126);assert.equal((await owner.query('SELECT count(*)::int AS n FROM venture_data.enrollments WHERE org_id=$1 AND person_id IS DISTINCT FROM $2::uuid',[org,person])).rows[0].n,0);
  assert.equal((await owner.query('SELECT count(*)::int AS n FROM venture_data.course_lessons WHERE org_id=$1 AND lesson_id IS DISTINCT FROM $2::uuid',[org,lesson??null])).rows[0].n,0);
  for(const table of ['venture_audit.lesson_revision_progress_events','venture_data.lesson_revision_progress','venture_audit.lesson_events','venture_data.lesson_progress','venture_audit.lesson_publication_events','venture_data.course_lessons','venture_data.course_staff','venture_data.enrollments','venture_data.courses','venture_data.org_members','venture_data.organizations'])await owner.query('DELETE FROM '+table+' WHERE org_id=$1',[org]);await owner.query('COMMIT');console.log('ok - exact disposable course catalog, lesson/progress and enrollment fixtures removed');
 }catch{await owner.query('ROLLBACK').catch(()=>{});console.error('Targeted course-catalog cleanup failed; inspect before rerun.');process.exitCode=1;}
 await fixture.end().catch(()=>{});await owner.end().catch(()=>{});
}
