import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import { resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium, expect, type Browser } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { Client } from 'pg';
import { syntheticAdminConfig, syntheticGatewayPassword } from './synthetic-config.ts';
import { previewTotp } from './preview-totp.ts';

const config = syntheticAdminConfig();
syntheticGatewayPassword(process.env.VENTURE_DATABASE_URL ?? '');
const email = process.env.VENTURE_PREVIEW_EMAIL;
const password = process.env.VENTURE_PREVIEW_PASSWORD;
const secret = process.env.VENTURE_PREVIEW_TOTP_SECRET;
const subject = process.env.VENTURE_PREVIEW_SUBJECT;
const previewOrg = process.env.VENTURE_PREVIEW_ORG;
const fixtureOrg = '58000000-0000-4000-8000-000000000058';
const fixtureOrgs = [fixtureOrg, ...Array.from({ length: 30 }, (_, i) => `57000000-0000-4000-8000-${String(i + 1).padStart(12, '0')}`)];
const accessPerson = '59000000-0000-4000-8000-000000000059';
const accessSubject = '59000000-0000-4000-8000-000000000159';
const accessReason = 'Disposable browser account revocation';
const eligibilityReason = 'Disposable browser eligibility renewal';
assert.ok(email && email.startsWith('preview-') && email.endsWith('@example.test') && password && secret && subject && previewOrg && previewOrg !== fixtureOrg);
const origin = 'http://127.0.0.1:54818';
const suspendReason = 'Disposable synthetic suspension test';
const restoreReason = 'Disposable synthetic reactivation test';
const olderReason = 'Disposable synthetic older status history';
const approvalReasons = [
  'Disposable synthetic approval test: approve',
  'Disposable synthetic approval test: reject',
  'Disposable synthetic approval test: return to pending',
  'Disposable synthetic approval test: re-approve',
  'Disposable synthetic older approval history',
];
const supportTitle = 'Disposable browser support request';
const supportResponse = 'The synthetic browser support request has been resolved.';
let fixtureCreated = false;
let server: ChildProcess | undefined;
let browser: Browser | undefined;
let stage = 'creating disposable organisation';

