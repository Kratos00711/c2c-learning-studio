import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium, expect, type Browser } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { Client } from 'pg';
import { attachSafeDiagnostics } from './safe-test-server-diagnostics.ts';
import { previewTotp } from './preview-totp.ts';
import { syntheticAdminConfig, syntheticGatewayPassword } from './synthetic-config.ts';

const config = syntheticAdminConfig();
syntheticGatewayPassword(process.env.VENTURE_DATABASE_URL ?? '');
const { VENTURE_PREVIEW_EMAIL: email, VENTURE_PREVIEW_PASSWORD: password, VENTURE_PREVIEW_TOTP_SECRET: secret,
  VENTURE_PREVIEW_SUBJECT: subject } = process.env;
assert.ok(email && email.startsWith('preview-') && email.endsWith('@example.test') && password && secret && subject);
const org = randomUUID(), course = randomUUID(), title = 'Enrollment directory browser ' + course;
const ids = Array.from({ length: 30 }, () => randomUUID()).sort();
const target = ids[ids.length - 1]!;
const origin = 'http://127.0.0.1:54820';
let server: ChildProcess | undefined;
let browser: Browser | undefined;
let seeded = false;
let stage = 'initializing the directory fixture';
const owner = new Client(config);

try {
  assert.equal(await fetch(origin, { signal: AbortSignal.timeout(1000) }).then(() => true, () => false), false, 'Browser test port occupied');
  await owner.connect();
  await owner.query('BEGIN');
  const people = await owner.query('SELECT person_id FROM venture_data.people WHERE auth_subject=$1', [subject]);
  assert.equal(people.rowCount, 1);
  const author = people.rows[0].person_id;
  await owner.query('INSERT INTO venture_data.organizations(org_id,active) VALUES($1,true)', [org]);
  await owner.query('INSERT INTO venture_data.courses(org_id,course_id,title) VALUES($1,$2,$3)', [org, course, title]);
  await owner.query('INSERT INTO venture_data.org_members(org_id,person_id,active,can_author) VALUES($1,$2,true,true)', [org, author]);
  await owner.query('INSERT INTO venture_data.course_staff(org_id,course_id,person_id) VALUES($1,$2,$3)', [org, course, author]);
  await owner.query("INSERT INTO venture_data.people(person_id,auth_subject,active,eligible_until) SELECT id,id,true,now()+interval '1 day' FROM unnest($1::uuid[]) AS ids(id)", [ids]);
  await owner.query('INSERT INTO venture_data.org_members(org_id,person_id,active,can_author) SELECT $1,id,true,false FROM unnest($2::uuid[]) AS ids(id)', [org, ids]);
  await owner.query('COMMIT');
  seeded = true;

  const env = { ...process.env, VENTURE_ORIGIN: origin, NEXT_TELEMETRY_DISABLED: '1' };
  for (const key of Object.keys(env)) if (key.startsWith('VENTURE_PREVIEW_') || key.startsWith('VENTURE_STAGING_')) delete env[key as keyof typeof env];
  server = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'start', '-H', '127.0.0.1', '-p', '54820'], { env, stdio: ['ignore', 'ignore', 'pipe'] });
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
  stage = 'author MFA and workspace access';
  await account.getByLabel('Email', { exact: true }).fill(email);
  await account.getByLabel('Password', { exact: true }).fill(password);
  await delay(30_000 - Date.now() % 30_000 + 500);
  await account.getByLabel('Authenticator code for staff and admins').fill(previewTotp(secret));
  await account.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(accountStatus).toHaveText('Signed in.', { timeout: 30_000 });
  const accessForm = account.locator('form').filter({ has: page.getByRole('heading', { name: 'Check workspace access' }) });
  await accessForm.getByRole('combobox').first().selectOption('organisation');
  await accessForm.getByRole('button', { name: 'Find my organisations' }).click();
  await expect(accountStatus).toHaveText('Choose an available organisation.');
  await accessForm.locator('select[name="organisation"]').selectOption(org);
  await accessForm.getByRole('button', { name: 'Check access' }).click();

  stage = 'author browses the member directory';
  await page.getByRole('navigation', { name: 'Organisation workspace navigation' }).getByRole('button', { name: 'People' }).click();
  await page.getByRole('button', { name: 'Load my courses' }).click();
  const enrollment = page.locator('form').filter({ has: page.getByRole('heading', { name: 'Enroll students' }) });
  const members = enrollment.locator('select[name="studentId"] option').filter({ hasText: /\((available|enrolled|inactive)\)$/ });
  await enrollment.getByRole('button', { name: 'Load eligible members' }).click();
  await expect(members).toHaveCount(25);
  stage = 'simulated directory access revocation';
  await page.route('**/api/workflow/candidatePage', route => route.fulfill({ status: 403, json: { error: 'not_permitted' } }), { times: 1 });
  await enrollment.getByRole('button', { name: 'Load more members' }).click();
  await expect(members).toHaveCount(0);
  await expect(enrollment.getByRole('button', { name: 'Load more members' })).toHaveCount(0);
  await enrollment.getByRole('button', { name: 'Load eligible members' }).click();
  await expect(members).toHaveCount(25);
  stage = 'mobile directory accessibility';
  await page.setViewportSize({ width: 390, height: 844 });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'Directory overflows on mobile');
  const accessibility = await new AxeBuilder({ page }).include('form:has(h3)').withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  assert.deepEqual(accessibility.violations.map(violation => violation.id), []);
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(members.filter({ hasText: target })).toHaveCount(0);
  await enrollment.getByRole('button', { name: 'Load more members' }).click();
  await expect(members).toHaveCount(30);
  assert.deepEqual(await members.evaluateAll(options => options.map(option => (option as HTMLOptionElement).value)), ids);

  stage = 'author searches and enrolls a later-page member';
  const memberId = enrollment.getByRole('searchbox', { name: 'Member ID or prefix' });
  await memberId.fill(target.toUpperCase());
  await memberId.press('Enter');
  await expect(members).toHaveCount(1);
  await expect(members.first()).toContainText(`${target} (available)`);
  await enrollment.locator('select[name="studentId"]').selectOption(target);
  await enrollment.getByRole('button', { name: 'Enroll student', exact: true }).click();
  await expect(members.first()).toContainText(`${target} (enrolled)`);
  await enrollment.getByLabel('Enrollment status').selectOption('enrolled');
  await enrollment.getByRole('button', { name: 'Load eligible members' }).click();
  await expect(members).toHaveCount(1);
  await expect(members.first()).toBeDisabled();
  const persisted = await owner.query('SELECT active FROM venture_data.enrollments WHERE org_id=$1 AND course_id=$2 AND person_id=$3', [org, course, target]);
  assert.deepEqual(persisted.rows, [{ active: true }]);
  console.log('ok - directory clears cached members after denied access, reloads, and verifies mobile accessibility, paging and enrollment');
} catch {
  console.error(`Synthetic directory browser check failed during ${stage}.`);
  process.exitCode = 1;
} finally {
  await browser?.close().catch(() => {});
  server?.kill();
  if (seeded) try {
    await owner.query('BEGIN');
    const safe = await owner.query('SELECT course_id FROM venture_data.courses WHERE org_id=$1 AND course_id=$2 AND title=$3 FOR UPDATE', [org, course, title]);
    assert.equal(safe.rowCount, 1, 'Exact disposable course required');
    await owner.query('DELETE FROM venture_audit.enrollment_events WHERE org_id=$1 AND course_id=$2 AND person_id=ANY($3::uuid[])', [org, course, ids]);
    await owner.query('DELETE FROM venture_data.enrollments WHERE org_id=$1 AND course_id=$2 AND person_id=ANY($3::uuid[])', [org, course, ids]);
    await owner.query('DELETE FROM venture_data.course_staff WHERE org_id=$1 AND course_id=$2', [org, course]);
    await owner.query('DELETE FROM venture_data.courses WHERE org_id=$1 AND course_id=$2 AND title=$3', [org, course, title]);
    await owner.query('DELETE FROM venture_data.org_members WHERE org_id=$1', [org]);
    await owner.query('DELETE FROM venture_data.organizations WHERE org_id=$1', [org]);
    await owner.query('DELETE FROM venture_data.people WHERE person_id=ANY($1::uuid[]) AND auth_subject=person_id', [ids]);
    await owner.query('COMMIT');
    console.log('ok - disposable directory organisation, course and members removed');
  } catch {
    await owner.query('ROLLBACK').catch(() => {});
    console.error('Disposable directory cleanup failed.');
    process.exitCode = 1;
  }
  await owner.end().catch(() => {});
}
