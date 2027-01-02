import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { previewTotp } from './preview-totp.ts';

const origin = 'http://127.0.0.1:54831';
const email = process.env.VENTURE_PREVIEW_EMAIL;
const password = process.env.VENTURE_PREVIEW_PASSWORD;
const secret = process.env.VENTURE_PREVIEW_TOTP_SECRET;
const orgId = process.env.VENTURE_PREVIEW_ORG;
assert.ok(process.env.VENTURE_SUPABASE_URL?.endsWith('.supabase.co'), 'Synthetic Supabase URL is required');
assert.ok(email?.startsWith('preview-') && email.endsWith('@example.test') && password && secret && orgId, 'Synthetic preview credentials are required');
const output = resolve('evidence/v678-portal-visual-baselines');
const viewports = [
  { name: 'desktop', width: 1440, height: 900 },
  { name: 'tablet', width: 768, height: 1024 },
  { name: 'mobile', width: 390, height: 844 },
];
const roles = [
  { workspace: 'student', heading: 'Your learning', navigation: 'Student workspace navigation', screens: ['Today', 'Learn', 'Practice', 'Feedback', 'Notifications', 'Support', 'Account'] },
  { workspace: 'organisation', heading: 'Your studio', navigation: 'Organisation workspace navigation', screens: ['Overview', 'Build', 'People', 'Review', 'Insights', 'Support'] },
  { workspace: 'admin', heading: 'Organisations', navigation: null, screens: ['Organisations'] },
];
const serverEnv = { ...process.env, VENTURE_ORIGIN: origin, NEXT_TELEMETRY_DISABLED: '1' };
for (const key of Object.keys(serverEnv)) if (key.startsWith('VENTURE_PREVIEW_') || key.startsWith('VENTURE_STAGING_')) delete serverEnv[key];
let server;
let browser;
const results = [];
const serverErrors = [];
const apiResponses = [];
const pendingWorkflow = new Map();
try {
  await mkdir(output, { recursive: true });
  try {
    await fetch(origin, { signal: AbortSignal.timeout(800) });
    throw new Error('Portal baseline port is already occupied');
  } catch (error) {
    if (error.message === 'Portal baseline port is already occupied') throw error;
  }
  server = spawn(process.execPath, [resolve('node_modules/next/dist/bin/next'), 'start', '-H', '127.0.0.1', '-p', '54831'], { env: serverEnv, stdio: ['ignore', 'ignore', 'pipe'] });
  server.stderr.on('data', chunk => {
    const text = String(chunk);
    if (/error|failed|exception/i.test(text)) serverErrors.push(text.slice(0, 400));
  });
  let ready = false;
  for (let index = 0; index < 60; index++) {
    if (server.exitCode !== null) throw new Error('Next.js baseline server exited before becoming ready');
    try { if ((await fetch(origin, { signal: AbortSignal.timeout(1000) })).ok) { ready = true; break; } } catch { /* server is starting */ }
    await delay(250);
  }
  assert.ok(ready, 'Next.js baseline server did not become ready');
  browser = await chromium.launch({ channel: 'msedge', headless: true });
  const context = await browser.newContext({ reducedMotion: 'reduce', viewport: viewports[0] });
  await context.route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
  const page = await context.newPage();
  page.setDefaultTimeout(12_000);
  page.on('request', request => {
    const url = new URL(request.url());
    if (url.origin === origin && url.pathname.startsWith('/api/workflow/')) pendingWorkflow.set(request, `${request.method()} ${url.pathname.slice('/api/workflow/'.length)}`);
  });
  page.on('requestfinished', request => pendingWorkflow.delete(request));
  page.on('requestfailed', request => pendingWorkflow.delete(request));
  page.on('response', response => {
    const url = new URL(response.url());
    if (url.origin === origin && url.pathname.startsWith('/api/workflow/')) apiResponses.push(`${response.status()} ${url.pathname.slice('/api/workflow/'.length)}`);
    if (url.origin === origin && response.status() >= 500) serverErrors.push(`${url.pathname} HTTP ${response.status()}`);
  });

  await page.goto(`${origin}/studio`, { waitUntil: 'domcontentloaded' });
  await page.getByLabel('Email', { exact: true }).fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByLabel('Authenticator code for staff and admins').fill(previewTotp(secret));
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await page.locator('[data-account-status]').filter({ hasText: 'Signed in.' }).waitFor();

  for (const role of roles) {
    const accountControls = page.getByRole('button', { name: 'Account and workspace' });
    if (await accountControls.count() && await accountControls.getAttribute('aria-expanded') === 'false') await accountControls.click();
    const workspace = page.locator('#workspace-access-form select').first();
    await workspace.selectOption(role.workspace);
    if (role.workspace !== 'admin') {
      await page.getByRole('button', { name: 'Find my organisations' }).click();
      const organisation = page.locator('#workspace-access-form select[name="organisation"]');
      await organisation.waitFor();
      await organisation.selectOption(orgId);
    }
    await page.getByRole('button', { name: 'Check access', exact: true }).click();
    await page.getByRole('heading', { name: role.heading, exact: true }).waitFor();

    for (const viewport of viewports) {
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      for (const screen of role.screens) {
        if (role.navigation) {
          const navigation = page.getByRole('navigation', { name: role.navigation });
          await navigation.getByRole('button', { name: screen, exact: true }).click();
          await navigation.getByRole('button', { name: screen, exact: true }).waitFor();
        }
        await page.waitForTimeout(200);
        await page.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {});
        await page.waitForFunction(() => Array.from(document.querySelectorAll('[role="status"]')).every(element => {
          if (!element.getClientRects().length) return true;
          return !/\b(?:loading|working|updating)\b/i.test(element.textContent ?? '');
        }), undefined, { timeout: 20_000 }).catch(() => {});
        await page.evaluate(() => document.fonts.ready.then(() => true));
        const measurement = await page.evaluate(() => ({
          title: document.title,
          viewportWidth: window.innerWidth,
          documentWidth: document.documentElement.scrollWidth,
          horizontalOverflow: document.documentElement.scrollWidth > window.innerWidth,
          mainLandmarks: document.querySelectorAll('main').length,
          focusedElementVisible: document.activeElement instanceof HTMLElement && document.activeElement.getBoundingClientRect().width > 0,
          pendingUi: Array.from(document.querySelectorAll('[role="status"]')).filter(element => element.getClientRects().length > 0 && /\b(?:loading|working|updating)\b/i.test(element.textContent ?? '')).length,
        }));
        const scan = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
        const screenshot = `${role.workspace}-${screen.toLowerCase()}-${viewport.name}.png`;
        await page.screenshot({ path: resolve(output, screenshot), fullPage: true, animations: 'disabled' });
        results.push({ role: role.workspace, screen, viewport: viewport.name, ...measurement, violations: scan.violations.map(item => ({ id: item.id, impact: item.impact, nodes: item.nodes.length })), screenshot });
        assert.equal(measurement.horizontalOverflow, false, `${role.workspace}/${screen}/${viewport.name} horizontally overflows`);
        assert.equal(measurement.pendingUi, 0, `${role.workspace}/${screen}/${viewport.name} was captured with a visible loading or updating state; recent API responses: ${apiResponses.slice(-6).join(', ')}; pending workflow: ${[...pendingWorkflow.values()].join(', ') || 'none'}`);
        assert.equal(scan.violations.length, 0, `${role.workspace}/${screen}/${viewport.name} has accessibility violations: ${scan.violations.map(item => item.id).join(', ')}`);
        console.log(`ok - ${role.workspace}/${screen}/${viewport.name}: no horizontal overflow, axe clean`);
      }
    }
  }
  assert.deepEqual(serverErrors, [], `Local server returned errors: ${serverErrors.slice(0, 5).join('; ')}`);
  await writeFile(resolve(output, 'measurements.json'), `${JSON.stringify(results, null, 2)}\n`);
  console.log(`Captured ${results.length} role-screen-viewport baselines under ignored local evidence.`);
} finally {
  await browser?.close();
  if (server && server.exitCode === null) {
    server.kill('SIGTERM');
    await Promise.race([new Promise(resolveExit => server.once('exit', resolveExit)), delay(5000)]);
    if (server.exitCode === null) server.kill('SIGKILL');
  }
}
