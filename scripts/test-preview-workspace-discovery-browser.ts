import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium, expect, type Browser } from '@playwright/test';
import { Client } from 'pg';
import { syntheticAdminConfig } from './synthetic-config.ts';
import { attachSafeDiagnostics } from './safe-test-server-diagnostics.ts';

const { VENTURE_PREVIEW_EMAIL: email, VENTURE_PREVIEW_PASSWORD: password, VENTURE_PREVIEW_SUBJECT: subject } = process.env;
assert.ok(email && email.startsWith('preview-') && email.endsWith('@example.test') && password && subject);

const origin = 'http://127.0.0.1:54835';
const orgs = Array.from({ length: 31 }, () => randomUUID()).sort();
const courses = orgs.map(() => randomUUID());
const pendingOrg = randomUUID();
const pendingCourse = randomUUID();
let expectedOrgIds: string[] = [];
const owner = new Client(syntheticAdminConfig());
let ownerConnected = false;
let person: string | undefined;
let seeded = false;
let browser: Browser | undefined;
let server: ChildProcess | undefined;
let cleanSession: (() => Promise<void>) | undefined;
let stage = 'fixture setup';

try {
  assert.equal(await fetch(origin, { signal: AbortSignal.timeout(1000) }).then(() => true, () => false), false, 'Test port occupied');
  await owner.connect();
  ownerConnected = true;
  person = (await owner.query('SELECT person_id FROM venture_data.people WHERE auth_subject=$1', [subject])).rows[0]?.person_id;
  assert.ok(person, 'Synthetic preview account must be provisioned');
  const existing = await owner.query(
    "SELECT DISTINCT o.org_id FROM venture_data.organizations o JOIN venture_data.enrollments e ON e.org_id=o.org_id WHERE o.active AND o.approval_state='approved' AND e.person_id=$1 AND e.active ORDER BY o.org_id",
    [person],
  );
  expectedOrgIds = [...new Set([...existing.rows.map(row => row.org_id as string), ...orgs])].sort();
  await owner.query('BEGIN');
  await owner.query("INSERT INTO venture_data.organizations(org_id,approval_state) SELECT unnest($1::uuid[]),'approved'", [orgs]);
  await owner.query("INSERT INTO venture_data.organizations(org_id,approval_state) VALUES($1,'pending')", [pendingOrg]);
  await owner.query('INSERT INTO venture_data.courses(org_id,course_id,title) SELECT unnest($1::uuid[]),unnest($2::uuid[]),\'Workspace discovery fixture\'', [orgs, courses]);
  await owner.query('INSERT INTO venture_data.courses(org_id,course_id,title) VALUES($1,$2,\'Pending approval fixture\')', [pendingOrg,pendingCourse]);
  await owner.query('INSERT INTO venture_data.enrollments(org_id,course_id,person_id) SELECT unnest($1::uuid[]),unnest($2::uuid[]),$3', [orgs, courses, person]);
  await owner.query('INSERT INTO venture_data.enrollments(org_id,course_id,person_id) VALUES($1,$2,$3)', [pendingOrg,pendingCourse,person]);
  await owner.query('COMMIT');
  seeded = true;

  const env = { ...process.env, VENTURE_ORIGIN: origin, NEXT_TELEMETRY_DISABLED: '1' };
  for (const key of Object.keys(env)) if (key.startsWith('VENTURE_PREVIEW_') || key.startsWith('VENTURE_STAGING_')) delete env[key as keyof typeof env];
  server = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'start', '-H', '127.0.0.1', '-p', '54835'], { env, stdio: ['ignore', 'ignore', 'pipe'] });
  attachSafeDiagnostics(server);
  let ready = false;
  for (let n = 0; n < 60; n++) {
    if (await fetch(origin + '/studio').then(response => response.ok, () => false)) { ready = true; break; }
    await delay(500);
  }
  assert.ok(ready, 'Synthetic workspace server unavailable');

  browser = await chromium.launch({ channel: 'msedge', headless: true });
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  await context.route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
  const page = await context.newPage();
  page.setDefaultTimeout(20_000);
  await page.goto(origin + '/studio');
  await owner.query('DELETE FROM venture_limits.buckets WHERE subject=$1', [subject]);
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

  stage = 'first workspace discovery page';
  const form = page.locator('#workspace-access-form');
  await form.locator('select').first().selectOption('student');
  const [firstResponse] = await Promise.all([
    page.waitForResponse(response => response.url() === origin + '/api/workspaces/list'),
    form.getByRole('button', { name: 'Find my organisations', exact: true }).click(),
  ]);
  assert.equal(firstResponse.status(), 200, 'First workspace page status');
  const firstPayload = await firstResponse.json();
  const firstServerIds = firstPayload.workspaces.map((item: { organisationId: string }) => item.organisationId);
  assert.deepEqual(firstServerIds, expectedOrgIds.slice(0, 25));
  assert.equal(firstPayload.nextAfter, expectedOrgIds[24]);
  const picker = form.locator('select[name="organisation"]');
  await expect(picker.locator('option')).toHaveCount(25);
  const firstUiIds = await picker.locator('option').evaluateAll(options => options.map(option => (option as HTMLOptionElement).value));
  assert.deepEqual(firstUiIds, expectedOrgIds.slice(0, 25), 'Picker must render exact first 25 UUID-sorted memberships');
  await expect(status).toHaveText('Choose an available organisation.');

  stage = 'final workspace discovery page';
  const [nextResponse] = await Promise.all([
    page.waitForResponse(response => response.url() === origin + '/api/workspaces/list'),
    form.getByRole('button', { name: 'Load more organisations', exact: true }).click(),
  ]);
  assert.equal(nextResponse.status(), 200, 'Final workspace page status');
  assert.deepEqual(await nextResponse.request().postDataJSON(), { workspace: 'student', after: expectedOrgIds[24] }, 'Continuation must use the first-page cursor');
  const finalPayload = await nextResponse.json();
  assert.deepEqual(finalPayload.workspaces.map((item: { organisationId: string }) => item.organisationId), expectedOrgIds.slice(25));
  assert.equal(finalPayload.nextAfter, null, 'Last workspace page must exhaust its cursor');
  await expect(picker.locator('option')).toHaveCount(expectedOrgIds.length);
  const allUiIds = await picker.locator('option').evaluateAll(options => options.map(option => (option as HTMLOptionElement).value));
  assert.deepEqual(allUiIds, expectedOrgIds, 'Picker must append all exact UUIDs in stable order');
  await expect(form.getByRole('button', { name: 'Load more organisations', exact: true })).toHaveCount(0);
  await expect(status).toHaveText(`Loaded ${expectedOrgIds.length - 25} more organisations.`);
  assert.ok(orgs.every(id => allUiIds.includes(id)), 'Every disposable approved synthetic membership must appear in the picker');
  assert.equal(allUiIds.includes(pendingOrg),false,'Pending organisations do not appear in workspace discovery even with an active enrollment');
  console.log(`ok - workspace discovery returns exact first 25, final ${expectedOrgIds.length - 25} and null exhausted cursor; picker contains all synthetic UUIDs`);

  stage = 'student Account summary';
  await picker.selectOption(orgs[0]);
  const [workspaceResponse] = await Promise.all([
    page.waitForResponse(response => response.url() === origin + '/api/workspaces/student/' + orgs[0]),
    form.getByRole('button', { name: 'Check access', exact: true }).click(),
  ]);
  assert.equal(workspaceResponse.status(), 200, 'Disposable student workspace access status');
  const pendingCourseRead = await page.request.post(origin + '/api/workflow/courseProgressPageV2', {
    headers: { Origin: origin, 'Content-Type': 'application/json', 'X-Venture-Request': '1' },
    data: { orgId: pendingOrg, after: null, query: '' }, timeout: 10_000,
  });
  assert.equal(pendingCourseRead.status(),403,'Direct tenant workflow call is denied for a pending organisation');
  const studentNav = page.getByRole('navigation', { name: 'Student workspace navigation' });
  const accountNav = studentNav.getByRole('button', { name: /Account/ });
  const accountRegion = page.getByRole('region', { name: 'Your account' });
  await page.route('**/api/workflow/studentAccountSummary', route => route.fulfill({ status: 403, contentType: 'application/json', body: JSON.stringify({ error: 'not_permitted' }) }));
  stage = 'student Account permission error';
  const [deniedResponse] = await Promise.all([
    page.waitForResponse(response => response.url() === origin + '/api/workflow/studentAccountSummary'),
    accountNav.click(),
  ]);
  assert.equal(deniedResponse.status(), 403, 'Student account permission failure status');
  await expect(accountRegion.getByRole('alert')).toContainText('Your account cannot view this account summary in the selected organisation.');
  await page.unroute('**/api/workflow/studentAccountSummary');
  await page.route('**/api/workflow/studentAccountSummary', route => route.abort('failed'));
  stage = 'student Account network failure';
  await accountRegion.getByRole('button', { name: 'Try again', exact: true }).click();
  await expect(accountRegion.getByRole('alert')).toContainText('Account details are temporarily unavailable. Try again.');
  await page.unroute('**/api/workflow/studentAccountSummary');
  stage = 'student Account retry recovery';
  const [accountResponse] = await Promise.all([
    page.waitForResponse(response => response.url() === origin + '/api/workflow/studentAccountSummary'),
    accountRegion.getByRole('button', { name: 'Try again', exact: true }).click(),
  ]);
  assert.equal(accountResponse.status(), 200, 'Student account summary status');
  assert.deepEqual(await accountResponse.request().postDataJSON(), { orgId: orgs[0] }, 'Account summary only sends selected organisation context');
  const accountPayload = await accountResponse.json();
  assert.equal(accountPayload.result.email, email, 'Account email must come from the verified synthetic session');
  assert.equal(accountPayload.result.active, true, 'Synthetic learner account is active');
  assert.equal(accountPayload.result.eligible, true, 'Synthetic learner is eligible');
  assert.equal(accountPayload.result.activeEnrollment, true, 'Disposable organisation has an active course enrollment');
  assert.equal(typeof accountPayload.result.eligibleUntil, 'string', 'Eligibility expiry is available');
  await expect(accountRegion.getByText(email, { exact: true })).toBeVisible();
  await expect(accountRegion.getByText('Active', { exact: true })).toBeVisible();
  await expect(accountRegion.getByText('Eligible', { exact: true })).toBeVisible();
  await expect(accountRegion.getByText('Active enrollment available', { exact: true })).toBeVisible();
  console.log('ok - Account permission/network errors are accessible and retry loads verified email and own status');
} catch (error) {
  console.error('Synthetic workspace discovery browser failed during ' + stage + '; credentials omitted.');
  if (error instanceof Error) console.error(error.message.split('\n').slice(0, 3).join(' '));
  process.exitCode = 1;
} finally {
  if (cleanSession) try { await cleanSession(); } catch { console.error('Workspace discovery session cleanup not confirmed.'); process.exitCode = 1; }
  if (ownerConnected) try { await owner.query('DELETE FROM venture_limits.buckets WHERE subject=$1', [subject]); }
  catch { console.error('Workspace discovery rate-limit cleanup failed.'); process.exitCode = 1; }
  await browser?.close().catch(() => {});
  server?.kill();
  if (seeded) try {
    await owner.query('BEGIN');
    const fixtureOrgs=[...orgs,pendingOrg];
    await owner.query('DELETE FROM venture_data.enrollments WHERE org_id=ANY($1::uuid[])', [fixtureOrgs]);
    await owner.query('DELETE FROM venture_data.courses WHERE org_id=ANY($1::uuid[])', [fixtureOrgs]);
    await owner.query('DELETE FROM venture_data.organizations WHERE org_id=ANY($1::uuid[])', [fixtureOrgs]);
    await owner.query('COMMIT');
    assert.equal((await owner.query('SELECT count(*)::int AS n FROM venture_data.organizations WHERE org_id=ANY($1::uuid[])', [fixtureOrgs])).rows[0].n, 0);
    console.log('ok - exact 31 approved plus one pending organisation and related fixtures removed');
  } catch {
    await owner.query('ROLLBACK').catch(() => {});
    console.error('Workspace discovery fixture cleanup failed; inspect before rerun.');
    process.exitCode = 1;
  }
  await owner.end().catch(() => {});
}
