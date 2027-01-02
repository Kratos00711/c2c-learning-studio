import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium, expect, type Browser } from '@playwright/test';
import { Client } from 'pg';
import { syntheticAdminConfig, syntheticGatewayPassword } from './synthetic-config.ts';
import { attachSafeDiagnostics } from './safe-test-server-diagnostics.ts';
import { lessonRevisionsEnabled } from '../app/lesson-revisions.ts';

const config = syntheticAdminConfig();
const { VENTURE_PREVIEW_EMAIL: email, VENTURE_PREVIEW_PASSWORD: password, VENTURE_PREVIEW_SUBJECT: subject } = process.env;
assert.ok(email && email.startsWith('preview-') && email.endsWith('@example.test') && password && subject);
assert.equal(lessonRevisionsEnabled, true, 'Revision-aware pagination must be the default');

const origin = 'http://127.0.0.1:54833';
const org = randomUUID();
const courses = Array.from({ length: 126 }, () => randomUUID());
const targetCourse = courses[125];
const owner = new Client(config);
const databaseUrl = new URL(process.env.VENTURE_DATABASE_URL!);
const gateway = new Client({ ...config, user: databaseUrl.username, port: Number(databaseUrl.port), password: syntheticGatewayPassword(process.env.VENTURE_DATABASE_URL!) });
let person: string | undefined;
let lessons: string[] = [];
let seeded = false;
let browser: Browser | undefined;
let server: ChildProcess | undefined;
let cleanSession: (() => Promise<void>) | undefined;
let stage = 'fixture setup';