async function fixture(create: boolean) {
  const client = new Client(config);
  try {
    await client.connect();
    await client.query('BEGIN');
    const { rows } = await client.query('SELECT org_id FROM venture_data.organizations WHERE org_id=ANY($1::uuid[]) FOR UPDATE', [fixtureOrgs]);
    if (create) {
      assert.equal(rows.length, 0, 'Disposable organisation fixture identifiers are already occupied');
      const { rows: [personState] } = await client.query('SELECT count(*)::int AS n FROM venture_data.people WHERE person_id=$1 OR auth_subject=$2', [accessPerson, accessSubject]);
      assert.equal(personState.n, 0, 'Disposable access fixture identifiers are already occupied');
      await client.query('INSERT INTO venture_data.organizations(org_id,active) SELECT id,true FROM unnest($1::uuid[]) AS ids(id)', [fixtureOrgs]);
      await client.query("INSERT INTO venture_data.people(person_id,auth_subject,active,eligible_until) VALUES($1,$2,true,now()+interval '1 day')", [accessPerson, accessSubject]);
      await client.query('INSERT INTO venture_data.platform_admins(person_id,active) VALUES($1,true)', [accessPerson]);
      const member = await client.query(`INSERT INTO venture_data.org_members(org_id,person_id,active)
        SELECT $1,p.person_id,true FROM venture_data.people p WHERE p.auth_subject=$2`, [fixtureOrg, subject]);
      assert.equal(member.rowCount, 1, 'Preview identity must map to one synthetic person');
    } else if (rows.length) {
      const { rows: [other] } = await client.query(`SELECT
        (SELECT count(*) FROM venture_data.org_members WHERE org_id=ANY($1::uuid[]) AND
          (org_id<>$2 OR person_id<>(SELECT person_id FROM venture_data.people WHERE auth_subject=$3))) +
        (SELECT count(*) FROM venture_data.courses WHERE org_id=ANY($1::uuid[])) +
        (SELECT count(*) FROM venture_data.support_requests r JOIN venture_data.people p ON p.person_id=r.requester_id
          WHERE r.org_id=ANY($1::uuid[]) AND (p.auth_subject IS DISTINCT FROM $3 OR r.title<>$8)) +
        (SELECT count(*) FROM venture_audit.support_request_events e JOIN venture_data.support_requests r ON r.ticket_id=e.ticket_id
          WHERE r.org_id=ANY($1::uuid[]) AND e.actor<>(SELECT person_id FROM venture_data.people WHERE auth_subject=$3)) +
        (SELECT count(*) FROM venture_audit.organisation_status_events e JOIN venture_data.people p ON p.person_id=e.actor
          WHERE e.org_id=$2 AND (p.auth_subject IS DISTINCT FROM $3 OR e.reason NOT IN ($4,$5,$6))) +
        (SELECT count(*) FROM venture_audit.organisation_approval_events e JOIN venture_data.people p ON p.person_id=e.actor
          WHERE e.org_id=ANY($1::uuid[]) AND (p.auth_subject IS DISTINCT FROM $3 OR e.reason<>ALL($9::text[]))) +
        (SELECT count(*) FROM venture_audit.organisation_status_events WHERE org_id=ANY($7::uuid[]) AND org_id<>$2) AS n`,
      [fixtureOrgs, fixtureOrg, subject, suspendReason, restoreReason, olderReason, fixtureOrgs, supportTitle, approvalReasons]);
      assert.equal(Number(other.n), 0, 'Disposable organisation fixture has unexpected activity; cleanup stopped');
      const { rows: [accessState] } = await client.query(`SELECT count(*)::int AS events,
        count(*) FILTER(WHERE actor=(SELECT person_id FROM venture_data.people WHERE auth_subject=$2) AND reason=$3)::int AS expected
        FROM venture_audit.person_access_events WHERE target_person=$1`, [accessPerson, subject, accessReason]);
      assert.ok(accessState.events === accessState.expected && accessState.events <= 1, 'Disposable account audit has unexpected activity; cleanup stopped');
      const { rows: [eligibilityState] } = await client.query(`SELECT count(*)::int AS events,
        count(*) FILTER(WHERE actor=(SELECT person_id FROM venture_data.people WHERE auth_subject=$2) AND reason=$3)::int AS expected
        FROM venture_audit.person_eligibility_events WHERE target_person=$1`, [accessPerson, subject, eligibilityReason]);
      assert.ok(eligibilityState.events === eligibilityState.expected && eligibilityState.events <= 1, 'Disposable eligibility audit has unexpected activity; cleanup stopped');
      await client.query('DELETE FROM venture_audit.person_eligibility_events WHERE target_person=$1', [accessPerson]);
      await client.query('DELETE FROM venture_audit.person_access_events WHERE target_person=$1', [accessPerson]);
      await client.query('DELETE FROM venture_data.platform_admins WHERE person_id=$1', [accessPerson]);
      await client.query('DELETE FROM venture_data.people WHERE person_id=$1', [accessPerson]);
      await client.query('DELETE FROM venture_audit.support_request_events WHERE ticket_id IN (SELECT ticket_id FROM venture_data.support_requests WHERE org_id=ANY($1::uuid[]))', [fixtureOrgs]);
      await client.query('DELETE FROM venture_data.support_requests WHERE org_id=ANY($1::uuid[])', [fixtureOrgs]);
      await client.query('DELETE FROM venture_audit.organisation_approval_events WHERE org_id=ANY($1::uuid[])', [fixtureOrgs]);
      await client.query('DELETE FROM venture_audit.organisation_status_events WHERE org_id=ANY($1::uuid[])', [fixtureOrgs]);
      await client.query('DELETE FROM venture_data.org_members WHERE org_id=ANY($1::uuid[])', [fixtureOrgs]);
      const removed = await client.query('DELETE FROM venture_data.organizations WHERE org_id=ANY($1::uuid[])', [fixtureOrgs]);
      assert.equal(removed.rowCount, fixtureOrgs.length);
    }
    await client.query('COMMIT');
  } catch (error) { await client.query('ROLLBACK').catch(() => {}); throw error; }
  finally { await client.end().catch(() => {}); }
}

async function resetPreviewRateLimit() {
  const client = new Client(config);
  try { await client.connect(); await client.query('DELETE FROM venture_limits.buckets WHERE subject=$1', [subject]); }
  finally { await client.end().catch(() => {}); }
}

if (process.argv.includes('--cleanup-only')) {
  await fixture(false);
  await resetPreviewRateLimit();
  console.log('ok - disposable organisation browser fixture verified and cleaned up');
  process.exit(0);
}

