import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium, expect, type Browser } from '@playwright/test';
import { Client } from 'pg';
import { previewTotp } from './preview-totp.ts';
import { attachSafeDiagnostics } from './safe-test-server-diagnostics.ts';
import { syntheticAdminConfig, syntheticGatewayPassword } from './synthetic-config.ts';

const config = syntheticAdminConfig();
syntheticGatewayPassword(process.env.VENTURE_DATABASE_URL ?? '');
const { VENTURE_PREVIEW_EMAIL: email, VENTURE_PREVIEW_PASSWORD: password, VENTURE_PREVIEW_TOTP_SECRET: secret,
  VENTURE_PREVIEW_ORG: org, VENTURE_PREVIEW_SUBJECT: subject } = process.env;
assert.ok(email && email.startsWith('preview-') && email.endsWith('@example.test') && password && secret && org && subject);
const origin = 'http://127.0.0.1:54820';
const course = randomUUID();
const title = `Outline browser ${course}`;
const [first, second] = [randomUUID(), randomUUID()];
const owner = new Client(config);
let browser: Browser | undefined;
let server: ReturnType<typeof spawn> | undefined;
let seeded = false;
let stage = 'initializing the dedicated practice course';

try {
  assert.equal(await fetch(origin, { signal: AbortSignal.timeout(1000) }).then(() => true, () => false), false, 'Browser test port occupied');
  await owner.connect();
  await owner.query('BEGIN');
  const people = await owner.query('SELECT person_id FROM venture_data.people WHERE auth_subject=$1', [subject]);
  assert.equal(people.rowCount, 1);
  const person = people.rows[0].person_id;
  await owner.query('INSERT INTO venture_data.courses(org_id,course_id,title) VALUES($1,$2,$3)', [org, course, title]);
  await owner.query('INSERT INTO venture_data.course_staff(org_id,course_id,person_id) VALUES($1,$2,$3)', [org, course, person]);
  await owner.query('INSERT INTO venture_data.enrollments(org_id,course_id,person_id,active) VALUES($1,$2,$3,true)', [org, course, person]);
  await owner.query(`INSERT INTO venture_data.course_lessons(org_id,course_id,lesson_id,title,content,created_at) VALUES
    ($1,$2,$3,'Outline first','Original first body',now()-interval '1 minute'),
    ($1,$2,$4,'Outline second','Original second body',now())`, [org, course, first, second]);
  await owner.query('INSERT INTO venture_data.lesson_progress(org_id,course_id,lesson_id,person_id) VALUES($1,$2,$3,$4)', [org, course, first, person]);
  await owner.query('COMMIT');
  seeded = true;

  const env = { ...process.env, VENTURE_ORIGIN: origin, NEXT_TELEMETRY_DISABLED: '1' };
  for (const key of Object.keys(env)) if (key.startsWith('VENTURE_PREVIEW_') || key.startsWith('VENTURE_STAGING_')) delete env[key as keyof typeof env];
  server = spawn(process.execPath, ['node_modules/next/dist/bin/next','start','-H','127.0.0.1','-p','54820'], {
    env, stdio: ['ignore', 'ignore', 'pipe'],
  });
  attachSafeDiagnostics(server);
  let ready = false;
  for (let poll = 0; poll < 45 && !ready; poll++) {
    ready = (await fetch(origin, { signal: AbortSignal.timeout(1000) }).catch(() => null))?.ok === true;
    if (!ready) await delay(250);
  }
  assert.ok(ready);
  browser = await chromium.launch({ channel: 'msedge', headless: true });
  const context = await browser.newContext();
  await context.route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
  const page = await context.newPage();
  page.setDefaultTimeout(20_000);
  await page.goto(origin + '/studio');
  const account = page.getByRole('region', { name: 'Workspace access' });
  const accountStatus = account.locator('[data-account-status]');
  const workspace = account.locator('form').filter({ has: page.getByRole('heading', { name: 'Check workspace access' }) });

  async function selectWorkspace(role: 'organisation' | 'student') {
    await workspace.getByRole('combobox').first().selectOption(role);
    await workspace.getByRole('button', { name: 'Find my organisations' }).click();
    await expect(accountStatus).toHaveText('Choose an available organisation.', { timeout: 20_000 });
    await workspace.locator('select[name="organisation"]').selectOption(org!);
    await workspace.getByRole('button', { name: 'Check access' }).click();
  }

  stage = 'staff MFA and author access';
  await account.getByLabel('Email', { exact: true }).fill(email);
  await account.getByLabel('Password', { exact: true }).fill(password);
  await delay(30_000 - Date.now() % 30_000 + 500);
  await account.getByLabel('Authenticator code for staff and admins').fill(previewTotp(secret));
  await account.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(accountStatus).toHaveText('Signed in.', { timeout: 30_000 });
  await selectWorkspace('organisation');

  stage = 'Studio saves an adjacent move';
  await page.getByRole('navigation', { name: 'Organisation workspace navigation' }).getByRole('button', { name: 'Build' }).click();
  await page.getByRole('button', { name: 'Load my courses' }).click();
  const catalog = page.locator('form').filter({ has: page.getByRole('heading', { name: 'Published lessons', exact: true }) });
  await catalog.locator('select[name="courseId"]').selectOption(course);
  await catalog.getByRole('button', { name: 'Load published lessons' }).click();
  await page.getByRole('button', { name: 'Move Outline second up', exact: true }).click();
  await expect(page.getByText('Student lesson order updated.', { exact: true })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole('group', { name: 'Outline position 1' }).getByRole('button', { name: 'Move Outline second up' })).toBeDisabled();

  stage = 'same stale request cannot undo the move';
  const repeated = await page.evaluate(async body => {
    const response = await fetch('/api/workflow/swapCourseLessons', { method: 'POST', headers: {
      'Content-Type': 'application/json', 'X-Venture-Request': '1',
    }, body: JSON.stringify(body) });
    return { status: response.status, error: (await response.json()).error };
  }, { orgId: org, courseId: course, earlierLessonId: first, laterLessonId: second });
  assert.deepEqual(repeated, { status: 409, error: 'lesson_order_conflict' });

  stage = 'student sees changed sequence with progress preserved';
  await page.getByRole('button', { name: 'Account and workspace' }).click();
  await selectWorkspace('student');
  await page.getByRole('navigation', { name: 'Student workspace navigation' }).getByRole('button', { name: 'Learn' }).click();
  await page.getByRole('button', { name: `Open ${title}`, exact: true }).click();
  const ordered = page.getByRole('button', { name: /^Open Outline (first|second)$/ });
  await expect(ordered).toHaveText(['Open Outline second', 'Open Outline first']);
  await expect(page.getByRole('listitem').filter({ has: page.getByRole('button', { name: 'Open Outline first', exact: true }) }).getByText('Self-marked complete')).toBeVisible();
  console.log('ok - author changes student lesson order, stale retry is rejected, and progress stays with the original lesson');
} catch {
  console.error(`Outline browser check failed during ${stage}.`);
  process.exitCode = 1;
} finally {
  await browser?.close().catch(() => {});
  server?.kill();
  if (seeded) {
    try {
      await owner.query('BEGIN');
      const scope = await owner.query('SELECT course_id FROM venture_data.courses WHERE org_id=$1 AND course_id=$2 AND title=$3 FOR UPDATE', [org, course, title]);
      assert.equal(scope.rowCount, 1, 'Exact disposable course required');
      const foreign = await owner.query(`SELECT count(*)::int AS n FROM venture_data.enrollments e JOIN venture_data.people p USING(person_id)
        WHERE e.org_id=$1 AND e.course_id=$2 AND p.auth_subject IS DISTINCT FROM $3`, [org, course, subject]);
      assert.equal(foreign.rows[0].n, 0, 'Unexpected learner in disposable course');
      await owner.query('DELETE FROM venture_data.lesson_progress WHERE org_id=$1 AND lesson_id=ANY($2::uuid[])', [org, [first, second]]);
      await owner.query('DELETE FROM venture_data.course_lessons WHERE org_id=$1 AND course_id=$2 AND lesson_id=ANY($3::uuid[])', [org, course, [first, second]]);
      await owner.query('DELETE FROM venture_data.enrollments WHERE org_id=$1 AND course_id=$2', [org, course]);
      await owner.query('DELETE FROM venture_data.course_staff WHERE org_id=$1 AND course_id=$2', [org, course]);
      await owner.query('DELETE FROM venture_data.courses WHERE org_id=$1 AND course_id=$2 AND title=$3', [org, course, title]);
      await owner.query('COMMIT');
      console.log('ok - isolated outline course and its fixtures removed');
    } catch {
      await owner.query('ROLLBACK').catch(() => {});
      console.error('Dedicated outline course cleanup failed.');
      process.exitCode = 1;
    }
  }
  await owner.end().catch(() => {});
}
