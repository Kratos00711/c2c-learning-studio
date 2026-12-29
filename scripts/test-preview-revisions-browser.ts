import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { spawn, type ChildProcess } from 'node:child_process';
import { resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium, expect, type Browser, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { Client } from 'pg';
import { syntheticAdminConfig, syntheticGatewayPassword } from './synthetic-config.ts';
import { previewTotp } from './preview-totp.ts';
import { attachSafeDiagnostics } from './safe-test-server-diagnostics.ts';

const config = syntheticAdminConfig();
syntheticGatewayPassword(process.env.VENTURE_DATABASE_URL ?? '');
const { VENTURE_PREVIEW_EMAIL: email, VENTURE_PREVIEW_PASSWORD: password, VENTURE_PREVIEW_TOTP_SECRET: secret,
  VENTURE_PREVIEW_ORG: org, VENTURE_PREVIEW_SUBJECT: subject } = process.env;
assert.ok(email && email.startsWith('preview-') && email.endsWith('@example.test') && password && secret && org && subject);
const origin = 'http://127.0.0.1:54818';
const title = `Revision browser ${randomUUID()}`;
const revisedTitle = `${title} v2`;
let server: ChildProcess | undefined;
let browser: Browser | undefined;
let diagnosticPage: Page | undefined;
const serverErrors: string[] = [];
let cleanupNeeded = false;
let lessonId = '';
let releaseCourseRead = () => {};
let stage = 'startup';

async function cleanup() {
  const db = new Client(config);
  try {
    await db.connect(); await db.query('BEGIN');
    const found = await db.query('SELECT lesson_id FROM venture_data.course_lessons WHERE org_id=$1 AND title=$2 FOR UPDATE', [org, title]);
    assert.ok(found.rowCount !== null && found.rowCount <= 1, 'Ambiguous fixture');
    if (found.rowCount === 1) {
      const lesson = found.rows[0].lesson_id;
      const other = await db.query(`SELECT
        (SELECT count(*) FROM venture_data.lesson_progress x JOIN venture_data.people p ON p.person_id=x.person_id WHERE x.org_id=$1 AND x.lesson_id=$2 AND p.auth_subject IS DISTINCT FROM $3) +
        (SELECT count(*) FROM venture_data.lesson_revision_progress x JOIN venture_data.people p ON p.person_id=x.person_id WHERE x.org_id=$1 AND x.lesson_id=$2 AND p.auth_subject IS DISTINCT FROM $3) +
        (SELECT count(*) FROM venture_audit.lesson_publication_events x JOIN venture_data.people p ON p.person_id=x.actor WHERE x.org_id=$1 AND x.lesson_id=$2 AND p.auth_subject IS DISTINCT FROM $3) +
        (SELECT count(*) FROM venture_audit.lesson_revision_events x JOIN venture_data.people p ON p.person_id=x.actor WHERE x.org_id=$1 AND x.lesson_id=$2 AND p.auth_subject IS DISTINCT FROM $3) +
        (SELECT count(*) FROM venture_data.lesson_published_revisions x JOIN venture_data.people p ON p.person_id=x.published_by WHERE x.org_id=$1 AND x.lesson_id=$2 AND p.auth_subject IS DISTINCT FROM $3) +
        (SELECT count(*) FROM venture_data.lesson_revision_drafts x JOIN venture_data.people p ON p.person_id=x.updated_by WHERE x.org_id=$1 AND x.lesson_id=$2 AND p.auth_subject IS DISTINCT FROM $3) AS n`, [org, lesson, subject]);
      assert.equal(Number(other.rows[0].n), 0, 'Other actor used fixture; cleanup refused');
      for (const table of ['venture_audit.lesson_revision_progress_events', 'venture_data.lesson_revision_progress',
        'venture_audit.lesson_revision_events', 'venture_data.lesson_revision_drafts', 'venture_data.lesson_published_revisions',
        'venture_audit.lesson_events', 'venture_data.lesson_progress', 'venture_audit.lesson_publication_events']) {
        await db.query(`DELETE FROM ${table} WHERE org_id=$1 AND lesson_id=$2`, [org, lesson]);
      }
      const removed = await db.query('DELETE FROM venture_data.course_lessons WHERE org_id=$1 AND lesson_id=$2 AND title=$3', [org, lesson, title]);
      assert.equal(removed.rowCount, 1);
    }
    await db.query('COMMIT'); console.log('ok - dedicated revision fixture cleaned');
  } catch (error) { await db.query('ROLLBACK').catch(() => {}); throw error; }
  finally { await db.end().catch(() => {}); }
}

try {
  try { await fetch(origin, { signal: AbortSignal.timeout(1000) }); throw new Error('Browser test port occupied'); }
  catch (error) { if ((error as Error).message === 'Browser test port occupied') throw error; }
  const env = { ...process.env, VENTURE_ORIGIN: origin, NEXT_TELEMETRY_DISABLED: '1', NEXT_PUBLIC_LESSON_REVISIONS: 'true' };
  for (const key of Object.keys(env)) if (key.startsWith('VENTURE_PREVIEW_') || key.startsWith('VENTURE_STAGING_')) delete env[key as keyof typeof env];
  server = spawn(process.execPath, [resolve('node_modules/next/dist/bin/next'), 'start', '-H', '127.0.0.1', '-p', '54818'], { env, stdio: ['ignore', 'ignore', 'pipe'] });
  attachSafeDiagnostics(server);
  let ready = false;
  for (let i = 0; i < 50; i++) {
    if (server.exitCode !== null) throw new Error('Test server exited');
    try { if ((await fetch(origin, { signal: AbortSignal.timeout(1000) })).ok) { ready = true; break; } } catch { /* starting */ }
    await delay(200);
  }
  assert.ok(ready);
  browser = await chromium.launch({ channel: 'msedge', headless: true });
  const context = await browser.newContext({ reducedMotion: 'reduce' });
  await context.route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
  const page = await context.newPage(); diagnosticPage = page; page.setDefaultTimeout(20000);
  page.on('response', response => {
    const url = new URL(response.url());
    if (url.origin === origin && response.status() >= 500 && /^\/api\/(?:auth|workflow)\/[A-Za-z0-9-]+$/.test(url.pathname)) {
      serverErrors.push(`${url.pathname} HTTP ${response.status()}`);
      if (serverErrors.length > 10) serverErrors.shift();
    }
  });
  page.on('dialog', dialog => dialog.accept());
  await page.goto(origin + '/studio');
  const access = page.locator('section[aria-label="Workspace access"] [data-account-status]');
  await page.getByLabel('Email', { exact: true }).fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await delay(30_000 - Date.now() % 30_000 + 500);
  await page.getByLabel('Authenticator code for staff and admins').fill(previewTotp(secret));
  stage = 'staff sign-in';
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(access).toHaveText('Signed in.', { timeout: 30000 });
  const workspace = page.locator('form').nth(1).locator('select').first();
  async function selectWorkspace(role: 'student' | 'organisation') {
    await workspace.selectOption(role);
    await page.getByRole('button', { name: 'Find my organisations' }).click();
    await expect(access).toHaveText('Choose an available organisation.');
    await page.getByRole('button', { name: 'Check access' }).click();
  }
  await selectWorkspace('organisation');
  await page.getByRole('navigation', { name: 'Organisation workspace navigation' }).getByRole('button', { name: 'Build' }).click();
  await page.getByRole('button', { name: 'Load my courses' }).click();
  await page.getByLabel('Lesson title').fill(title);
  await page.getByLabel('Lesson content').fill('Original version for a disposable test.');
  stage = 'create v1'; cleanupNeeded = true;
  await page.getByRole('button', { name: 'Publish lesson', exact: true }).click();
  await expect(page.locator('section[aria-label="Course studio"] > p[role="status"]')).toHaveText('Lesson published.');
  {
    const db = new Client(config);
    try {
      await db.connect();
      const result = await db.query('SELECT lesson_id FROM venture_data.course_lessons WHERE org_id=$1 AND title=$2', [org, title]);
      assert.equal(result.rowCount, 1); lessonId = result.rows[0].lesson_id;
    } finally { await db.end(); }
  }
  await page.getByRole('button', { name: 'Account and workspace' }).click();
  // Hold then deliberately fail one read; other real sections must render before it settles.
  const courseGate = new Promise<void>(resolve => { releaseCourseRead = resolve; });
  await page.route('**/api/workflow/courseProgressV2', async route => {
    await courseGate;
    await route.fulfill({ status: 503, contentType: 'application/json', body: '{"error":"temporarily_unavailable"}' });
  });
  await selectWorkspace('student');
  const dashboard = page.locator('section[aria-label="Student portal"]');
  await expect(dashboard.getByText('Loading courses…')).toBeVisible({ timeout: 20000 });
  await expect(dashboard.getByRole('button', { name: 'Continue lesson' })).toBeVisible({ timeout: 20000 });
  releaseCourseRead();
  await expect(dashboard.getByRole('alert')).toContainText('temporarily unavailable', { timeout: 20000 });
  await expect(dashboard.getByText('Courses are temporarily unavailable.')).toBeVisible();
  await expect(dashboard.getByRole('heading', { name: 'An unfinished lesson' })).toBeVisible();
  await expect(dashboard.getByRole('button', { name: 'Continue lesson' })).toBeVisible();
  await page.unroute('**/api/workflow/courseProgressV2');
  await dashboard.getByRole('button', { name: 'Try again' }).click();
  await expect(dashboard.getByRole('alert')).toHaveCount(0, { timeout: 20000 });
  await expect(dashboard.getByText('Getting started with c2c').first()).toBeVisible({ timeout: 20000 });
  console.log('ok - dashboard renders real lessons before a held course read, handles its simulated failure and recovers on retry');
  const gatewayChecks = await page.evaluate(async ({ org, lessonId, foreignOrg }) => {
    const post = async (action: string, body: object) => {
      const response = await fetch(`/api/workflow/${action}`, { method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Venture-Request': '1' }, body: JSON.stringify(body) });
      return { status: response.status, body: await response.json() };
    };
    return {
      forged: await post('completeLessonRevision', { orgId: org, lessonId, version: 1, actor: crypto.randomUUID() }),
      invalidVersion: await post('completeLessonRevision', { orgId: org, lessonId, version: -1 }),
      foreignDraft: await post('lessonRevisionState', { orgId: foreignOrg, lessonId }),
      foreignHistory: await post('lessonRevisionHistory', { orgId: foreignOrg, lessonId }),
      foreignHistoryPage: await post('lessonRevisionHistoryPage', { orgId: foreignOrg, lessonId, beforeVersion: 20 }),
      invalidHistoryCursor: await post('lessonRevisionHistoryPage', { orgId: org, lessonId, beforeVersion: '20' }),
      foreignLessons: await post('studentLessonsV2', { orgId: foreignOrg }),
    };
  }, { org, lessonId, foreignOrg: randomUUID() });
  assert.equal(gatewayChecks.forged.status, 400); assert.equal(gatewayChecks.invalidVersion.status, 400);
  assert.equal(gatewayChecks.foreignDraft.status, 403);
  assert.equal(gatewayChecks.foreignHistory.status, 403);
  assert.equal(gatewayChecks.foreignHistoryPage.status, 403);
  assert.equal(gatewayChecks.invalidHistoryCursor.status, 400);
  assert.equal(gatewayChecks.foreignLessons.status, 200); assert.deepEqual(gatewayChecks.foreignLessons.body.result, []);
  console.log('ok - revision gateway rejects forged fields, invalid versions and cross-tenant draft access');
  const nav = page.getByRole('navigation', { name: 'Student workspace navigation' });
  const unfinished = page.getByRole('heading', { name: 'An unfinished lesson' }).locator('..');
  const unfinishedTitle = await unfinished.locator('p.font-semibold').textContent();
  assert.ok(unfinishedTitle);
  await unfinished.getByRole('button', { name: 'Continue lesson' }).click();
  await expect(page.locator('article').getByRole('heading', { name: unfinishedTitle, exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Back to lessons' }).click();
  await page.getByRole('button', { name: 'Back to courses' }).click();
  await page.getByRole('button', { name: 'Open Getting started with c2c' }).click();
  await page.getByRole('button', { name: `Open ${title}` }).click();
  await expect(page.getByText('Published version 1')).toBeVisible();
  await page.getByRole('button', { name: 'Mark complete', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Self-marked complete' })).toBeDisabled();
  stage = 'author draft and publish';
  await page.getByRole('button', { name: 'Account and workspace' }).click();
  await selectWorkspace('organisation');
  await page.getByRole('navigation', { name: 'Organisation workspace navigation' }).getByRole('button', { name: 'Build' }).click();
  await page.getByRole('button', { name: 'Load my courses' }).click();
  await page.getByRole('button', { name: 'Load published lessons' }).click();
  const item = page.locator('section').filter({ has: page.getByRole('heading', { name: `${title} (original version)`, exact: true }) }).last();
  await item.getByRole('button', { name: 'Edit new version' }).click();
  await item.getByRole('button', { name: 'Open revision editor' }).click();
  const accessibility = await new AxeBuilder({ page }).include('[data-testid="lesson-revision-editor"]').withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  assert.deepEqual(accessibility.violations.map(violation => violation.id), []);
  await item.getByLabel('Draft title').fill(revisedTitle);
  await item.getByLabel('Draft content').fill('New published content for a disposable test.');
  await item.getByRole('button', { name: 'Save draft' }).click();
  await expect(item.getByRole('status')).toHaveText('Shared draft saved. Students cannot see it until published.');
  await item.getByRole('button', { name: 'Load published history' }).click();
  const history = item.getByRole('region', { name: 'Published lesson history' });
  await expect(history.getByText(`Version 1 — ${title}`)).toBeVisible();
  await expect(history.getByText(`Version 2 — ${revisedTitle}`)).toHaveCount(0);
  await page.getByRole('button', { name: 'Account and workspace' }).click();
  await selectWorkspace('student');
  await nav.getByRole('button', { name: 'Learn' }).click();
  await page.getByRole('button', { name: 'Open Getting started with c2c' }).click();
  await expect(page.getByRole('button', { name: `Open ${title}` })).toBeVisible();
  await expect(page.getByRole('button', { name: `Open ${revisedTitle}` })).toHaveCount(0);
  await page.getByRole('button', { name: 'Account and workspace' }).click();
  await selectWorkspace('organisation');
  await page.getByRole('navigation', { name: 'Organisation workspace navigation' }).getByRole('button', { name: 'Build' }).click();
  await page.getByRole('button', { name: 'Load my courses' }).click();
  await page.getByRole('button', { name: 'Load published lessons' }).click();
  await item.getByRole('button', { name: 'Edit new version' }).click();
  await item.getByRole('button', { name: 'Open revision editor' }).click();
  await expect(item.getByLabel('Draft title')).toHaveValue(revisedTitle);
  const publishRequests: string[] = [];
  let firstPublishStatus = 0;
  await page.route('**/api/workflow/publishLessonRevision', async route => {
    const request = route.request().postDataJSON() as { requestId: string };
    publishRequests.push(request.requestId);
    if (publishRequests.length === 1) {
      const response = await route.fetch(); firstPublishStatus = response.status();
      // Deliberately hide the first real response to exercise an uncertain outcome.
      await route.fulfill({ status: 503, contentType: 'application/json', body: '{"error":"temporarily_unavailable"}' });
    } else await route.continue();
  });
  await item.getByRole('button', { name: 'Publish saved draft' }).evaluate((button: HTMLButtonElement) => { button.click(); button.click(); });
  await expect(item.getByRole('button', { name: 'Retry same publish request' })).toBeEnabled({ timeout: 25_000 });
  assert.equal(firstPublishStatus, 200, 'The first publication committed before its response was hidden');
  await item.getByRole('button', { name: 'Retry same publish request' }).click();
  await expect(item.getByRole('status')).toHaveText('Published version 2.', { timeout: 30_000 });
  assert.equal(publishRequests.length, 2); assert.equal(publishRequests[0], publishRequests[1]);
  await item.getByRole('button', { name: 'Load published history' }).click();
  await expect(history.getByText(`Version 2 — ${revisedTitle}`)).toBeVisible();
  await history.getByText(`Version 1 — ${title}`).click();
  await expect(history.getByText('Original version for a disposable test.')).toBeVisible();
  const historyAccessibility = await new AxeBuilder({ page }).include('[data-testid="lesson-revision-editor"]').withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  assert.deepEqual(historyAccessibility.violations.map(violation => violation.id), []);
  console.log('ok - author history excludes drafts, retains published content and passes scoped axe checks');
  stage = 'student v2 and stale completion';
  await page.getByRole('button', { name: 'Account and workspace' }).click();
  await selectWorkspace('student');
  await nav.getByRole('button', { name: 'Learn' }).click();
  await page.getByRole('button', { name: 'Open Getting started with c2c' }).click();
  await page.getByRole('button', { name: `Open ${revisedTitle}` }).click();
  await expect(page.getByText('Published version 2')).toBeVisible();
  await expect(page.getByText('New published content for a disposable test.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Mark complete', exact: true })).toBeEnabled();
  // Respect the real five-writes-per-minute budget after the idempotent retry.
  await delay(60_000 - Date.now() % 60_000 + 1000);
  await page.getByRole('button', { name: 'Mark complete', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Self-marked complete' })).toBeDisabled();
  await page.reload();
  await page.getByRole('button', { name: 'Find my organisations' }).click();
  await expect(access).toHaveText('Choose an available organisation.');
  await page.getByRole('button', { name: 'Check access' }).click();
  await nav.getByRole('button', { name: 'Learn' }).click();
  await page.getByRole('button', { name: 'Open Getting started with c2c' }).click();
  await expect(page.getByRole('listitem').filter({ hasText: revisedTitle }).getByText('Self-marked complete')).toBeVisible();
  const stale = await page.evaluate(async ({ org, lessonId }) => {
    const response = await fetch('/api/workflow/completeLessonRevision', { method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Venture-Request': '1' },
      body: JSON.stringify({ orgId: org, lessonId, version: 1 }) });
    return { status: response.status, payload: await response.json() };
  }, { org, lessonId });
  assert.equal(stale.status, 409); assert.equal(stale.payload.error, 'revision_conflict');
  {
    const db = new Client(config);
    try {
      await db.connect();
      const result = await db.query(`SELECT
        (SELECT count(*) FROM venture_data.lesson_progress p JOIN venture_data.people u USING(person_id) WHERE p.org_id=$1 AND p.lesson_id=$2 AND u.auth_subject=$3) AS old,
        (SELECT count(*) FROM venture_data.lesson_revision_progress p JOIN venture_data.people u USING(person_id) WHERE p.org_id=$1 AND p.lesson_id=$2 AND p.version=2 AND u.auth_subject=$3) AS revised,
        (SELECT count(*) FROM venture_audit.lesson_revision_events e WHERE e.org_id=$1 AND e.lesson_id=$2) AS publications`, [org, lessonId, subject]);
      assert.equal(Number(result.rows[0].old), 1); assert.equal(Number(result.rows[0].revised), 1); assert.equal(Number(result.rows[0].publications), 1);
    } finally { await db.end(); }
  }
  console.log('ok - real browser kept draft private, published v2, retained v1/v2 progress and rejected stale v1');

  stage = 'seeding published history on the dedicated fixture';
  {
    const db = new Client(config);
    try {
      await db.connect();
      const seeded = await db.query(`INSERT INTO venture_data.lesson_published_revisions
        (org_id,course_id,lesson_id,version,title,content,published_by)
        SELECT l.org_id,l.course_id,l.lesson_id,n,'Pagination test version '||n,'Pagination fixture',p.person_id
        FROM venture_data.course_lessons l CROSS JOIN generate_series(3,103) n
        JOIN venture_data.people p ON p.auth_subject=$4
        WHERE l.org_id=$1 AND l.lesson_id=$2 AND l.title=$3`, [org, lessonId, title, subject]);
      assert.equal(seeded.rowCount, 101);
    } finally { await db.end(); }
  }
  stage = 'author loads all pages of published history';
  await page.getByRole('button', { name: 'Account and workspace' }).click();
  await selectWorkspace('organisation');
  await page.getByRole('navigation', { name: 'Organisation workspace navigation' }).getByRole('button', { name: 'Build' }).click();
  await page.getByRole('button', { name: 'Load my courses' }).click();
  await page.getByRole('button', { name: 'Load published lessons' }).click();
  await item.getByRole('button', { name: 'Edit new version' }).click();
  await item.getByRole('button', { name: 'Open revision editor' }).click();
  await item.getByRole('button', { name: 'Load published history' }).click();
  const older = history.getByRole('button', { name: 'Load older versions' });
  await expect(history.locator('summary')).toHaveCount(20);
  await expect(history.getByText(`Version 1 — ${title}`, { exact: true })).toHaveCount(0);
  for (const count of [40, 60, 80, 100, 103]) {
    await older.click();
    await expect(history.locator('summary')).toHaveCount(count);
  }
  const visibleVersions = (await history.locator('summary').allTextContents()).map(text => Number(/^Version (\d+)/.exec(text)?.[1]));
  assert.deepEqual(visibleVersions, Array.from({ length: 103 }, (_, index) => 103 - index));
  await expect(older).toHaveCount(0);
  await expect(history.getByText('All published versions shown.')).toBeVisible();
  console.log('ok - author browses 103 published versions in descending order without gaps or repeats');
} catch (error) {
  console.error(`Synthetic revision browser test failed during ${stage}: ${error instanceof Error ? error.message.slice(0, 300) : 'unknown error'}`);
  if (serverErrors.length) console.error('Recent 5xx routes (may include deliberate fault injection): ' + serverErrors.join(', '));
  const alerts = await diagnosticPage?.locator('[role="alert"]').allTextContents().catch(() => []);
  for (const alert of alerts ?? []) {
    if (/temporarily unavailable/i.test(alert)) console.error('Observed UI error: temporarily unavailable');
    else if (/too many requests/i.test(alert)) console.error('Observed UI error: rate limited');
    else if (/permission/i.test(alert)) console.error('Observed UI error: permission denied');
  }
  process.exitCode = 1;
} finally {
  releaseCourseRead(); await browser?.close().catch(() => {}); server?.kill();
  if (cleanupNeeded) try { await cleanup(); } catch { console.error('Revision fixture cleanup failed; inspect before rerunning.'); process.exitCode = 1; }
}
