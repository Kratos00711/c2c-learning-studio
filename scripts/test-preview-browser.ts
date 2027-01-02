import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import { resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium, expect, type Browser, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { Client } from 'pg';
import { previewTotp } from './preview-totp.ts';
import { attachSafeDiagnostics } from './safe-test-server-diagnostics.ts';
import { syntheticAdminConfig, syntheticAuthOrigin, syntheticGatewayPassword } from './synthetic-config.ts';

const origin = 'http://127.0.0.1:54814';
const email = process.env.VENTURE_PREVIEW_EMAIL;
const password = process.env.VENTURE_PREVIEW_PASSWORD;
const secret = process.env.VENTURE_PREVIEW_TOTP_SECRET;
const previewOrg = process.env.VENTURE_PREVIEW_ORG;
assert.ok(process.env.VENTURE_SUPABASE_URL === syntheticAuthOrigin, 'Wrong synthetic project');
syntheticGatewayPassword(process.env.VENTURE_DATABASE_URL ?? '');
assert.ok(email && email.startsWith('preview-') && email.endsWith('@example.test') && password && secret && previewOrg && /^[0-9a-f-]{36}$/i.test(previewOrg), 'Missing synthetic preview credentials');
const previewEmail: string = email;
const previewPassword: string = password;

async function resetPreviewRateLimits() {
  const limits = new Client(syntheticAdminConfig());
  try {
    await limits.connect();
    await limits.query('DELETE FROM venture_limits.buckets WHERE subject=(SELECT id FROM auth.users WHERE email=$1)', [previewEmail]);
  } finally { await limits.end(); }
}
await resetPreviewRateLimits();
console.log('ok - cleared only the synthetic preview account test rate buckets');

let server: ChildProcess | undefined;
let browser: Browser | undefined;
let diagnosticPage: Page | undefined;
const serverErrors: string[] = [];
let stage = 'starting browser test';
try {
  try {
    await fetch(origin, { signal: AbortSignal.timeout(1000) });
    throw new Error('Browser test port is already occupied');
  } catch (error) {
    if ((error as Error).message === 'Browser test port is already occupied') throw error;
  }
  const env = { ...process.env, VENTURE_ORIGIN: origin, NEXT_TELEMETRY_DISABLED: '1' };
  for (const key of Object.keys(env)) if (key.startsWith('VENTURE_PREVIEW_') || key.startsWith('VENTURE_STAGING_')) delete env[key as keyof typeof env];
  server = spawn(process.execPath, [resolve('node_modules/next/dist/bin/next'), 'start', '-H', '127.0.0.1', '-p', '54814'], { env, stdio: ['ignore', 'ignore', 'pipe'] });
  attachSafeDiagnostics(server);
  let ready = false;
  for (let i = 0; i < 50; i++) {
    if (server.exitCode !== null) throw new Error('Local browser test server exited');
    try { if ((await fetch(origin, { signal: AbortSignal.timeout(1000) })).ok) { ready = true; break; } } catch { /* starting */ }
    await delay(200);
  }
  assert.ok(ready, 'Local browser test server did not become ready');
  browser = await chromium.launch({ channel: 'msedge', headless: true });
  const context = await browser.newContext({ reducedMotion: 'reduce', viewport: { width: 1280, height: 800 } });
  // Credentials are entered only into the locally spawned, pinned test server.
  await context.route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
  const page = await context.newPage();
  diagnosticPage = page;
  page.setDefaultTimeout(8000);
  page.on('response', response => {
    const url = new URL(response.url());
    if (url.origin === origin && response.status() >= 500 && /^\/api\/(?:auth|workflow)\/[A-Za-z0-9-]+$/.test(url.pathname)) {
      serverErrors.push(`${url.pathname} HTTP ${response.status()}`);
      if (serverErrors.length > 10) serverErrors.shift();
    }
    if (new URL(response.url()).pathname === '/api/auth/sign-in' && !response.ok())
      console.error(`Synthetic browser sign-in returned HTTP ${response.status()}.`);
    if (new URL(response.url()).pathname === '/api/workspaces/list' && !response.ok())
      console.error(`Synthetic workspace discovery returned HTTP ${response.status()}.`);
    if (new URL(response.url()).pathname === '/api/workspaces/admin' && !response.ok())
      console.error(`Synthetic admin access returned HTTP ${response.status()}.`);
  });
  const status = page.locator('section[aria-label="Workspace access"] [data-account-status]');
  const workspace = page.locator('#workspace-access-form select').first();
  const accessibility = async (label: string) => {
    const result = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
    if (result.violations.length) {
      console.error(`Accessibility issues in ${label}: ${result.violations.map(item => `${item.id}(${item.nodes.length})`).join(', ')}`);
      if (label.startsWith('public home') || label.includes('dark theme')) for (const issue of result.violations) for (const node of issue.nodes) console.error(`${issue.id}: ${node.target.join(' ')} ${node.failureSummary ?? ''}`);
      throw new Error('Accessibility checks failed');
    }
    console.log(`ok - automated accessibility checks: ${label}`);
  };
  const login = async (code?: string) => {
    await page.getByLabel('Email', { exact: true }).fill(previewEmail);
    await page.getByLabel('Password', { exact: true }).fill(previewPassword);
    if (code) await page.getByLabel('Authenticator code for staff and admins').fill(code);
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await expect(status).toHaveText('Signed in.', { timeout: 20000 });
  };
  stage = 'legacy workspace access';
  await page.goto(origin + '/access');
  await expect(page.getByRole('heading', { name: 'Learning workspaces' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Sign in', exact: true })).toBeVisible();
  stage = 'public home';
  await page.goto(origin);
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Learn by');
  await accessibility('public home');
  stage = 'public about route and navigation';
  await page.getByRole('button', { name: 'About', exact: true }).click();
  await page.getByRole('button', { name: 'About c2c' }).click();
  await expect(page).toHaveURL(origin + '/about');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('A learning studio');
  await accessibility('public about');
  console.log('ok - public about route opens from the Figma landing page');
  await page.goto(origin);
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Learn by');
  stage = 'public contact section uses the real workspace support flow';
  await page.getByRole('button', { name: 'Contact', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Open a line.' })).toBeVisible();
  const contactWorkspace = page.getByRole('button', { name: 'Open workspace to contact support', exact: true });
  await expect(contactWorkspace).toBeVisible();
  await accessibility('public home contact');
  await contactWorkspace.click();
  await expect(page).toHaveURL(origin + '/contact');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Private support');
  await accessibility('public contact');
  await page.getByRole('link', { name: /Open workspace/ }).first().click();
  await expect(page).toHaveURL(origin + '/studio');
  console.log('ok - public contact page routes to the real signed-in support workspace');
  await page.goto(origin);
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Learn by');
  await page.screenshot({ path: resolve('evidence/c2c-home-desktop.png') });
  stage = 'public home dark theme accessibility';
  const homeTheme = page.getByRole('button', { name: 'Dark mode' });
  const initialHomeTheme = await homeTheme.getAttribute('aria-pressed');
  if (initialHomeTheme !== 'true') {
    await homeTheme.click();
    await expect(homeTheme).toHaveAttribute('aria-pressed', 'true');
  }
  await accessibility('public home dark theme');
  if (initialHomeTheme !== 'true') {
    await homeTheme.click();
    await expect(homeTheme).toHaveAttribute('aria-pressed', 'false');
  }
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  stage = 'animated theme transition';
  const beforeWave = await homeTheme.getAttribute('aria-pressed');
  await homeTheme.click();
  await expect(page.locator('svg.fixed[aria-hidden="true"]')).toBeVisible();
  await expect(homeTheme).toHaveAttribute('aria-pressed', beforeWave === 'true' ? 'false' : 'true', { timeout: 5000 });
  await homeTheme.click();
  await expect(homeTheme).toHaveAttribute('aria-pressed', beforeWave ?? 'false', { timeout: 5000 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  console.log('ok - dark-theme contrast and animated theme transition');
  stage = 'account recovery request and reset form';
  await page.goto(origin + '/access');
  let recoveryRequests = 0;
  let recoveryCompletions = 0;
  await page.route('**/api/auth/recover', async route => {
    const request = route.request().postDataJSON();
    if (request.action === 'request') {
      recoveryRequests++;
      assert.deepEqual(request, { action: 'request', email: 'preview-recovery@example.test' });
      return route.fulfill({ json: { requested: true } });
    }
    recoveryCompletions++;
    assert.equal(request.action, 'complete');
    assert.equal(request.password, 'a sufficiently long new password');
    assert.equal(request.refreshToken, 'abcdefghijklmnopqrstuvwxyz0123456789');
    return route.fulfill({ json: { updated: true } });
  });
  const accessEmail = page.getByLabel('Email', { exact: true });
  await accessEmail.fill('preview-recovery@example.test');
  await page.getByRole('button', { name: 'Forgot password?' }).click();
  await page.getByRole('button', { name: 'Send recovery link' }).click();
  await expect(page.getByText('If an invited account matches that email, a recovery link has been sent.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Sign in', exact: true })).toHaveCount(0);
  await page.goto(`${origin}/reset-password#access_token=header.payload.signature&refresh_token=abcdefghijklmnopqrstuvwxyz0123456789&type=recovery`);
  await expect(page.getByLabel('New password', { exact: true })).toBeVisible();
  await page.getByLabel('New password', { exact: true }).fill('a sufficiently long new password');
  await page.getByLabel('Confirm new password', { exact: true }).fill('different password');
  await page.getByRole('button', { name: 'Update password' }).click();
  await expect(page.getByText('The passwords do not match.', { exact: true })).toBeVisible();
  assert.equal(recoveryCompletions, 0);
  await page.getByLabel('Confirm new password', { exact: true }).fill('a sufficiently long new password');
  await page.getByRole('button', { name: 'Update password' }).click();
  await expect(page.getByRole('status')).toHaveText('Password updated. All sessions were signed out; sign in again with the new password.');
  await expect(page).toHaveURL(origin + '/reset-password');
  assert.equal(recoveryRequests, 1);
  assert.equal(recoveryCompletions, 1);
  await page.unroute('**/api/auth/recover');
  console.log('ok - account recovery hides account existence, removes recovery tokens from the address, and requires password confirmation (API responses simulated)');
  await page.goto(origin);
  const homeNav = page.getByRole('navigation', { name: 'Home sections' });
  await homeNav.getByRole('button', { name: 'How it works' }).click();
  await expect(page.getByRole('heading', { name: 'Three roles. One workflow.' })).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'Mobile home overflows horizontally');
  await page.getByRole('button', { name: 'Open menu' }).click();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'Open menu' })).toBeFocused();
  await page.getByRole('button', { name: 'Open menu' }).click();
  await homeNav.getByRole('button', { name: 'Teach' }).click();
  await expect(page.getByRole('heading', { name: 'From lesson to release.' })).toBeVisible();
  await accessibility('public home at mobile width');
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(origin + '/studio');
  stage = 'c2c theme and responsive shell';
  await expect(page.getByRole('heading', { name: 'Learn by building real things.' })).toBeVisible();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: 'Skip to content' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('#studio-main')).toBeFocused();
  stage = 'sign-in accessibility';
  await accessibility('sign-in');
  const theme = page.getByRole('button', { name: 'Dark mode' });
  const initialTheme = await theme.getAttribute('aria-pressed');
  await theme.click();
  await expect(theme).toHaveAttribute('aria-pressed', initialTheme === 'true' ? 'false' : 'true');
  await theme.click();
  await expect(theme).toHaveAttribute('aria-pressed', initialTheme ?? 'false');
  await page.screenshot({ path: resolve('evidence/c2c-studio-preview.png') });
  await page.setViewportSize({ width: 390, height: 844 });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'Mobile shell overflows horizontally');
  await page.setViewportSize({ width: 1280, height: 800 });
  stage = 'password sign-in and student access';
  await login();
  stage = 'admin MFA denial';
  await workspace.selectOption('admin');
  stage = 'submitting admin access without MFA';
  await page.getByRole('button', { name: 'Check access' }).click();
  stage = 'checking admin MFA denial message';
  await expect(status).toContainText('authenticator code');
  stage = 'admin eligibility action requires MFA';
  const eligibilityDenial = await page.evaluate(async () => {
    const response = await fetch('/api/workflow/adminRenewPersonEligibility', {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Venture-Request': '1' },
      body: JSON.stringify({ personId: '00000000-0000-4000-8000-000000000001', requestId: crypto.randomUUID(), days: 90, reason: 'MFA denial check' }),
    });
    return { status: response.status, body: await response.json() };
  });
  assert.deepEqual(eligibilityDenial, { status: 403, body: { error: 'mfa_required' } });
  console.log('ok - account eligibility renewal requires staff/admin MFA');
  stage = 'student organisation discovery';
  await workspace.selectOption('student');
  const discoveryResponsePromise = page.waitForResponse(response => new URL(response.url()).pathname === '/api/workspaces/list');
  await page.getByRole('button', { name: 'Find my organisations' }).click();
  const discoveryResponse = await discoveryResponsePromise;
  assert.equal(discoveryResponse.status(), 200, 'Workspace discovery HTTP status');
  const discoveryPayload = await discoveryResponse.json();
  assert.ok(Array.isArray(discoveryPayload.workspaces), 'Workspace discovery returns a page array');
  assert.ok(discoveryPayload.workspaces.some((item: { organisationId: string }) => item.organisationId === previewOrg), 'Real workspace discovery includes the synthetic student organisation');
  assert.ok(discoveryPayload.nextAfter === null || typeof discoveryPayload.nextAfter === 'string', 'Workspace discovery cursor is nullable');
  await expect(status).toHaveText('Choose an available organisation.');
  stage = 'workspace picker page append and deduplication';
  const pickerCursor = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
  const firstPickerPage = [
    { organisationId: previewOrg },
    ...Array.from({ length: 24 }, (_, index) => ({ organisationId: `00000000-0000-4000-8000-${String(900 + index).padStart(12, '0')}` })),
  ];
  const extraPickerOrganisation = 'ffffffff-ffff-4fff-8fff-ffffffffffff';
  const pickerRequests: Record<string, unknown>[] = [];
  await page.route('**/api/workspaces/list', async route => {
    const request = route.request().postDataJSON() as Record<string, unknown>;
    pickerRequests.push(request);
    if (pickerRequests.length === 1) {
      assert.equal(request.workspace, 'student');
      assert.equal(request.after, null);
      return route.fulfill({ json: { workspaces: firstPickerPage, nextAfter: pickerCursor } });
    }
    assert.equal(request.workspace, 'student');
    assert.equal(request.after, pickerCursor, 'Picker continuation uses the same last-visible cursor');
    return route.fulfill({ json: { workspaces: [firstPickerPage[0], { organisationId: extraPickerOrganisation }], nextAfter: null } });
  });
  await page.getByRole('button', { name: 'Find my organisations' }).click();
  const organisationPicker = page.locator('select[name="organisation"]');
  await expect(organisationPicker.locator('option')).toHaveCount(25);
  await page.getByRole('button', { name: 'Load more organisations', exact: true }).click();
  await expect(organisationPicker.locator('option')).toHaveCount(26);
  assert.equal(pickerRequests.length, 2, 'Picker makes one request per page');
  await page.unroute('**/api/workspaces/list');
  await organisationPicker.selectOption(previewOrg);
  console.log('ok - real scoped workspace discovery and mocked 25-row picker continuation/deduplication');
  stage = 'student workspace access';
  // Deliberately intercept one read to exercise the real dashboard's error and retry state.
  await page.route('**/api/workflow/courseProgress*', route => route.fulfill({ status: 503, contentType: 'application/json', body: '{"error":"temporarily_unavailable"}' }));
  const studentAccessResponse = page.waitForResponse(response => new URL(response.url()).pathname === '/api/workspaces/student/' + previewOrg);
  await page.getByRole('button', { name: 'Check access' }).click();
  const studentAccessPayload = await (await studentAccessResponse).json();
  assert.equal(studentAccessPayload.email, previewEmail, 'Student access response should expose only the authenticated account email');
  assert.equal(studentAccessPayload.mfaVerified, false, 'Student access should report the verified current-session MFA state');
  stage = 'displaying student workspace';
  await expect(page.getByRole('heading', { name: 'Your learning' })).toBeVisible();
  stage = 'verified student account summary';
  await page.getByRole('button', { name: 'Account and workspace' }).click();
  const accountSummary = page.getByRole('region', { name: 'Signed-in account details' });
  await expect(accountSummary).toContainText(previewEmail, { timeout: 20000 });
  await expect(accountSummary).toContainText('Student');
  await expect(accountSummary).toContainText('Not verified for this session');
  let authenticatorRequests = 0;
  await page.route('**/api/auth/mfa', async route => {
    const request = route.request().postDataJSON() as Record<string, unknown>;
    authenticatorRequests++;
    if (request.action === 'begin') return route.fulfill({ json: { state: 'created', setup: {
      factorId: '123e4567-e89b-42d3-a456-426614174000', qrCode: null,
      secret: 'JBSWY3DPEHPK3PXP', uri: 'otpauth://totp/c2c?secret=JBSWY3DPEHPK3PXP',
    } } });
    if (request.action === 'verify') {
      assert.equal(request.code, '123456');
      return route.fulfill({ json: { verified: true } });
    }
    return route.fulfill({ status: 400, json: { error: 'invalid_input' } });
  });
  await accountSummary.getByRole('button', { name: 'Set up authenticator' }).click();
  await expect(accountSummary).toContainText('JBSWY3DPEHPK3PXP');
  await accountSummary.getByLabel('6-digit authenticator code').fill('123456');
  await accountSummary.getByRole('button', { name: 'Verify authenticator' }).click();
  await expect(accountSummary).toContainText('Verified for this session');
  await expect(status).toContainText('Authenticator verified.');
  assert.equal(authenticatorRequests, 2);
  await page.unroute('**/api/auth/mfa');
  console.log('ok - account authenticator setup and verification UI (provider response simulated)');
  let activePasswordRecoveryRequests = 0;
  await page.route('**/api/auth/recover', async route => {
    const request = route.request().postDataJSON();
    assert.deepEqual(request, { action: 'request', email: previewEmail });
    activePasswordRecoveryRequests++;
    return route.fulfill({ json: { requested: true } });
  });
  await accountSummary.getByRole('button', { name: 'Reset password' }).click();
  const activeRecoveryForm = page.locator('form[action="/api/auth/recover"]');
  await expect(activeRecoveryForm.getByLabel('Email', { exact: true })).toHaveValue(previewEmail);
  await activeRecoveryForm.getByRole('button', { name: 'Send recovery link' }).click();
  await expect(page.locator('[data-account-status]')).toHaveText('If an invited account matches that email, a recovery link has been sent.');
  assert.equal(activePasswordRecoveryRequests, 1);
  await accountSummary.getByRole('button', { name: 'Close reset form' }).click();
  await page.unroute('**/api/auth/recover');
  console.log('ok - signed-in account settings opens password recovery for the verified email (request simulated)');
  await page.getByRole('button', { name: 'Account and workspace' }).click();
  stage = 'simulated dashboard error';
  const dashboardAlert = page.locator('section[aria-label="Student portal"] [role="alert"]');
  await expect(dashboardAlert).toBeVisible({ timeout: 20000 });
  const alertText = await dashboardAlert.innerText();
  if (!alertText.includes('temporarily unavailable')) console.error('Dashboard error kind:', alertText.includes('Too many requests') ? 'rate limit' : alertText.includes('Sign in') ? 'authentication' : 'other');
  await expect(dashboardAlert).toContainText('temporarily unavailable', { timeout: 20000 });
  await page.unroute('**/api/workflow/courseProgress*');
  stage = 'dashboard retry';
  // The preceding long UI walkthrough consumes the synthetic test user's read
  // budget. Reset only this account's synthetic rate buckets before asserting
  // the retry path, so unrelated test traffic cannot turn recovery into 429.
  await resetPreviewRateLimits();
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByText('Dashboard lists load 25 items per page and can continue through the full tenant-scoped result.', { exact: false })).toBeVisible({ timeout: 20000 });
  await expect(page.getByText('Getting started with c2c').first()).toBeVisible();
  stage = 'student dashboard accessibility';
  await accessibility('student dashboard');
  stage = 'student dashboard dark theme accessibility';
  const studentTheme = await theme.getAttribute('aria-pressed');
  if (studentTheme !== 'true') { await theme.click(); await expect(theme).toHaveAttribute('aria-pressed', 'true'); }
  await accessibility('student dashboard dark theme');
  if (studentTheme !== 'true') { await theme.click(); await expect(theme).toHaveAttribute('aria-pressed', 'false'); }
  await page.screenshot({ path: resolve('evidence/c2c-student-portal.png') });
  const studentNav = page.getByRole('navigation', { name: 'Student workspace navigation' });
  const searchButton = page.getByRole('button', { name: 'Search workspace screens' });
  const searchDialog = page.getByRole('dialog', { name: 'Search workspace screens' });
  const query = searchDialog.getByRole('searchbox', { name: 'Search screens' });
  stage = 'student workspace search';
  stage = 'workspace shortcut focus';
  await searchButton.focus();
  await page.keyboard.press('/');
  await expect(query).toBeFocused();
  stage = 'workspace search empty state';
  await expect(searchDialog.getByRole('button', { name: 'Review', exact: true })).toHaveCount(0);
  await query.fill('no such screen');
  await expect(searchDialog.getByRole('status')).toHaveText('No matching screens.');
  await query.press('Enter');
  stage = 'workspace search remains open on no match';
  await expect(searchDialog).toBeVisible();
  stage = 'workspace feedback search result';
  await query.fill('submission receipt');
  await expect(searchDialog.getByRole('button', { name: 'Feedback', exact: true })).toBeVisible();
  await query.press('Enter');
  stage = 'workspace feedback navigation';
  await expect(studentNav.getByRole('button', { name: 'Feedback', exact: true })).toHaveAttribute('aria-current', 'page');
  await expect(searchButton).toBeFocused();
  await searchButton.click();
  await page.setViewportSize({ width: 390, height: 844 });
  await accessibility('workspace search dialog at mobile width');
  await page.setViewportSize({ width: 1280, height: 844 });
  await searchDialog.getByRole('checkbox', { name: 'Use / to open search' }).uncheck();
  await page.keyboard.press('Escape');
  await expect(searchDialog).toHaveCount(0);
  await expect(searchButton).toBeFocused();
  await expect(searchButton).not.toHaveAttribute('aria-keyshortcuts', '/');
  await page.keyboard.press('/');
  await expect(searchDialog).toHaveCount(0);
  await searchButton.click();
  await searchDialog.getByRole('checkbox', { name: 'Use / to open search' }).check();
  await page.keyboard.press('Escape');
  await expect(searchDialog).toHaveCount(0);
  console.log('ok - student searches permitted screens, uses keyboard focus, and can turn off the slash shortcut');
  // Empty states are simulated; the following navigation reloads real synthetic data.
  await studentNav.getByRole('button', { name: 'Learn' }).click();
  await page.route('**/api/workflow/*', route => {
    const action=new URL(route.request().url()).pathname.split('/').at(-1);
    const pages:Record<string,unknown>={
      courseProgressPageV2:{courses:[],nextAfter:null},studentDashboardLessonPage:{lessons:[],nextAfter:null,nextUnfinished:null},
      studentQuizPage:{quizzes:[],nextAfter:null},studentLabPage:{labs:[],nextAfter:null},studentLabGradePage:{grades:[],nextAfter:null},
    };
    return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({result:pages[action??'']??[]})});
  });
  await studentNav.getByRole('button', { name: 'Today' }).click();
  stage='student dashboard empty states';
  await expect(page.getByText('No enrolled courses are available in this organisation.')).toBeVisible({ timeout: 20000 });
  await expect(page.getByText('No unfinished lesson is available in this organisation.')).toBeVisible();
  await page.unroute('**/api/workflow/*');
  stage = 'dashboard available practice summary';
  await studentNav.getByRole('button', { name: 'Learn' }).click();
  await page.route('**/api/workflow/studentQuizPage', route => route.fulfill({ json: { result: { quizzes: [
    { quizId:'11111111-1111-4111-8111-111111111111',status: 'not_started', deadline: null, serverTime: '2026-01-01T00:00:00Z' },
    { quizId:'22222222-2222-4222-8222-222222222222',status: 'closed', deadline: '2026-01-01T00:00:00Z', serverTime: '2026-01-01T00:01:00Z' },
    { quizId:'33333333-3333-4333-8333-333333333333',status: 'submitted', deadline: null, serverTime: '2026-01-01T00:00:00Z' },
  ],nextAfter:null } } }));
  await page.route('**/api/workflow/studentLabPage', route => route.fulfill({ json: { result: { labs:[
    {labId:'44444444-4444-4444-8444-444444444444',submitted:false},
    {labId:'55555555-5555-4555-8555-555555555555',submitted:true},
  ],nextAfter:null } } }));
  await studentNav.getByRole('button', { name: 'Today' }).click();
  const practiceSummary = page.getByRole('region', { name: 'Practice summary' });
  await expect(practiceSummary.getByText('2', { exact: true })).toBeVisible({ timeout: 20000 });
  await expect(practiceSummary.getByText('Closed quizzes: 1', { exact: true })).toBeVisible();
  await practiceSummary.getByRole('button', { name: 'Open Practice' }).click();
  await expect(studentNav.getByRole('button', { name: 'Practice', exact: true })).toHaveAttribute('aria-current', 'page');
  await page.unroute('**/api/workflow/studentQuizPage');
  await page.unroute('**/api/workflow/studentLabPage');
  console.log('ok - dashboard counts available practice, separates closed quizzes and opens Practice (responses simulated)');
  await studentNav.getByRole('button', { name: 'Learn' }).click();
  await studentNav.getByRole('button', { name: 'Today' }).click();
  await expect(page.getByText('Getting started with c2c').first()).toBeVisible({ timeout: 20000 });
  stage = 'course outline request validation';
  const outlineStatuses = await page.evaluate(async orgId => {
    const base = { orgId, courseId: '11111111-1111-4111-8111-000000000001' };
    const request = (body: object, credentials: RequestCredentials) => fetch('/api/workflow/studentCourseLessons', {
      method: 'POST', credentials, headers: { 'Content-Type': 'application/json', 'X-Venture-Request': '1' }, body: JSON.stringify(body),
    }).then(response => response.status);
    return [await request({ ...base, subject: '22222222-2222-4222-8222-000000000001' }, 'same-origin'), await request(base, 'omit')];
  }, previewOrg);
  assert.deepEqual(outlineStatuses, [400, 401]);
  console.log('ok - course outline rejects forged subject and anonymous requests');
  console.log('ok - dashboard error/retry and empty states (responses simulated)');
  const duplicateCourseA = '11111111-1111-4111-8111-000000000001';
  const duplicateCourseB = '22222222-2222-4222-8222-000000000001';
  await page.route('**/api/workflow/courseProgress*', route => {
    const courses=[
    { courseId: duplicateCourseA, courseTitle: 'Same title', lessonCount: 1, completedCount: 0 },
    { courseId: duplicateCourseB, courseTitle: 'Same title', lessonCount: 1, completedCount: 0 },
    ];
    const paged=route.request().url().endsWith('/courseProgressPageV2');
    const query=paged?String(route.request().postDataJSON()?.query??'').toLowerCase():'';
    const result=paged?{courses:courses.filter(item=>(item.courseTitle+' '+item.courseId).toLowerCase().includes(query)),nextAfter:null}:courses;
    return route.fulfill({status:200,json:{result}});
  });
  await page.route('**/api/workflow/studentCourseLesson*', route => {
    const requestBody=route.request().postDataJSON()??{};
    const requested = requestBody.courseId;
    const title = requested === duplicateCourseA ? 'First course lesson' : requested === duplicateCourseB ? 'Second course lesson' : 'Unexpected course';
    const lessons=[{lessonId:duplicateCourseA,title,content:'Synthetic view test.',completed:false},{lessonId:duplicateCourseB,title:'Next lesson fixture',content:'Another lesson.',completed:false}];
    const query=String(requestBody.query??'').toLowerCase(),progress=String(requestBody.progress??'all');
    const filtered=lessons.filter(item=>item.title.toLowerCase().includes(query)&&(progress==='all'||(progress==='complete'?item.completed:!item.completed)));
    return route.fulfill({status:200,json:{result:route.request().url().endsWith('/studentCourseLessons')?lessons:{lessons:filtered,nextAfter:null,focusedLesson:null}}});
  });
  stage = 'same-title course navigation';
  await studentNav.getByRole('button', { name: 'Learn' }).click();
  await studentNav.getByRole('button', { name: 'Today' }).click();
  await page.getByRole('button', { name: `Open course Same title ${duplicateCourseA}` }).click({ timeout: 20000 });
  await expect(page.getByRole('button', { name: 'Open First course lesson' })).toBeVisible();
  await page.getByRole('button', { name: 'Back to courses' }).click();
  await page.getByRole('searchbox', { name: /Search (loaded|enrolled) courses/ }).fill(duplicateCourseA);
  if(await page.getByRole('button',{name:'Search courses',exact:true}).count())await page.getByRole('button',{name:'Search courses',exact:true}).click();
  await expect(page.getByRole('button', { name: `Open Same title · ${duplicateCourseB}`, exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: new RegExp(`^Open Same title(?: · ${duplicateCourseA})?$`) }).click({ timeout: 20000 });
  await expect(page.getByRole('button', { name: 'Open First course lesson' })).toBeVisible();
  await page.getByRole('searchbox', { name: 'Search all lessons in this course' }).fill('Next lesson');
  await page.getByRole('button', { name: 'Filter lessons' }).click();
  await expect(page.getByRole('button', { name: 'Open First course lesson' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Open Next lesson fixture' })).toBeVisible();
  await page.getByLabel('Lesson progress', { exact: true }).selectOption('complete');
  await page.getByRole('button', { name: 'Filter lessons' }).click();
  await expect(page.getByText('No lessons match these filters.')).toBeVisible();
  await page.getByLabel('Lesson progress', { exact: true }).selectOption('all');
  await page.getByRole('searchbox', { name: 'Search all lessons in this course' }).fill('');
  await page.getByRole('button', { name: 'Filter lessons' }).click();
  await expect(page.getByRole('button', { name: 'Open First course lesson' })).toBeVisible();
  await page.getByRole('button', { name: 'Open First course lesson' }).click();
  const lessonNavigation = page.getByRole('navigation', { name: 'Lesson navigation' });
  await expect(lessonNavigation.getByRole('button', { name: 'Previous lesson' })).toBeDisabled();
  await lessonNavigation.getByRole('button', { name: 'Next lesson' }).click();
  await expect(page.getByRole('heading', { name: 'Next lesson fixture' })).toBeVisible();
  await expect(lessonNavigation.getByRole('button', { name: 'Next lesson' })).toBeDisabled();
  await lessonNavigation.getByRole('button', { name: 'Previous lesson' }).click();
  await expect(page.getByRole('heading', { name: 'First course lesson' })).toBeVisible();
  await page.getByRole('button', { name: 'Back to lessons' }).click();
  await page.getByRole('button', { name: 'Back to courses' }).click();
  await page.getByRole('searchbox', { name: /Search (loaded|enrolled) courses/ }).fill('');
  if(await page.getByRole('button',{name:'Search courses',exact:true}).count())await page.getByRole('button',{name:'Search courses',exact:true}).click();
  await page.getByRole('button', { name: `Open Same title · ${duplicateCourseB}`, exact: true }).click({ timeout: 20000 });
  await expect(page.getByRole('button', { name: 'Open Second course lesson' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Open First course lesson' })).toHaveCount(0);
  await page.unroute('**/api/workflow/courseProgress*');
  await page.unroute('**/api/workflow/studentCourseLesson*');
  await studentNav.getByRole('button', { name: 'Today' }).click();
  await expect(page.getByText('Getting started with c2c').first()).toBeVisible({ timeout: 20000 });
  console.log('ok - same-title course navigation keeps course IDs separate (responses simulated)');
  await studentNav.getByRole('button', { name: 'Learn' }).click();
  stage = 'student course and lesson navigation';
  await page.getByRole('button', { name: 'Open Getting started with c2c' }).click({ timeout: 20000 });
  const lessonSearch=page.getByRole('searchbox',{name:'Search all lessons in this course'});
  await lessonSearch.fill('first lesson');
  await page.getByRole('button',{name:'Filter lessons'}).click();
  await expect(page.getByRole('button',{name:'Open Your first lesson'})).toBeVisible({timeout:20000});
  await lessonSearch.fill('no hosted lesson matches');
  await page.getByRole('button',{name:'Filter lessons'}).click();
  await expect(page.getByText('No lessons match these filters.')).toBeVisible({timeout:20000});
  await lessonSearch.fill('');
  await page.getByRole('button',{name:'Filter lessons'}).click();
  await page.getByRole('button', { name: 'Open Your first lesson' }).click({ timeout: 20000 });
  await expect(page.getByText('Welcome to the synthetic development preview.', { exact: false })).toBeVisible();
  stage = 'student learn accessibility';
  await accessibility('student learn');
  await resetPreviewRateLimits();
  await studentNav.getByRole('button', { name: 'Practice' }).click();
  for (const [button, text] of [['Load my quizzes', 'Check your understanding'], ['Load my labs', 'Introduce your project']]) {
    stage = button;
    await page.getByRole('button', { name: button, exact: true }).click();
    await expect(page.getByText(text).first()).toBeVisible({ timeout: 20000 });
  }
  stage = 'quiz deadline behavior';
  await page.route('**/api/workflow/studentQuizPage', route => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ result: { quizzes: [
    { quizId: '33333333-3333-4333-8333-000000000001', title: 'Expiry UI fixture', courseTitle: 'Synthetic', status: 'not_started', deadline: null, submittedAt: null, receipt: null, serverTime: new Date().toISOString() },
  ],nextAfter:null } }) }));
  await page.route('**/api/workflow/startQuizV2', route => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ result: {
    attemptId: '44444444-4444-4444-8444-000000000001', prompt: 'Deadline test', deadline: new Date(Date.now() + 5000).toISOString(), serverTime: new Date().toISOString(), submitted: false,
    options: [{ optionId: '55555555-5555-4555-8555-000000000001', label: 'Option one' }],
  } }) }));
  await page.getByRole('button', { name: 'Load my quizzes' }).click();
  await page.getByRole('listitem').filter({ hasText: 'Expiry UI fixture' }).getByRole('button', { name: 'Open quiz' }).click();
  await expect(page.getByRole('button', { name: 'Submit answer' })).toBeVisible();
  await expect(page.getByText('This quiz attempt has closed. You can no longer submit an answer.')).toBeVisible({ timeout: 10000 });
  await expect(page.getByRole('button', { name: 'Submit answer' })).toHaveCount(0);
  await expect(page.getByRole('listitem').filter({ hasText: 'Expiry UI fixture' }).getByRole('button', { name: 'Closed', exact: true })).toBeDisabled();
  await page.getByRole('button', { name: 'Close quiz' }).click();
  const historyIds = ['66666666-6666-4666-8666-000000000001', '66666666-6666-4666-8666-000000000002'];
  await page.route('**/api/workflow/studentQuizAttemptHistoryPage', async route => {
    const request = route.request().postDataJSON() as { afterAttemptId: string | null };
    const first = request.afterAttemptId === null;
    const item = first ? {
      attemptId: historyIds[0], quizId: '77777777-7777-4777-8777-000000000001', title: 'Completed history quiz',
      courseTitle: 'Synthetic', deadline: '2026-02-01T00:00:00.000Z', submittedAt: '2026-01-31T23:40:00.000Z',
      status: 'submitted', receipt: historyIds[0],
    } : {
      attemptId: historyIds[1], quizId: '77777777-7777-4777-8777-000000000002', title: 'Expired history quiz',
      courseTitle: 'Synthetic', deadline: '2026-01-31T00:00:00.000Z', submittedAt: null,
      status: 'closed', receipt: null,
    };
    return route.fulfill({ json: { result: { attempts: [item], nextAfter: first ? { deadline: item.deadline, attemptId: item.attemptId } : null } } });
  });
  await page.getByRole('button', { name: 'Load quiz history' }).click();
  const history = page.getByRole('region', { name: 'Quiz attempt history' });
  await expect(history.getByRole('article', { name: 'Quiz attempt: Completed history quiz' })).toBeVisible();
  await expect(history.getByText(`Receipt: ${historyIds[0]}`)).toBeVisible();
  await history.getByRole('button', { name: 'Load more attempts' }).click();
  await expect(history.getByRole('article', { name: 'Quiz attempt: Expired history quiz' })).toBeVisible();
  await expect(history.getByText('2 attempts loaded · 25 per page.')).toBeVisible();
  await page.unroute('**/api/workflow/studentQuizAttemptHistoryPage');
  console.log('ok - student quiz history shows private receipts and keyset-paged prior attempts (responses simulated)');
  await page.unroute('**/api/workflow/studentQuizPage');
  await page.unroute('**/api/workflow/startQuizV2');
  await page.route('**/api/workflow/studentQuizPage', route => route.fulfill({ status: 503, contentType: 'application/json', body: '{"error":"temporarily_unavailable"}' }));
  await page.getByRole('button', { name: 'Load my quizzes' }).click();
  await expect(page.locator('section[aria-label="Enrolled quizzes"] > p[role="status"]')).toContainText('temporarily unavailable', { timeout: 20000 });
  await expect(page.getByRole('listitem').filter({ hasText: 'Expiry UI fixture' })).toHaveCount(0);
  await page.unroute('**/api/workflow/studentQuizPage');
  console.log('ok - quiz closes at deadline without submission (responses simulated)');
  await resetPreviewRateLimits();
  stage = 'opening the authenticated lab draft';
  const lab = page.locator('form').filter({ has: page.getByRole('heading', { name: 'Introduce your project', exact: true }) });
  await lab.getByRole('button', { name: 'Open editor / load draft' }).click();
  stage = 'rendering the authenticated lab editor';
  const editor = lab.getByLabel('Your submission');
  const source = 'print("नमस्ते")\n# browser test';
  await editor.fill(source);
  await expect(editor).toHaveValue(source);
  await editor.press('/');
  await expect(searchDialog).toHaveCount(0);
  assert.ok((await editor.inputValue()).includes('/'), 'Slash is entered into the lab editor');
  await editor.fill(source);
  await expect(lab.getByText('Code execution and file uploads are not available yet.')).toBeVisible();
  stage = 'student editor accessibility';
  await accessibility('student practice editor');
  stage = 'student feedback navigation';
  await page.route('**/api/workflow/studentLabGradePage', route => route.fulfill({ json: { result: { nextAfter: null, grades: [
    { labId:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',title:'Unchanged grade',courseTitle:'Browser course',edition:1,score:70,feedback:'Released feedback',releasedAt:'2026-01-01T00:00:00Z',correctionStatus:'none' },
    { labId:'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',title:'Pending grade',courseTitle:'Browser course',edition:1,score:70,feedback:'Current released feedback',releasedAt:'2026-01-01T00:00:00Z',correctionStatus:'pending',correctionUpdatedAt:'2026-01-02T00:00:00Z' },
    { labId:'cccccccc-cccc-4ccc-8ccc-cccccccccccc',title:'Approved grade',courseTitle:'Browser course',edition:1,score:85,feedback:'Corrected released feedback',releasedAt:'2026-01-03T00:00:00Z',correctionStatus:'approved',correctionUpdatedAt:'2026-01-03T00:00:00Z' },
    { labId:'dddddddd-dddd-4ddd-8ddd-dddddddddddd',title:'Rejected grade',courseTitle:'Browser course',edition:1,score:70,feedback:'Prior approved feedback',releasedAt:'2026-01-01T00:00:00Z',correctionStatus:'rejected',correctionUpdatedAt:'2026-01-04T00:00:00Z' },
  ] } } }));
  await studentNav.getByRole('button', { name: 'Feedback' }).click();
  await expect(page.getByRole('region', { name: 'Released lab feedback' })).toBeVisible();
  await expect(page.getByText('Correction: Pending independent review')).toBeVisible();
  await expect(page.getByText('Correction: Approved', { exact: true })).toBeVisible();
  await expect(page.getByText('Correction: Rejected', { exact: true })).toBeVisible();
  await expect(page.getByText('Correction: none', { exact: true })).toHaveCount(0);
  await page.unroute('**/api/workflow/studentLabGradePage');
  await page.setViewportSize({ width: 390, height: 844 });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'Mobile student portal overflows horizontally');
  stage = 'mobile feedback accessibility';
  await accessibility('student feedback at mobile width');
  await page.setViewportSize({ width: 1280, height: 800 });
  await resetPreviewRateLimits();
  stage = 'student notifications and mark-read workflow';
  let notificationsRead=false;
  await page.route('**/api/workflow/studentNotificationsPage',route=>route.fulfill({json:{result:{notifications:[
    {id:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',type:'lab_grade_released',courseId:'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',courseTitle:'Browser course',labTitle:'Released lab',occurredAt:'2026-01-01T00:00:00.000Z',read:notificationsRead},
    {id:'cccccccc-cccc-4ccc-8ccc-cccccccccccc',type:'lab_grade_corrected',courseId:'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',courseTitle:'Browser course',labTitle:'Corrected lab',occurredAt:'2026-01-02T00:00:00.000Z',read:notificationsRead},
    {id:'dddddddd-dddd-4ddd-8ddd-dddddddddddd',type:'quiz_grade_released',courseId:'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',courseTitle:'Browser course',quizTitle:'Released quiz',occurredAt:'2026-01-03T00:00:00.000Z',read:notificationsRead},
    {id:'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',type:'support_response',occurredAt:'2026-01-04T00:00:00.000Z',read:notificationsRead},
  ],nextAfter:null,unreadCount:notificationsRead?0:4}}}));
  const supportNotificationTicket='eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
  const supportNotificationResponse='The support team has replied to this synthetic request.';
  await page.route('**/api/workflow/studentSupportRequestDetail',route=>{
    const request=route.request().postDataJSON();
    assert.equal(request.ticketId,supportNotificationTicket,'Support notification should request the exact ticket');
    assert.equal(typeof request.orgId,'string','Support notification detail remains scoped to the active organisation');
    return route.fulfill({json:{result:{request:{
      ticketId:supportNotificationTicket,category:'support',title:'Browser support response fixture',details:'Synthetic student support request.',state:'resolved',
      staffResponse:supportNotificationResponse,version:2,createdAt:'2026-01-01T00:00:00.000Z',updatedAt:'2026-01-04T00:00:00.000Z',
    }}}});
  });
  await page.route('**/api/workflow/markStudentNotificationsRead',route=>{notificationsRead=true;return route.fulfill({json:{result:{markedAt:'2026-01-03T00:00:00.000Z'}}});});
  await studentNav.getByRole('button',{name:'Notifications',exact:true}).click();
  const notificationPanel=page.getByRole('region',{name:'Student notifications'});
  await expect(notificationPanel.getByText('Lab grade released')).toBeVisible();
  await expect(notificationPanel.getByText('Lab grade correction approved')).toBeVisible();
  await expect(notificationPanel.getByText('Quiz grade released')).toBeVisible();
  await expect(notificationPanel.getByText('Support response received')).toBeVisible();
  await expect(notificationPanel.getByText('Released quiz',{exact:true})).toBeVisible();
  await expect(notificationPanel.getByText('4 unread')).toBeVisible();
  await notificationPanel.getByRole('listitem').filter({ hasText: 'Released quiz' }).getByRole('button', { name: 'Open Practice' }).click();
  await expect(studentNav.getByRole('button', { name: 'Practice', exact: true })).toHaveAttribute('aria-current', 'page');
  await studentNav.getByRole('button', { name: 'Notifications', exact: true }).click();
  await notificationPanel.getByRole('listitem').filter({ hasText: 'Released lab' }).getByRole('button', { name: 'Open Feedback' }).click();
  await expect(studentNav.getByRole('button', { name: 'Feedback', exact: true })).toHaveAttribute('aria-current', 'page');
  await studentNav.getByRole('button', { name: 'Notifications', exact: true }).click();
  await notificationPanel.getByRole('listitem').filter({ hasText: 'Corrected lab' }).getByRole('button', { name: 'Open Feedback' }).click();
  await expect(studentNav.getByRole('button', { name: 'Feedback', exact: true })).toHaveAttribute('aria-current', 'page');
  await studentNav.getByRole('button', { name: 'Notifications', exact: true }).click();
  const supportResponsePage = page.waitForResponse(response => new URL(response.url()).pathname === '/api/workflow/studentSupportRequestDetail');
  await notificationPanel.getByRole('listitem').filter({ hasText: 'Support response received' }).getByRole('button', { name: 'Open Support' }).click();
  assert.equal((await supportResponsePage).status(), 200, 'Support notification should load its requester-scoped ticket');
  await expect(studentNav.getByRole('button', { name: 'Support', exact: true })).toHaveAttribute('aria-current', 'page');
  await expect(page.getByRole('status').filter({ hasText: 'Opened support request.' })).toBeVisible();
  const focusedSupportRequest = page.getByRole('article', { name: 'Support request: Browser support response fixture' });
  await expect(focusedSupportRequest).toBeFocused();
  await expect(page.getByText(supportNotificationResponse, { exact: true })).toBeVisible();
  await studentNav.getByRole('button', { name: 'Notifications', exact: true }).click();
  await notificationPanel.getByRole('button',{name:'Mark all read'}).click();
  await expect(notificationPanel.getByText('0 unread')).toBeVisible();
  await expect(notificationPanel.getByRole('listitem').first()).toContainText('Read');
  await page.setViewportSize({width:390,height:844});
  await accessibility('student notifications at mobile width');
  await page.setViewportSize({width:1280,height:800});
  await page.unroute('**/api/workflow/studentNotificationsPage');
  await page.unroute('**/api/workflow/studentSupportRequestDetail');
  await page.unroute('**/api/workflow/markStudentNotificationsRead');
  console.log('ok - student notification feed, unread state and mark-all-read UI');
  console.log('ok - browser student login, admin MFA denial, enrolled content and lab editor');
  await page.getByRole('button', { name: 'Account and workspace' }).click();
  stage = 'unsaved lab navigation guard';
  page.once('dialog', dialog => void dialog.dismiss());
  await page.getByRole('button', { name: 'Sign out', exact: true }).click();
  await expect(studentNav).toBeVisible();
  page.once('dialog', dialog => void dialog.dismiss());
  await workspace.selectOption('organisation');
  await expect(workspace).toHaveValue('student');
  await expect(studentNav).toBeVisible();
  page.once('dialog', dialog => void dialog.accept());
  await page.getByRole('button', { name: 'Sign out', exact: true }).click();
  await expect(status).toHaveText('Signed out.');
  console.log('ok - unsaved lab changes guard sign-out and workspace switching');
  // The provider will not accept reuse of a TOTP within its current window.
  await delay(30_000 - Date.now() % 30_000 + 500);
  stage = 'MFA sign-in and organisation access';
  await login(previewTotp(secret));
  await workspace.selectOption('organisation');
  await page.getByRole('button', { name: 'Find my organisations' }).click();
  await expect(status).toHaveText('Choose an available organisation.');
  await page.getByRole('button', { name: 'Check access' }).click();
  await expect(page.getByRole('heading', { name: 'Your studio' })).toBeVisible();
  await expect(page.getByText('1 assigned courses loaded · 25 per page')).toBeVisible({ timeout: 20000 });
  stage = 'organisation dashboard accessibility';
  await accessibility('organisation dashboard');
  await page.screenshot({ path: resolve('evidence/c2c-organisation-portal.png') });
  const studioNav = page.getByRole('navigation', { name: 'Organisation workspace navigation' });
  await studioNav.getByRole('button', { name: 'Build' }).click();
  await expect(page.getByRole('heading', { name: 'Course studio' })).toBeVisible();
  await page.getByRole('button', { name: 'Load my courses' }).click();
  await expect(page.locator('section[aria-label="Course studio"] select option').filter({ hasText: 'Getting started with c2c' }).first()).toHaveCount(1);
  stage = 'studio lesson catalog pagination and ordering';
  const lessonForm = page.locator('form').filter({ has: page.getByRole('heading', { name: 'Published lessons', exact: true }) });
  const lessonId = (n: number) => `00000000-0000-4000-8000-${String(n + 400).padStart(12, '0')}`;
  const lessonCursor = { unpositioned: false, outlinePosition: 25, createdAt: '2027-01-01T00:00:25.000000Z', lessonId: lessonId(25) };
  let lessonPageCalls = 0;
  let lessonSwapCalls = 0;
  await page.route('**/api/workflow/studioLessonPage', async route => {
    const request = route.request().postDataJSON();
    lessonPageCalls++;
    if (request.after === null) return route.fulfill({ json: { result: {
      lessons: Array.from({ length: 25 }, (_, i) => ({ lessonId: lessonId(i + 1), title: `Paged lesson ${String(i + 1).padStart(2, '0')}`, content: 'Synthetic browser lesson' })),
      nextAfter: lessonCursor,
    } } });
    assert.deepEqual(request.after, lessonCursor);
    return route.fulfill({ json: { result: { lessons: [{ lessonId: lessonId(26), title: 'Paged lesson 26', content: 'Synthetic browser lesson' }], nextAfter: null } } });
  });
  await page.route('**/api/workflow/swapCourseLessonPair', async route => {
    const request = route.request().postDataJSON();
    lessonSwapCalls++;
    assert.equal(request.earlierLessonId, lessonId(25));
    assert.equal(request.laterLessonId, lessonId(26));
    return route.fulfill({ json: { result: {
      lessons: Array.from({ length: 25 }, (_, i) => ({ lessonId: lessonId(i + 1), title: `Paged lesson ${String(i + 1).padStart(2, '0')}`, content: 'Synthetic browser lesson' })),
      nextAfter: lessonCursor,
    } } });
  });
  await lessonForm.getByRole('button', { name: 'Load published lessons' }).click();
  await expect(page.getByRole('heading', { name: 'Paged lesson 25' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Load more lessons', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Move down for Paged lesson 25' })).toBeDisabled();
  await page.getByRole('button', { name: 'Load more lessons', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Paged lesson 26' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Move down for Paged lesson 25' })).toBeEnabled();
  await page.getByRole('button', { name: 'Move down for Paged lesson 25' }).click();
  await expect(page.getByText('Student lesson order updated. The list returned to its first page.')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Paged lesson 26' })).toHaveCount(0);
  assert.equal(lessonPageCalls, 2);
  assert.equal(lessonSwapCalls, 1);
  await page.unroute('**/api/workflow/studioLessonPage');
  await page.unroute('**/api/workflow/swapCourseLessonPair');
  console.log('ok - Course Studio lesson pagination exposes complete page boundaries and resets safely after reorder (API responses simulated)');
  stage = 'studio assessment catalog pagination';
  const assessmentForm = page.locator('form').filter({ has: page.getByRole('heading', { name: 'Course assessments', exact: true }) });
  const assessmentId = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
  let quizCatalogCalls = 0;
  let labCatalogCalls = 0;
  await page.route('**/api/workflow/studioQuizCatalogPage', async route => {
    const request = route.request().postDataJSON();
    quizCatalogCalls++;
    if (request.after === null) return route.fulfill({ json: { result: { quizzes: Array.from({ length: 25 }, (_, i) => ({ quizId: assessmentId(i + 1), title: `Paged quiz ${String(i + 1).padStart(2, '0')}`, published: true, rootQuizId: assessmentId(i + 1), edition: 1 })), nextAfter: { title: 'Paged quiz 25', quizId: assessmentId(25) } } } });
    assert.deepEqual(request.after, { title: 'Paged quiz 25', quizId: assessmentId(25) });
    return route.fulfill({ json: { result: { quizzes: [{ quizId: assessmentId(26), title: 'Paged quiz 26', published: true, rootQuizId: assessmentId(26), edition: 1 }], nextAfter: null } } });
  });
  await page.route('**/api/workflow/studioLabCatalogPage', async route => {
    const request = route.request().postDataJSON();
    labCatalogCalls++;
    if (request.after === null) return route.fulfill({ json: { result: { labs: Array.from({ length: 25 }, (_, i) => ({ labId: assessmentId(i + 101), title: `Paged lab ${String(i + 1).padStart(2, '0')}`, instructions: 'Synthetic browser fixture', rootLabId: assessmentId(i + 101), edition: 1 })), nextAfter: { title: 'Paged lab 25', labId: assessmentId(125) } } } });
    assert.deepEqual(request.after, { title: 'Paged lab 25', labId: assessmentId(125) });
    return route.fulfill({ json: { result: { labs: [{ labId: assessmentId(126), title: 'Paged lab 26', instructions: 'Synthetic browser fixture', rootLabId: assessmentId(126), edition: 1 }], nextAfter: null } } });
  });
  await assessmentForm.getByRole('button', { name: 'Load quizzes and labs' }).click();
  await expect(page.getByRole('heading', { name: 'Quiz: Paged quiz 25' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Lab: Paged lab 25' })).toBeVisible();
  await page.getByRole('button', { name: 'Load more quizzes', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Quiz: Paged quiz 26' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Load more quizzes', exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Load more labs', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Lab: Paged lab 26' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Load more labs', exact: true })).toHaveCount(0);
  assert.equal(quizCatalogCalls, 2);
  assert.equal(labCatalogCalls, 2);
  await page.unroute('**/api/workflow/studioQuizCatalogPage');
  await page.unroute('**/api/workflow/studioLabCatalogPage');
  console.log('ok - Course Studio appends stable quiz and lab pages and hides exhausted cursors (paginated API responses simulated)');
  stage = 'completion selector preserves choices while paging';
  const completionEditor = page.getByRole('region', { name: 'Completion criteria editor', exact: true });
  const completionCourseId = await assessmentForm.locator('select[name="courseId"]').inputValue();
  let completionQuizCalls = 0;
  let completionLabCalls = 0;
  await page.route('**/api/workflow/completionPolicy', route => route.fulfill({ json: { result: null } }));
  await page.route('**/api/workflow/studioQuizCatalogPage', async route => {
    const request = route.request().postDataJSON();
    completionQuizCalls++;
    if (request.after === null) return route.fulfill({ json: { result: { quizzes: Array.from({ length: 25 }, (_, i) => ({ quizId: assessmentId(i + 201), title: `Criteria quiz ${String(i + 1).padStart(2, '0')}`, published: true, edition: 1 })), nextAfter: { title: 'Criteria quiz 25', quizId: assessmentId(225) } } } });
    assert.deepEqual(request.after, { title: 'Criteria quiz 25', quizId: assessmentId(225) });
    return route.fulfill({ json: { result: { quizzes: [{ quizId: assessmentId(226), title: 'Criteria quiz 26', published: true, edition: 1 }], nextAfter: null } } });
  });
  await page.route('**/api/workflow/studioLabCatalogPage', async route => {
    const request = route.request().postDataJSON();
    completionLabCalls++;
    if (request.after === null) return route.fulfill({ json: { result: { labs: Array.from({ length: 25 }, (_, i) => ({ labId: assessmentId(i + 301), title: `Criteria lab ${String(i + 1).padStart(2, '0')}`, edition: 1 })), nextAfter: { title: 'Criteria lab 25', labId: assessmentId(325) } } } });
    assert.deepEqual(request.after, { title: 'Criteria lab 25', labId: assessmentId(325) });
    return route.fulfill({ json: { result: { labs: [{ labId: assessmentId(326), title: 'Criteria lab 26', edition: 1 }], nextAfter: null } } });
  });
  await completionEditor.getByLabel('Completion course').selectOption(completionCourseId);
  await completionEditor.getByRole('button', { name: 'Load completion criteria' }).click();
  const firstCriteriaQuiz = completionEditor.getByRole('checkbox', { name: 'Require quiz Criteria quiz 01 edition 1' });
  await firstCriteriaQuiz.check();
  await completionEditor.getByRole('button', { name: 'Load more quizzes', exact: true }).click();
  await expect(firstCriteriaQuiz).toBeChecked();
  await expect(completionEditor.getByRole('checkbox', { name: 'Require quiz Criteria quiz 26 edition 1' })).toBeVisible();
  await firstCriteriaQuiz.uncheck();
  await completionEditor.getByRole('button', { name: 'Load more labs', exact: true }).click();
  await expect(completionEditor.getByRole('checkbox', { name: 'Require lab Criteria lab 26 edition 1' })).toBeVisible();
  assert.equal(completionQuizCalls, 2);
  assert.equal(completionLabCalls, 2);
  await page.unroute('**/api/workflow/completionPolicy');
  await page.unroute('**/api/workflow/studioQuizCatalogPage');
  await page.unroute('**/api/workflow/studioLabCatalogPage');
  console.log('ok - completion selectors page through quizzes and labs while preserving checkbox selections (API responses simulated)');
  stage = 'organisation build accessibility';
  await accessibility('organisation build');
  stage = 'organisation build dark theme accessibility';
  const studioTheme = await theme.getAttribute('aria-pressed');
  if (studioTheme !== 'true') { await theme.click(); await expect(theme).toHaveAttribute('aria-pressed', 'true'); }
  await accessibility('organisation build dark theme');
  if (studioTheme !== 'true') { await theme.click(); await expect(theme).toHaveAttribute('aria-pressed', 'false'); }
  await studioNav.getByRole('button', { name: 'People' }).click();
  stage = 'course staff roster, candidate paging, retry, role changes and denied access';
  const staffCourseId = '11111111-1111-4111-8111-000000000071';
  const staffManagerId = '22222222-2222-4222-8222-000000000071';
  const staffReviewerId = '22222222-2222-4222-8222-000000000072';
  const staffExtraId = '22222222-2222-4222-8222-000000000073';
  const staffCandidateOneId = '22222222-2222-4222-8222-000000000074';
  const staffCandidateTwoId = '22222222-2222-4222-8222-000000000075';
  const staffRecord = (personId: string, canGrade = false, canManageStaff = false) => ({
    personId, canGrade, canManageStaff, active: true, eligible: true, membershipActive: true,
  });
  let staffRosterVersion = 1;
  let staffRoster = [staffRecord(staffManagerId, true, true), staffRecord(staffReviewerId, false), staffRecord(staffExtraId, false)];
  let firstRosterPageReturned = false;
  let staffRosterDenied = false;
  let failNextStaffChange = true;
  let conflictNextStaffChange = false;
  const staffChanges: Record<string, unknown>[] = [];
  await page.route('**/api/workflow/studioCoursePage', async route => {
    const request = route.request().postDataJSON();
    assert.equal(request.orgId, previewOrg);
    assert.equal(request.after, null);
    return route.fulfill({ json: { result: { courses: [{ courseId: staffCourseId, title: 'Synthetic staff course' }], nextAfter: null } } });
  });
  await page.route('**/api/workflow/courseStaffPage', async route => {
    const request = route.request().postDataJSON();
    assert.equal(request.orgId, previewOrg);
    assert.equal(request.courseId, staffCourseId);
    if (staffRosterDenied) return route.fulfill({ status: 403, json: { error: 'not_permitted' } });
    const result = { version: staffRosterVersion, actorCanManageStaff: true, members: staffRoster, nextAfter: null };
    if (!request.after && !firstRosterPageReturned) {
      firstRosterPageReturned = true;
      return route.fulfill({ json: { result: { ...result, members: staffRoster.slice(0, 2), nextAfter: staffReviewerId } } });
    }
    if (request.after === staffReviewerId) return route.fulfill({ json: { result: { ...result, members: staffRoster.slice(2), nextAfter: null } } });
    assert.equal(request.after, null);
    return route.fulfill({ json: { result } });
  });
  const courseTeam = page.getByRole('region', { name: 'Course staff management', exact: true });
  await page.getByRole('button', { name: 'Load cohort courses' }).click();
  await page.getByLabel('Cohort course', { exact: true }).selectOption(staffCourseId);
  await expect(courseTeam.getByText(staffManagerId, { exact: true })).toBeVisible();
  await expect(courseTeam.getByText(staffReviewerId, { exact: true })).toBeVisible();
  await expect(courseTeam.getByRole('button', { name: 'Load more course authors', exact: true })).toBeVisible();
  await courseTeam.getByRole('button', { name: 'Load more course authors', exact: true }).click();
  await expect(courseTeam.getByText(staffExtraId, { exact: true })).toBeVisible();
  await expect(courseTeam.getByRole('button', { name: 'Load more course authors', exact: true })).toHaveCount(0);
  await page.route('**/api/workflow/courseStaffCandidatePage', async route => {
    const request = route.request().postDataJSON();
    assert.equal(request.orgId, previewOrg);
    assert.equal(request.courseId, staffCourseId);
    if (request.after === null) return route.fulfill({ json: { result: { members: [{ personId: staffCandidateOneId }], nextAfter: staffCandidateOneId } } });
    assert.equal(request.after, staffCandidateOneId);
    return route.fulfill({ json: { result: { members: [{ personId: staffCandidateTwoId }], nextAfter: null } } });
  });
  await courseTeam.getByRole('button', { name: 'Load eligible authors', exact: true }).click();
  await expect(courseTeam.getByText(staffCandidateOneId, { exact: true })).toBeVisible();
  await courseTeam.getByRole('button', { name: 'Load more eligible authors', exact: true }).click();
  await expect(courseTeam.getByText(staffCandidateTwoId, { exact: true })).toBeVisible();
  await page.route('**/api/workflow/manageCourseStaff', async route => {
    const request = route.request().postDataJSON() as Record<string, unknown>;
    staffChanges.push(request);
    assert.equal(request.orgId, previewOrg);
    assert.equal(request.courseId, staffCourseId);
    if (failNextStaffChange) {
      failNextStaffChange = false;
      return route.fulfill({ status: 503, json: { error: 'temporarily_unavailable' } });
    }
    if (conflictNextStaffChange) {
      conflictNextStaffChange = false;
      staffRosterVersion++;
      assert.equal(request.expectedVersion, staffRosterVersion - 1, 'the conflict simulates a concurrent version advance after this command was prepared');
      const target = staffRoster.find(member => member.personId === request.targetPersonId);
      if (target && request.action === 'set_grade') target.canGrade = false;
      return route.fulfill({ status: 409, json: { error: 'conflict' } });
    }
    assert.equal(request.expectedVersion, staffRosterVersion);
    const targetId = request.targetPersonId as string;
    const target = staffRoster.find(member => member.personId === targetId);
    if (request.action === 'add') staffRoster.push(staffRecord(targetId));
    else if (target && request.action === 'set_grade') target.canGrade = request.value === true;
    else if (target && request.action === 'set_manager') target.canManageStaff = request.value === true;
    else if (request.action === 'remove') staffRoster = staffRoster.filter(member => member.personId !== targetId);
    else assert.fail(`Unexpected course staff action ${String(request.action)}`);
    staffRosterVersion++;
    return route.fulfill({ json: { result: { version: staffRosterVersion } } });
  });
  const candidateTwoRow = () => courseTeam.getByRole('listitem').filter({ hasText: staffCandidateTwoId });
  await candidateTwoRow().getByRole('button', { name: 'Add as course author', exact: true }).click();
  await expect(courseTeam.getByRole('button', { name: 'Retry same course team change', exact: true })).toBeVisible();
  assert.equal(staffChanges.length, 1);
  const firstStaffChange = { ...staffChanges[0] };
  assert.equal(firstStaffChange.action, 'add');
  assert.equal(firstStaffChange.targetPersonId, staffCandidateTwoId);
  await courseTeam.getByRole('button', { name: 'Retry same course team change', exact: true }).click();
  await expect(courseTeam.getByText(staffCandidateTwoId, { exact: true })).toBeVisible();
  assert.equal(staffChanges.length, 2);
  assert.deepEqual(staffChanges[1], firstStaffChange, 'uncertain course-team retries must reuse the identical request');
  const addedStaffRow = () => courseTeam.getByRole('list', { name: 'Assigned course authors' }).getByRole('listitem').filter({ hasText: staffCandidateTwoId });
  await addedStaffRow().getByRole('button', { name: 'Grant grading', exact: true }).click();
  await expect(addedStaffRow()).toContainText('Can review and grade');
  await addedStaffRow().getByRole('button', { name: 'Make manager', exact: true }).click();
  await expect(addedStaffRow()).toContainText('Course manager');
  conflictNextStaffChange = true;
  await addedStaffRow().getByRole('button', { name: 'Revoke grading', exact: true }).click();
  await expect(courseTeam.getByText('Another manager changed this course team. The roster was refreshed; review it before trying again.', { exact: true })).toBeVisible();
  await expect(addedStaffRow()).toContainText('No grading access');
  assert.equal(staffRosterVersion, 5, 'conflict refresh should load the newer roster version');
  staffRosterDenied = true;
  await courseTeam.getByRole('button', { name: 'Reload course team', exact: true }).click();
  await expect(courseTeam.getByText('You do not have permission for this action.', { exact: true })).toBeVisible();
  await expect(courseTeam.getByText(staffManagerId, { exact: true })).toHaveCount(0);
  await expect(courseTeam.getByText(staffCandidateTwoId, { exact: true })).toHaveCount(0);
  await expect(courseTeam.locator('p').filter({ hasText: 'Roster version' })).toHaveCount(0);
  assert.equal(staffChanges.length, 5, 'retry, two permission changes and one stale-version attempt were sent');
  await page.unroute('**/api/workflow/studioCoursePage');
  await page.unroute('**/api/workflow/courseStaffPage');
  await page.unroute('**/api/workflow/courseStaffCandidatePage');
  await page.unroute('**/api/workflow/manageCourseStaff');
  console.log('ok - course team roster and candidate pages, same-request retry, role changes, conflict refresh and denied-access clearing (responses simulated)');
  await expect(page.getByRole('button', { name: 'Load eligible members' })).toBeVisible();
  stage = 'organisation people accessibility';
  await accessibility('organisation people');
  stage = 'organisation workspace search';
  await searchButton.click();
  await expect(searchDialog.getByRole('button', { name: 'Practice', exact: true })).toHaveCount(0);
  await query.fill('grade release');
  await searchDialog.getByRole('button', { name: 'Review', exact: true }).click();
  await expect(studioNav.getByRole('button', { name: 'Review', exact: true })).toHaveAttribute('aria-current', 'page');
  await expect(page.getByRole('button', { name: 'Load submissions' })).toBeVisible();
  stage = 'paged review queue and preserved drafts';
  const reviewA = '62000000-0000-4000-8001-000000000001';
  const reviewB = '62000000-0000-4000-8001-000000000002';
  const firstReview = { submissionId: reviewA, labTitle: 'Paged review fixture one', studentId: reviewA, content: 'First fixture source', score: null, feedback: null, released: false };
  let continuationAttempts = 0;
  let revokeReviewPage = false;
  await page.route('**/api/workflow/reviewSearchPage*', async route => {
    const request = route.request().postDataJSON();
    const after = request.after;
    if (request.query === reviewB) {
      assert.equal(request.status, 'released');
      assert.equal(after, null);
      return route.fulfill({ json: { result: { submissions: [{ ...firstReview, submissionId: reviewB, studentId: reviewB, labTitle: 'Filtered released review', score: 90, feedback: 'Released feedback', released: true }], nextAfter: null } } });
    }
    assert.equal(request.query, '');
    assert.equal(request.status, 'all');
    if (after === null) return route.fulfill({ json: { result: { submissions: [firstReview], nextAfter: reviewA } } });
    assert.equal(after, reviewA);
    if (revokeReviewPage) return route.fulfill({ status: 403, json: { error: 'not_permitted' } });
    if (++continuationAttempts === 1) return route.fulfill({ status: 503, json: { error: 'temporarily_unavailable' } });
    return route.fulfill({ json: { result: { submissions: [firstReview, { ...firstReview, submissionId: reviewB, studentId: reviewB, labTitle: 'Paged review fixture two' }], nextAfter: null } } });
  });
  await page.getByRole('button', { name: 'Load submissions', exact: true }).click();
  const firstReviewCard = page.getByRole('heading', { name: firstReview.labTitle, exact: true }).locator('..');
  await firstReviewCard.getByLabel('Score out of 100').fill('78');
  await firstReviewCard.getByLabel('Feedback', { exact: true }).fill('Keep this review while paging');
  await page.getByRole('searchbox', { name: 'Search all lab titles or student IDs', exact: true }).fill('unapplied search');
  page.once('dialog', dialog => dialog.dismiss());
  await page.getByRole('button', { name: 'Load submissions', exact: true }).click();
  await expect(firstReviewCard.getByLabel('Feedback', { exact: true })).toHaveValue('Keep this review while paging');
  await page.getByRole('button', { name: 'Load more submissions', exact: true }).click();
  await expect(page.getByText('The development service is temporarily unavailable.', { exact: true })).toBeVisible();
  await expect(firstReviewCard.getByLabel('Feedback', { exact: true })).toHaveValue('Keep this review while paging');
  await page.getByRole('button', { name: 'Load more submissions', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Paged review fixture two', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: firstReview.labTitle, exact: true })).toHaveCount(1);
  await expect(page.getByRole('button', { name: 'Load more submissions', exact: true })).toHaveCount(0);
  await expect(firstReviewCard.getByLabel('Score out of 100')).toHaveValue('78');
  await expect(firstReviewCard.getByLabel('Feedback', { exact: true })).toHaveValue('Keep this review while paging');
  assert.equal(continuationAttempts, 2);
  await page.setViewportSize({ width: 390, height: 844 });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'Review queue overflows on mobile');
  await accessibility('paged review queue at mobile width');
  await page.setViewportSize({ width: 1280, height: 800 });
  stage = 'queue search discard and permission denial';
  await firstReviewCard.getByLabel('Score out of 100').fill('');
  await firstReviewCard.getByLabel('Feedback', { exact: true }).fill('');
  await page.getByRole('searchbox', { name: 'Search all lab titles or student IDs', exact: true }).fill('');
  await page.getByRole('button', { name: 'Load submissions', exact: true }).click();
  revokeReviewPage = true;
  await page.getByRole('button', { name: 'Load more submissions', exact: true }).click();
  await expect(page.getByText('You do not have permission for this action.', { exact: true }).last()).toBeVisible();
  await expect(page.getByRole('heading', { name: firstReview.labTitle, exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Load more submissions', exact: true })).toHaveCount(0);
  stage = 'queue server filter submission';
  await page.getByRole('searchbox', { name: 'Search all lab titles or student IDs', exact: true }).fill(reviewB);
  await page.getByLabel('Search status', { exact: true }).selectOption('released');
  await page.getByRole('button', { name: 'Load submissions', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Filtered released review', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: firstReview.labTitle, exact: true })).toHaveCount(0);
  await page.unroute('**/api/workflow/reviewSearchPage*');
  console.log('ok - review pagination retries the same cursor, preserves drafts, deduplicates rows, reaches the last page and clears denied access (responses simulated)');
  stage = 'organisation review accessibility';
  await accessibility('organisation review');
  stage = 'admin access and sign-out';
  await page.getByRole('button', { name: 'Account and workspace' }).click();
  await workspace.selectOption('admin');
  stage = 'submitting admin access with MFA';
  const adminAccessResponse = page.waitForResponse(response => new URL(response.url()).pathname === '/api/workspaces/admin');
  await page.getByRole('button', { name: 'Check access' }).click();
  const adminResponse = await adminAccessResponse;
  assert.equal(adminResponse.status(), 200);
  const adminAccessPayload = await adminResponse.json();
  assert.equal(adminAccessPayload.email, previewEmail);
  assert.equal(adminAccessPayload.mfaVerified, true, 'Admin workspace access requires and reports an MFA-verified session');
  stage = 'checking admin portal heading';
  const adminPortal = page.getByRole('region', { name: 'Platform admin portal' });
  await expect(adminPortal.getByRole('heading', { name: 'Organisations' })).toBeVisible({ timeout: 20000 });
  stage = 'verified admin account summary';
  await page.getByRole('button', { name: 'Account and workspace' }).click();
  const adminAccountSummary = page.getByRole('region', { name: 'Signed-in account details' });
  await expect(adminAccountSummary).toContainText(previewEmail);
  await expect(adminAccountSummary).toContainText('Platform admin');
  await expect(adminAccountSummary).toContainText('Verified for this session');
  await page.getByRole('button', { name: 'Account and workspace' }).click();
  stage = 'admin workspace search';
  await searchButton.click();
  await expect(searchDialog.getByRole('button', { name: 'Review', exact: true })).toHaveCount(0);
  await query.fill('organisations');
  await query.press('Enter');
  await expect(adminPortal.getByRole('heading', { name: 'Organisations' })).toBeFocused();
  stage = 'checking admin organisation list';
  const adminPreviewRow = adminPortal.getByRole('listitem').filter({ hasText: previewOrg });
  let adminPages = 0;
  while (await adminPreviewRow.count() === 0 && adminPages < 8) {
    const more = adminPortal.getByRole('button', { name: 'Load more organisations', exact: true });
    if (!await more.count()) break;
    await more.click();
    adminPages++;
  }
  await expect(adminPreviewRow).toContainText(previewOrg, { timeout: 20000 });
  const refreshResponse = page.waitForResponse(response => new URL(response.url()).pathname === '/api/workflow/adminOrganisationPage');
  await adminPortal.getByRole('button', { name: 'Refresh', exact: true }).click();
  assert.equal((await refreshResponse).status(), 200);
  await expect(adminPreviewRow).toContainText(previewOrg, { timeout: 20000 });
  await accessibility('platform admin overview');
  stage = 'signing out after MFA';
  await page.getByRole('button', { name: 'Account and workspace' }).click();
  await page.route('**/api/auth/sign-out-all', async route => {
    assert.equal(route.request().method(), 'POST');
    return route.fulfill({ json: { signedOut: true, scope: 'global' } });
  });
  page.once('dialog', dialog => void dialog.accept());
  await page.getByRole('button', { name: 'Sign out on all devices' }).click();
  await expect(status).toHaveText('Signed out on all devices.');
  await expect(page.getByRole('button', { name: 'Sign in', exact: true })).toBeVisible();
  console.log('ok - browser MFA, organisation studio, admin access and all-device sign-out UI');
} catch (error) {
  // Do not dump request bodies, cookies, credentials or MFA values on failure.
  if (error instanceof Error) console.error('Browser assertion:', error.message.split('\n').slice(0, 8).join(' '));
  if (stage === 'simulated dashboard error' && error instanceof Error) console.error('Dashboard assertion:', error.message.split('\n')[0]);
  if (stage.startsWith('queue ') && error instanceof Error) console.error('Queue assertion:', error.message.split('\n').slice(0, 3).join(' '));
  console.error(`Synthetic browser verification failed during ${stage}; no credentials or browser trace recorded.`);
  if (serverErrors.length) console.error('Recent 5xx routes (may include deliberate fault injection): ' + serverErrors.join(', '));
  const statuses = await diagnosticPage?.locator('section[aria-label="Enrolled quizzes"] > p[role="status"]').allTextContents().catch(() => []);
  for (const statusText of statuses ?? []) {
    if (/temporarily unavailable/i.test(statusText)) console.error('Observed workflow status: temporarily unavailable');
    else if (/too many requests/i.test(statusText)) console.error('Observed workflow status: rate limited');
    else if (/sign in again/i.test(statusText)) console.error('Observed workflow status: sign in required');
    else if (/not have permission/i.test(statusText)) console.error('Observed workflow status: permission denied');
    else if (/draft is unavailable/i.test(statusText)) console.error('Observed workflow status: draft unavailable');
  }
  process.exitCode = 1;
} finally {
  await browser?.close();
  server?.kill();
}