try {
  assert.equal(await fetch(origin, { signal: AbortSignal.timeout(1000) }).then(() => true, () => false), false, 'Test port occupied');
  await owner.connect();
  person = (await owner.query('SELECT person_id FROM venture_data.people WHERE auth_subject=$1', [subject])).rows[0]?.person_id;
  assert.ok(person, 'Synthetic preview account must be provisioned');
  await owner.query('BEGIN');
  await owner.query('INSERT INTO venture_data.organizations(org_id) VALUES($1)', [org]);
  await owner.query(
    "INSERT INTO venture_data.courses(org_id,course_id,title) SELECT $1,id,CASE WHEN n=126 THEN 'Z access pagination target' ELSE 'Access course '||lpad(n::text,3,'0') END FROM unnest($2::uuid[]) WITH ORDINALITY course(id,n)",
    [org, courses],
  );
  await owner.query('INSERT INTO venture_data.enrollments(org_id,course_id,person_id) SELECT $1,unnest($2::uuid[]),$3', [org, courses, person]);
  await owner.query('INSERT INTO venture_data.org_members(org_id,person_id,can_author) VALUES($1,$2,true)', [org, person]);
  await owner.query('INSERT INTO venture_data.course_staff(org_id,course_id,person_id) VALUES($1,$2,$3)', [org, targetCourse, person]);
  await owner.query('COMMIT');
  seeded = true;

  await gateway.connect();
  for (let n = 1; n <= 31; n++) {
    const title = n === 31 ? 'Z access pagination lesson 31' : `Access lesson ${String(n).padStart(2, '0')}`;
    lessons.push((await gateway.query('SELECT venture_cmd.create_lesson($1,$2,$3,$4,$5) AS id', [subject, org, targetCourse, title, `Synthetic pagination body ${n}`])).rows[0].id);
  }

  const env = { ...process.env, VENTURE_ORIGIN: origin, NEXT_TELEMETRY_DISABLED: '1' };
  for (const key of Object.keys(env)) if (key.startsWith('VENTURE_PREVIEW_') || key.startsWith('VENTURE_STAGING_')) delete env[key as keyof typeof env];
  server = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'start', '-H', '127.0.0.1', '-p', '54833'], { env, stdio: ['ignore', 'ignore', 'pipe'] });
  attachSafeDiagnostics(server);
  let ready = false;
  for (let n = 0; n < 60; n++) {
    if (await fetch(origin + '/access').then(response => response.ok, () => false)) { ready = true; break; }
    await delay(500);
  }
  assert.ok(ready, 'Synthetic /access server unavailable');

  browser = await chromium.launch({ channel: 'msedge', headless: true });
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  await context.route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
  const page = await context.newPage();
  page.setDefaultTimeout(20_000);
  await page.goto(origin + '/access');
  cleanSession = async () => {
    assert.equal((await page.request.post(origin + '/api/auth/sign-out', {
      headers: { Origin: origin, 'Content-Type': 'application/json', 'X-Venture-Request': '1' }, data: {}, timeout: 10_000,
    })).status(), 200);
  };
  const workspace = page.getByRole('region', { name: 'Workspace access' });
  const status = workspace.locator('[data-account-status]');
  stage = 'synthetic student sign-in';
  await workspace.getByLabel('Email', { exact: true }).fill(email);
  await workspace.getByLabel('Password', { exact: true }).fill(password);
  const [signIn] = await Promise.all([
    page.waitForResponse(response => response.url() === origin + '/api/auth/sign-in'),
    workspace.getByRole('button', { name: 'Sign in', exact: true }).click(),
  ]);
  assert.equal(signIn.status(), 200, 'Synthetic account sign-in status');
  await expect(status).toHaveText('Signed in.');
  const access = page.locator('#workspace-access-form');
  await access.locator('select').first().selectOption('student');
  await access.getByRole('button', { name: 'Find my organisations', exact: true }).click();
  await expect(status).toHaveText('Choose an available organisation.');
  await access.locator('select[name="organisation"]').selectOption(org);
  await access.getByRole('button', { name: 'Check access', exact: true }).click();
  const panelStatus = page.locator('p[role="status"]').last();

  const progressButton = page.getByRole('button', { name: 'Load course progress', exact: true });
  stage = 'first 25 course-progress rows';
  const [progressResponse] = await Promise.all([
    page.waitForResponse(response => response.url() === origin + '/api/workflow/courseProgressPageV2'),
    progressButton.click(),
  ]);
  assert.equal(progressResponse.status(), 200);
  const courseProgress = page.getByRole('region', { name: 'Course progress', exact: true });
  await expect(courseProgress.locator(':scope > div')).toHaveCount(25);
  await expect(page.getByText('25 courses loaded · 25 per page.', { exact: true })).toBeVisible();

  stage = 'retriable course cursor';
  const requests: unknown[] = [];
  await page.route('**/api/workflow/courseProgressPageV2', async route => {
    requests.push(route.request().postDataJSON());
    if (requests.length === 1) return route.fulfill({ status: 503, json: { error: 'temporarily_unavailable' } });
    await route.continue();
  });
  await page.getByRole('button', { name: 'Load more courses', exact: true }).click();
  await expect(panelStatus).toHaveText('The development service is temporarily unavailable.');
  await expect(courseProgress.locator(':scope > div')).toHaveCount(25);
  await page.getByRole('button', { name: 'Load more courses', exact: true }).click();
  await expect(courseProgress.locator(':scope > div')).toHaveCount(50);
  assert.equal(requests.length, 2);
  assert.deepEqual(requests[0], requests[1], 'Failed course-page retry must preserve the exact cursor');
  await page.unroute('**/api/workflow/courseProgressPageV2');

  for (const count of [75, 100, 125, 126]) {
    await page.getByRole('button', { name: 'Load more courses', exact: true }).click();
    await expect(courseProgress.locator(':scope > div')).toHaveCount(count);
  }
  await expect(page.getByRole('button', { name: 'Load more courses', exact: true })).toHaveCount(0);
  console.log('ok - /access loads all 126 enrolled courses, retries the same cursor and removes the exhausted control');

  stage = 'course lesson first page beyond course 100';
  const targetRow = courseProgress.locator(':scope > div').filter({ hasText: 'Z access pagination target:' });
  await targetRow.getByRole('button', { name: 'Load lessons', exact: true }).click();
  const myLessons = page.getByRole('region', { name: 'My lessons', exact: true });
  await expect(myLessons.locator('article')).toHaveCount(25);
  await expect(myLessons.getByRole('heading', { name: 'Lessons in Z access pagination target', exact: true })).toBeVisible();
  await expect(myLessons.getByText('25 lessons loaded · 25 per page.', { exact: true })).toBeVisible();

  stage = 'retriable lesson cursor';
  const lessonRequests: unknown[] = [];
  await page.route('**/api/workflow/studentCourseLessonSearchPageV1', async route => {
    lessonRequests.push(route.request().postDataJSON());
    if (lessonRequests.length === 1) return route.fulfill({ status: 503, json: { error: 'temporarily_unavailable' } });
    await route.continue();
  });
  await myLessons.getByRole('button', { name: 'Load more lessons', exact: true }).click();
  await expect(panelStatus).toHaveText('The development service is temporarily unavailable.');
  await expect(myLessons.locator('article')).toHaveCount(25);
  await myLessons.getByRole('button', { name: 'Load more lessons', exact: true }).click();
  await expect(myLessons.locator('article')).toHaveCount(31);
  assert.equal(lessonRequests.length, 2);
  assert.deepEqual(lessonRequests[0], lessonRequests[1], 'Failed lesson-page retry must preserve the exact cursor');
  await expect(myLessons.getByRole('heading', { name: 'Z access pagination lesson 31', exact: true })).toBeVisible();
  await expect(myLessons.getByText('31 lessons loaded · 25 per page.', { exact: true })).toBeVisible();
  await page.unroute('**/api/workflow/studentCourseLessonSearchPageV1');
  console.log('ok - /access loads lessons in a course beyond course 100, preserves retry rows/cursor and reaches lesson 31');

  await page.getByRole('button', { name: 'Sign out', exact: true }).click();
  await expect(status).toHaveText('Signed out.');
} catch (error) {
  console.error('Synthetic /access pagination browser failed during ' + stage + '; credentials omitted.');
  if (error instanceof Error) console.error(error.message.split('\n').slice(0, 3).join(' '));
  process.exitCode = 1;
} finally {
  if (cleanSession) try { await cleanSession(); } catch { console.error('/access session cleanup not confirmed.'); process.exitCode = 1; }
  await browser?.close().catch(() => {});
  server?.kill();
  if (seeded) try {
    await owner.query('BEGIN');
    for (const table of [
      'venture_audit.lesson_revision_progress_events', 'venture_data.lesson_revision_progress',
      'venture_audit.lesson_events', 'venture_data.lesson_progress', 'venture_audit.lesson_publication_events',
      'venture_data.course_lessons', 'venture_data.course_staff', 'venture_data.enrollments',
      'venture_data.courses', 'venture_data.org_members', 'venture_data.organizations',
    ]) await owner.query('DELETE FROM ' + table + ' WHERE org_id=$1', [org]);
    await owner.query('COMMIT');
    assert.equal((await owner.query('SELECT count(*)::int AS n FROM venture_data.courses WHERE org_id=$1', [org])).rows[0].n, 0);
    console.log('ok - exact disposable /access course, lesson, progress and enrollment fixtures removed');
  } catch {
    await owner.query('ROLLBACK').catch(() => {});
    console.error('/access fixture cleanup failed; inspect before rerun.');
    process.exitCode = 1;
  }
  await gateway.end().catch(() => {});
  await owner.end().catch(() => {});
}