try {
  try { await fetch(origin, { signal: AbortSignal.timeout(1000) }); throw new Error('Browser test port occupied'); }
  catch (error) { if ((error as Error).message === 'Browser test port occupied') throw error; }
  await fixture(true);
  fixtureCreated = true;
  await resetPreviewRateLimit();
  const env = { ...process.env, VENTURE_ORIGIN: origin, NEXT_TELEMETRY_DISABLED: '1' };
  for (const key of Object.keys(env)) if (key.startsWith('VENTURE_PREVIEW_') || key.startsWith('VENTURE_STAGING_')) delete env[key as keyof typeof env];
  server = spawn(process.execPath, [resolve('node_modules/next/dist/bin/next'), 'start', '-H', '127.0.0.1', '-p', '54818'], { env, stdio: 'ignore' });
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
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  page.on('response', response => {
    if (new URL(response.url()).pathname === '/api/auth/sign-in' && !response.ok()) console.error(`Synthetic browser sign-in returned HTTP ${response.status()}.`);
  });
  await page.goto(origin + '/studio');
  await page.getByLabel('Email', { exact: true }).fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await delay(30_000 - Date.now() % 30_000 + 500);
  await page.getByLabel('Authenticator code for staff and admins').fill(previewTotp(secret));
  stage = 'admin MFA sign-in';
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.locator('[data-account-status]')).toHaveText('Signed in.', { timeout: 20000 });
  stage = 'selecting admin workspace';
  await page.locator('form').nth(1).locator('select').first().selectOption('admin');
  stage = 'checking admin workspace access';
  const firstAdminPage = page.waitForResponse(response => new URL(response.url()).pathname === '/api/workflow/adminOrganisationPage');
  await page.getByRole('button', { name: 'Check access' }).click();
  await expect(page.locator('[data-account-status]')).toHaveText('Workspace access confirmed.', { timeout: 20000 });
  assert.equal((await firstAdminPage).status(), 200);
  stage = 'opening admin organisation list';
  const portal = page.getByRole('region', { name: 'Platform admin portal' });
  const row = portal.getByRole('listitem').filter({ hasText: fixtureOrg });
  let pageLoads = 0;
  while (await row.count() === 0 && pageLoads < 8) {
    const more = portal.getByRole('button', { name: 'Load more organisations', exact: true });
    if (!await more.count()) break;
    await more.click();
    pageLoads++;
  }
  assert.ok(pageLoads > 0, 'Admin overview should paginate beyond its first 25 organisations');
  await expect(row.getByText('Active', { exact: true })).toBeVisible({ timeout: 20000 });
  const approvalHistoryButton = row.getByRole('button', { name: 'Approval history', exact: true });
  const approvalHistory = portal.getByRole('region', { name: 'Approval history' });
  await expect(row.getByText('Approval: pending', { exact: true })).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'Admin approval list overflows at mobile width');
  stage = 'empty organisation approval history';
  const [emptyApprovalHistoryResponse] = await Promise.all([
    page.waitForResponse(response => response.url() === origin + '/api/workflow/adminOrganisationApprovalHistoryPage'),
    (async () => { await approvalHistoryButton.focus(); await page.keyboard.press('Enter'); })(),
  ]);
  assert.equal(emptyApprovalHistoryResponse.status(), 200, 'Empty approval history request status');
  assert.deepEqual((await emptyApprovalHistoryResponse.json()).result, { events: [], nextBefore: null }, 'Empty approval history payload');
  await expect(approvalHistory.getByText('No approval decisions recorded.')).toBeVisible({ timeout: 20000 });
  await expect(portal.getByRole('heading', { name: 'Organisation approval', exact: true })).toBeFocused();
  const approvalA11y = await new AxeBuilder({ page }).include('section[aria-label="Organisation approval"]').withTags(['wcag2a','wcag2aa','wcag21a','wcag21aa']).analyze();
  assert.deepEqual(approvalA11y.violations.map(item => item.id), [], 'Approval history panel should pass mobile WCAG 2.1 AA axe checks');
  await portal.getByRole('button', { name: 'Close approval panel' }).focus();
  await page.keyboard.press('Enter');
  await expect(approvalHistoryButton).toBeFocused();
  stage = 'approving synthetic organisation';
  const setApproved = row.getByRole('button', { name: 'Set approved', exact: true });
  await approvalHistoryButton.focus();
  await page.keyboard.press('Shift+Tab');
  await expect(row.getByRole('button', { name: 'Set pending', exact: true })).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(row.getByRole('button', { name: 'Set rejected', exact: true })).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(setApproved).toBeFocused();
  await page.keyboard.press('Enter');
  const approvalReason = portal.getByLabel('Reason for setting approved');
  await expect(approvalReason).toBeFocused();
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'Approval decision panel overflows at mobile width');
  const decisionA11y = await new AxeBuilder({ page }).include('section[aria-label="Organisation approval"]').withTags(['wcag2a','wcag2aa','wcag21a','wcag21aa']).analyze();
  assert.deepEqual(decisionA11y.violations.map(item => item.id), [], 'Approval decision panel should pass mobile WCAG 2.1 AA axe checks');
  await approvalReason.fill(approvalReasons[0]);
  await page.keyboard.press('Tab');
  await expect(portal.getByRole('button', { name: 'Confirm approved', exact: true })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(row.getByText('Approval: approved', { exact: true })).toBeVisible({ timeout: 20000 });
  await expect(setApproved).toBeFocused();
  await page.setViewportSize({ width: 1280, height: 800 });
  stage = 'rejecting synthetic organisation';
  await row.getByRole('button', { name: 'Set rejected', exact: true }).click();
  await portal.getByLabel('Reason for setting rejected').fill(approvalReasons[1]);
  await portal.getByRole('button', { name: 'Confirm rejected', exact: true }).click();
  await expect(row.getByText('Approval: rejected', { exact: true })).toBeVisible({ timeout: 20000 });
  console.log('ok - admin approved and rejected the disposable organisation with visible state updates');
  stage = 'retrying a pending approval decision after a lost response';
  await row.getByRole('button', { name: 'Set pending', exact: true }).click();
  await portal.getByLabel('Reason for setting pending').fill(approvalReasons[2]);
  let droppedApprovalResponse = false;
  let approvalPayload: unknown;
  await page.route('**/api/workflow/adminSetOrganisationApproval', async route => {
    const payload = route.request().postDataJSON();
    if (approvalPayload === undefined) approvalPayload = payload;
    else assert.deepEqual(payload, approvalPayload, 'Approval retry must preserve its original request ID and decision');
    const response = await route.fetch();
    if (!droppedApprovalResponse) { droppedApprovalResponse = true; await route.abort(); return; }
    await route.fulfill({ response });
  });
  await portal.getByRole('button', { name: 'Confirm pending', exact: true }).click();
  await expect(portal.getByRole('button', { name: 'Retry same decision', exact: true })).toBeVisible({ timeout: 20000 });
  await portal.getByRole('button', { name: 'Retry same decision', exact: true }).click();
  await expect(row.getByText('Approval: pending', { exact: true })).toBeVisible({ timeout: 20000 });
  await page.unroute('**/api/workflow/adminSetOrganisationApproval');
  assert.equal(droppedApprovalResponse, true);
  assert.ok(approvalPayload && typeof approvalPayload === 'object' && 'requestId' in approvalPayload,
    'Approval retry should carry the original idempotency request ID');
  const retriedApprovalId = (approvalPayload as { requestId: string }).requestId;
  stage = 're-approving organisation after pending decision';
  await row.getByRole('button', { name: 'Set approved', exact: true }).click();
  await portal.getByLabel('Reason for setting approved').fill(approvalReasons[3]);
  await portal.getByRole('button', { name: 'Confirm approved', exact: true }).click();
  await expect(row.getByText('Approval: approved', { exact: true })).toBeVisible({ timeout: 20000 });
  const approvalCheck = new Client(config);
  try {
    await approvalCheck.connect();
    const { rows: [state] } = await approvalCheck.query(`SELECT o.approval_state,
      (SELECT count(*)::int FROM venture_audit.organisation_approval_events e
       JOIN venture_data.people p ON p.person_id=e.actor
       WHERE e.org_id=o.org_id AND p.auth_subject=$2 AND e.reason=ANY($3::text[])) AS events,
      (SELECT count(DISTINCT e.request_id)::int FROM venture_audit.organisation_approval_events e
       JOIN venture_data.people p ON p.person_id=e.actor
       WHERE e.org_id=o.org_id AND p.auth_subject=$2 AND e.reason=ANY($3::text[])) AS request_ids,
      (SELECT count(*)::int FROM venture_audit.organisation_approval_events e
       WHERE e.org_id=o.org_id AND e.request_id=$4) AS retried_request_events
      FROM venture_data.organizations o WHERE o.org_id=$1`, [fixtureOrg, subject, approvalReasons.slice(0, 4), retriedApprovalId]);
    assert.deepEqual(state, { approval_state: 'approved', events: 4, request_ids: 4, retried_request_events: 1 });
  } finally { await approvalCheck.end().catch(() => {}); }
  const approvalHistorySeed = new Client(config);
  try {
    await approvalHistorySeed.connect();
    const seeded = await approvalHistorySeed.query(`INSERT INTO venture_audit.organisation_approval_events
      (request_id,org_id,actor,previous_state,target_state,reason,changed,occurred_at)
      SELECT gen_random_uuid(),$1,p.person_id,'pending','approved',$3,true,now()-make_interval(days=>n)
      FROM venture_data.people p CROSS JOIN generate_series(1,20) n WHERE p.auth_subject=$2`,
      [fixtureOrg, subject, approvalReasons[4]]);
    assert.equal(seeded.rowCount, 20, 'Approval history fixture must seed enough older entries to test keyset paging');
  } finally { await approvalHistorySeed.end().catch(() => {}); }
  stage = 'paging organisation approval history';
  await approvalHistoryButton.click();
  const approvalEvents = approvalHistory.getByRole('list');
  await expect(approvalEvents.getByRole('listitem')).toHaveCount(20, { timeout: 20000 });
  await expect(approvalHistory.getByText(approvalReasons[3])).toBeVisible();
  await expect(approvalHistory.getByText(approvalReasons[2])).toBeVisible();
  await expect(approvalHistory.getByText(approvalReasons[1])).toBeVisible();
  await expect(approvalHistory.getByText(approvalReasons[0])).toBeVisible();
  await approvalHistory.getByRole('button', { name: 'Load more approval history' }).click();
  await expect(approvalEvents.getByRole('listitem')).toHaveCount(24, { timeout: 20000 });
  await expect(approvalHistory.getByRole('button', { name: 'Load more approval history' })).toHaveCount(0);
  await expect(approvalHistory.getByText(approvalReasons[4]).first()).toBeVisible();
  await portal.getByRole('button', { name: 'Close approval panel' }).click();
  console.log('ok - approval history exposes reasoned decisions and pages older events with its composite cursor');
  await resetPreviewRateLimit();
  const historyButton = row.getByRole('button', { name: 'Status history' });
  const history = portal.getByRole('region', { name: 'Organisation status history' });
  stage = 'empty organisation status history';
  await page.setViewportSize({ width: 390, height: 844 });
  await historyButton.focus();
  await page.keyboard.press('Enter');
  await expect(history.getByText('No status changes have been recorded for this organisation.')).toBeVisible({ timeout: 20000 });
  await expect(history.getByRole('heading', { name: 'Organisation status history' })).toBeFocused();
  const statusHistoryHeadingId = await history.getByRole('heading', { name: 'Organisation status history' }).getAttribute('id');
  assert.ok(statusHistoryHeadingId, 'Status history panel should expose a heading ID');
  const statusHistoryA11y = await new AxeBuilder({ page }).include(`section[aria-labelledby="${statusHistoryHeadingId}"]`).withTags(['wcag2a','wcag2aa','wcag21a','wcag21aa']).analyze();
  assert.deepEqual(statusHistoryA11y.violations.map(item => item.id), [], 'Status history panel should pass mobile WCAG 2.1 AA axe checks');
  await history.getByRole('button', { name: 'Close history' }).focus();
  await page.keyboard.press('Enter');
  await expect(historyButton).toBeFocused();
  stage = 'opening organisation suspension form';
  const suspendButton = row.getByRole('button', { name: 'Suspend', exact: true });
  await suspendButton.focus();
  await page.keyboard.press('Enter');
  stage = 'entering organisation suspension reason';
  const statusReason = portal.getByLabel('Reason for status change');
  await expect(statusReason).toBeFocused();
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'Organisation status panel overflows at mobile width');
  const statusA11y = await new AxeBuilder({ page }).include('form[aria-label="Organisation status change"]').withTags(['wcag2a','wcag2aa','wcag21a','wcag21aa']).analyze();
  assert.deepEqual(statusA11y.violations.map(item => item.id), [], 'Organisation status panel should pass mobile WCAG 2.1 AA axe checks');
  await statusReason.fill(suspendReason);
  await page.keyboard.press('Tab');
  await expect(portal.getByRole('button', { name: 'Confirm suspension', exact: true })).toBeFocused();
  stage = 'submitting organisation suspension';
  const [suspensionResponse] = await Promise.all([
    page.waitForResponse(response => response.url() === origin + '/api/workflow/adminSetOrganisationStatus'),
    page.keyboard.press('Enter'),
  ]);
  assert.equal(suspensionResponse.status(), 200, 'Organisation suspension request status');
  assert.equal((await suspensionResponse.json()).result.active, false, 'Organisation suspension result');
  await expect(row.getByText('Inactive', { exact: true })).toBeVisible({ timeout: 20000 });
  const reactivateButton = row.getByRole('button', { name: 'Reactivate', exact: true });
  await expect(reactivateButton).toBeFocused();
  console.log('ok - administrator suspended disposable organisation through browser');
  stage = 'reactivating disposable organisation';
  await page.keyboard.press('Enter');
  const reactivateReason = portal.getByLabel('Reason for status change');
  await expect(reactivateReason).toBeFocused();
  await reactivateReason.fill(restoreReason);
  await page.keyboard.press('Tab');
  await expect(portal.getByRole('button', { name: 'Confirm reactivation', exact: true })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(row.getByText('Active', { exact: true })).toBeVisible({ timeout: 20000 });
  await expect(row.getByRole('button', { name: 'Suspend', exact: true })).toBeFocused();
  await page.setViewportSize({ width: 1280, height: 800 });
  const inspector = new Client(config);
  try {
    await inspector.connect();
    const { rows: [state] } = await inspector.query(`SELECT o.active,
      (SELECT count(*)::int FROM venture_audit.organisation_status_events e JOIN venture_data.people p ON p.person_id=e.actor
       WHERE e.org_id=o.org_id AND p.auth_subject=$2 AND e.reason IN ($3,$4)) AS events
      FROM venture_data.organizations o WHERE o.org_id=$1`, [fixtureOrg, subject, suspendReason, restoreReason]);
    assert.equal(state?.active, true);
    assert.equal(state?.events, 2);
    const older = await inspector.query(`INSERT INTO venture_audit.organisation_status_events
      (request_id,org_id,actor,previous_active,target_active,reason,changed,occurred_at)
      SELECT gen_random_uuid(),$1,p.person_id,true,true,$3,false,now()-interval '1 day'
      FROM venture_data.people p CROSS JOIN generate_series(1,20) WHERE p.auth_subject=$2`, [fixtureOrg, subject, olderReason]);
    assert.equal(older.rowCount, 20);
  } finally { await inspector.end().catch(() => {}); }
  stage = 'admin browses recorded history';
  await historyButton.click();
  const events = history.getByRole('list', { name: 'Recorded status events' }).getByRole('listitem');
  await expect(events).toHaveCount(20, { timeout: 20000 });
  await expect(events.nth(0).getByText(restoreReason)).toBeVisible();
  await expect(events.nth(1).getByText(suspendReason)).toBeVisible();
  await expect(events.nth(2).getByRole('heading', { name: 'No status change' })).toBeVisible();
  await expect(events.nth(0).getByText('Admin ID:', { exact: false })).toBeVisible();
  await history.getByRole('button', { name: 'Load older events' }).click();
  await expect(events).toHaveCount(22, { timeout: 20000 });
  await expect(history.getByRole('button', { name: 'Load older events' })).toHaveCount(0);
  await history.getByRole('button', { name: 'Close history' }).click();
  await expect(historyButton).toBeFocused();
  console.log('ok - scoped audit history shows real changes and orders older events across pages');
  stage = 'paging the admin account access list';
  const access = page.getByRole('region', { name: 'Account access' });
  const accessRow = access.getByRole('listitem').filter({ hasText: accessPerson });
  let accessPages = 0;
  while (await accessRow.count() === 0 && accessPages < 50) {
    const moreAccounts = access.getByRole('button', { name: 'Load more accounts', exact: true });
    if (!await moreAccounts.count()) break;
    await moreAccounts.click();
    accessPages++;
  }
  await expect(accessRow).toHaveCount(1, { timeout: 20000 });
  await expect(accessRow.getByText('Platform admin', { exact: false })).toBeVisible();
  stage = 'renewing synthetic account eligibility';
  await accessRow.getByRole('button', { name: 'Renew eligibility', exact: true }).click();
  await access.getByLabel('Renew eligibility for').selectOption('90');
  await access.getByLabel('Reason', { exact: true }).fill(eligibilityReason);
  const eligibilityA11y = await new AxeBuilder({ page }).include('[aria-labelledby="admin-account-access-heading"]').withTags(['wcag2a','wcag2aa','wcag21a','wcag21aa']).analyze();
  assert.equal(eligibilityA11y.violations.length, 0, 'Account eligibility renewal UI should pass WCAG 2.1 AA axe checks');
  let droppedEligibilityResponse = false;
  let eligibilityPayload: unknown;
  await page.route('**/api/workflow/adminRenewPersonEligibility', async route => {
    const payload = route.request().postDataJSON();
    if (eligibilityPayload === undefined) eligibilityPayload = payload;
    else assert.deepEqual(payload, eligibilityPayload, 'Eligibility retry must preserve the complete original request');
    const response = await route.fetch();
    if (!droppedEligibilityResponse) { droppedEligibilityResponse = true; await route.abort(); return; }
    await route.fulfill({ response });
  });
  await access.getByRole('button', { name: 'Confirm renewal', exact: true }).click();
  await expect(access.getByRole('button', { name: 'Retry same request', exact: true })).toBeVisible({ timeout: 20000 });
  await access.getByRole('button', { name: 'Retry same request', exact: true }).click();
  await expect(access.getByRole('status').filter({ hasText: 'Eligibility renewed through' })).toBeVisible({ timeout: 20000 });
  await page.unroute('**/api/workflow/adminRenewPersonEligibility');
  await expect(accessRow.getByText(/eligible until/)).toBeVisible();
  const eligibilityCheck = new Client(config);
  try {
    await eligibilityCheck.connect();
    const { rows: [state] } = await eligibilityCheck.query(`SELECT p.eligible_until>clock_timestamp()+interval '89 days' AS renewed,
      (SELECT count(*)::int FROM venture_audit.person_eligibility_events WHERE target_person=$1 AND actor=(SELECT person_id FROM venture_data.people WHERE auth_subject=$2) AND reason=$3) AS events
      FROM venture_data.people p WHERE p.person_id=$1 AND p.active`, [accessPerson, subject, eligibilityReason]);
    assert.deepEqual(state, { renewed: true, events: 1 });
  } finally { await eligibilityCheck.end().catch(() => {}); }
  console.log('ok - admin renewed synthetic eligibility with a bounded duration and one audit event');
  stage = 'revoking a synthetic platform account';
  await accessRow.getByRole('button', { name: 'Revoke access', exact: true }).click();
  await access.getByLabel('Reason', { exact: true }).fill(accessReason);
  await access.getByRole('button', { name: 'Confirm revocation', exact: true }).click();
  await expect(access.getByRole('status').filter({ hasText: 'Account access revoked and recorded.' })).toBeVisible({ timeout: 20000 });
  await expect(accessRow.getByText('Inactive', { exact: false })).toBeVisible();
  await expect(accessRow.getByText('No platform admin role', { exact: false })).toBeVisible();
  const accessCheck = new Client(config);
  try {
    await accessCheck.connect();
    const { rows: [state] } = await accessCheck.query(`SELECT p.active, a.active AS admin_active,
      (SELECT count(*)::int FROM venture_audit.person_access_events WHERE target_person=$1 AND reason=$3) AS events
      FROM venture_data.people p JOIN venture_data.platform_admins a USING(person_id)
      WHERE p.person_id=$1 AND p.auth_subject=$2`, [accessPerson, accessSubject, accessReason]);
    assert.deepEqual(state, { active: false, admin_active: false, events: 1 });
  } finally { await accessCheck.end().catch(() => {}); }
  console.log('ok - admin revoked synthetic account and platform role through browser; one audit event recorded');
  await resetPreviewRateLimit();
  stage = 'opening organisation support workspace';
  const accountToggle = page.getByRole('button', { name: 'Account and workspace' });
  await accountToggle.click();
  await expect(accountToggle).toHaveAttribute('aria-expanded', 'true');
  const workspaceForm = page.locator('#workspace-access-form');
  await workspaceForm.locator('select').nth(0).selectOption('organisation');
  stage = 'finding organisation workspace for support test';
  await page.getByRole('button', { name: 'Find my organisations' }).click();
  await expect(page.locator('[data-account-status]')).toHaveText('Choose an available organisation.', { timeout: 20000 });
  stage = 'selecting disposable organisation for support test';
  await workspaceForm.locator('select').nth(1).selectOption(fixtureOrg);
  const organisationPage = page.waitForResponse(response => new URL(response.url()).pathname === '/api/workspaces/organisation/' + fixtureOrg);
  await page.getByRole('button', { name: 'Check access' }).click();
  await expect(page.locator('[data-account-status]')).toHaveText('Workspace access confirmed.', { timeout: 20000 });
  assert.equal((await organisationPage).status(), 200);
  await page.getByRole('button', { name: 'Support', exact: true }).click();
  const supportDesk = page.getByRole('region', { name: 'Support requests' });
  stage = 'submitting support request from organisation workspace';
  await supportDesk.getByLabel('Short title').fill(supportTitle);
  await supportDesk.getByLabel('What happened?').fill('Synthetic browser test: please confirm this request is handled in the admin queue.');
  await supportDesk.getByRole('button', { name: 'Submit request' }).click();
  await expect(supportDesk.getByRole('status').filter({ hasText: 'Your request was submitted' })).toBeVisible({ timeout: 20000 });
  const supportLookup = new Client(config);
  let supportTicket: string | undefined;
  try {
    await supportLookup.connect();
    const { rows } = await supportLookup.query(`SELECT r.ticket_id FROM venture_data.support_requests r
      JOIN venture_data.people p ON p.person_id=r.requester_id WHERE r.org_id=$1 AND p.auth_subject=$2 AND r.title=$3`,
      [fixtureOrg, subject, supportTitle]);
    assert.equal(rows.length, 1, 'Browser support submission should create exactly one synthetic request');
    supportTicket = rows[0].ticket_id;
  } finally { await supportLookup.end().catch(() => {}); }
  assert.ok(supportTicket);
  stage = 'admin responds to browser support request';
  await page.getByRole('button', { name: 'Account and workspace' }).click();
  await workspaceForm.locator('select').nth(0).selectOption('admin');
  const adminPageAgain = page.waitForResponse(response => new URL(response.url()).pathname === '/api/workflow/adminOrganisationPage');
  await page.getByRole('button', { name: 'Check access' }).click();
  await expect(page.locator('[data-account-status]')).toHaveText('Workspace access confirmed.', { timeout: 20000 });
  assert.equal((await adminPageAgain).status(), 200);
  const queue = page.getByRole('region', { name: 'Platform support queue' });
  const supportRow = queue.locator('article').filter({ hasText: supportTitle });
  await expect(supportRow).toBeVisible({ timeout: 20000 });
  await supportRow.getByLabel('Visible response').fill(supportResponse);
  await supportRow.getByRole('button', { name: 'Save response' }).click();
  await expect(queue.getByRole('status').filter({ hasText: 'Support response saved.' })).toBeVisible({ timeout: 20000 });
  stage = 'confirming response in organisation workspace';
  await page.getByRole('button', { name: 'Account and workspace' }).click();
  await workspaceForm.locator('select').nth(0).selectOption('organisation');
  await page.getByRole('button', { name: 'Find my organisations' }).click();
  await expect(page.locator('[data-account-status]')).toHaveText('Choose an available organisation.', { timeout: 20000 });
  await workspaceForm.locator('select').nth(1).selectOption(fixtureOrg);
  await page.getByRole('button', { name: 'Check access' }).click();
  await expect(page.locator('[data-account-status]')).toHaveText('Workspace access confirmed.', { timeout: 20000 });
  await page.getByRole('button', { name: 'Support', exact: true }).click();
  await expect(page.getByText(supportResponse, { exact: true })).toBeVisible({ timeout: 20000 });
  console.log('ok - organisation member submitted support and verified the admin response in browser');
  await page.getByRole('button', { name: 'Account and workspace' }).click();
  await page.getByRole('button', { name: 'Sign out', exact: true }).click();
  await expect(page.locator('[data-account-status]')).toHaveText('Signed out.');
  console.log('ok - administrator reactivated organisation and two audit events were recorded');
} catch (error) {
  console.error(`Synthetic admin browser test failed during ${stage}; credentials and traces are not recorded.`);
  if (error instanceof Error) console.error(error.message.split('\n').slice(0, 8).join('\n').slice(0, 1200));
  process.exitCode = 1;
} finally {
  await browser?.close().catch(() => {});
  server?.kill();
  if (fixtureCreated) try { await fixture(false); console.log('ok - disposable organisation fixture cleaned up'); }
  catch { console.error('Disposable organisation cleanup failed; inspect the fixed test fixture before rerunning.'); process.exitCode = 1; }
  try { await resetPreviewRateLimit(); }
  catch { console.error('Disposable admin browser rate-limit cleanup failed.'); process.exitCode = 1; }
}
