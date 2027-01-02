import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { spawn, type ChildProcess } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { Client } from 'pg';
import { syntheticAdminConfig, syntheticGatewayPassword } from './synthetic-config.ts';
import { previewTotp } from './preview-totp.ts';
import { attachSafeDiagnostics } from './safe-test-server-diagnostics.ts';

const config = syntheticAdminConfig();
syntheticGatewayPassword(process.env.VENTURE_DATABASE_URL ?? '');
const {
  VENTURE_PREVIEW_EMAIL: staffEmail,
  VENTURE_PREVIEW_PASSWORD: staffPassword,
  VENTURE_PREVIEW_SUBJECT: staffSubject,
  VENTURE_PREVIEW_TOTP_SECRET: staffTotpSecret,
  VENTURE_STAGING_TEST_EMAIL: learnerEmail,
  VENTURE_STAGING_TEST_PASSWORD: learnerPassword,
} = process.env;
assert.ok(staffEmail && staffEmail.startsWith('preview-') && staffEmail.endsWith('@example.test') &&
  staffPassword && staffSubject && staffTotpSecret, 'Synthetic preview author identity is required');
assert.equal(learnerEmail, 'v42-student@example.test', 'Use the designated synthetic student only');
assert.ok(learnerPassword, 'Synthetic recipient password is required');

const origin = 'http://127.0.0.1:54838';
const orgId = randomUUID();
const courseId = randomUUID();
const cohortIds: string[] = [randomUUID(), randomUUID(), randomUUID(), randomUUID()];
const cohortTitles = ['Invite browser primary', 'Invite browser revoke', 'Invite browser expiry', 'Invite browser archive'];
const courseTitle = `Invite browser course ${courseId}`;
const owner = new Client(config);

type CreateRequest = {
  requestId: string;
  learnerId: string;
  cohortId: string;
  expectedCohortVersion: number;
  token: string;
  tokenHash: Buffer;
  inviteId?: string;
};
const createRequests: CreateRequest[] = [];
const revokeRequestIds = new Set<string>();
let authorId: string | undefined;
let learnerId: string | undefined;
let learnerSubject: string | undefined;
let learnerPersonCreated = false;
let seeded = false;
let server: ChildProcess | undefined;
let browser: Browser | undefined;
let staffContext: BrowserContext | undefined;
let studentContext: BrowserContext | undefined;
let staffPage: Page | undefined;
let studentPage: Page | undefined;
let stage = 'fixture setup';
let staffSignedIn = false;
let studentSignedIn = false;
let externalBrowserRequests = 0;

const uuid = (value: unknown): value is string => typeof value === 'string' &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
const tokenDigest = (token: string) => createHash('sha256').update(Buffer.from(token, 'base64url')).digest();
const localOnly = async (context: BrowserContext) => context.route('**/*', route => {
  try {
    if (new URL(route.request().url()).origin === origin) return route.continue();
  } catch { /* Abort malformed or non-HTTP browser requests. */ }
  externalBrowserRequests++;
  return route.abort();
});

async function signIn(page: Page, email: string, password: string, totpSecret?: string) {
  const account = page.getByRole('region', { name: 'Workspace access', exact: true });
  await account.getByLabel('Email', { exact: true }).fill(email);
  await account.getByLabel('Password', { exact: true }).fill(password);
  if (totpSecret) {
    const intervalWait = 30_000 - Date.now() % 30_000 + 500;
    await delay(intervalWait);
    await account.getByLabel('Authenticator code for staff and admins').fill(previewTotp(totpSecret));
  }
  const responsePromise = page.waitForResponse(response => new URL(response.url()).pathname === '/api/auth/sign-in');
  await account.getByRole('button', { name: 'Sign in', exact: true }).click();
  const response = await responsePromise;
  assert.equal(response.status(), 200, 'Synthetic account sign-in succeeded');
  await expect(account.locator('[data-account-status]')).toHaveText('Signed in.', { timeout: 30_000 });
}

async function selectWorkspace(page: Page, role: 'organisation' | 'student') {
  const account = page.getByRole('region', { name: 'Workspace access', exact: true });
  const status = account.locator('[data-account-status]');
  const access = account.locator('form').filter({ has: page.getByRole('heading', { name: 'Check workspace access' }) });
  await access.getByRole('combobox').first().selectOption(role);
  await access.getByRole('button', { name: 'Find my organisations', exact: true }).click();
  await expect(status).toHaveText('Choose an available organisation.');
  await access.locator('select[name="organisation"]').selectOption(orgId);
  await access.getByRole('button', { name: 'Check access', exact: true }).click();
}

async function openCohort(cohortId: string) {
  assert.ok(staffPage);
  const cohorts = staffPage.getByRole('region', { name: 'Course cohorts', exact: true });
  const select = cohorts.getByLabel('Cohort course', { exact: true });
  if (await select.count() === 0) {
    await staffPage.getByRole('navigation', { name: 'Organisation workspace navigation' })
      .getByRole('button', { name: 'People', exact: true }).click();
  }
  if (await select.count() === 0) {
    await cohorts.getByRole('button', { name: 'Load cohort courses', exact: true }).click();
    await expect(cohorts.getByLabel('Cohort course', { exact: true })).toBeVisible();
    await cohorts.getByLabel('Cohort course', { exact: true }).selectOption(courseId);
  } else if (await cohorts.getByLabel('Cohort course', { exact: true }).inputValue() !== courseId) {
    await cohorts.getByLabel('Cohort course', { exact: true }).selectOption(courseId);
  }
  if (await cohorts.getByRole('button', { name: 'Load cohorts', exact: true }).count() === 0) {
    await cohorts.getByLabel('Cohort course', { exact: true }).selectOption(courseId);
  }
  if (await cohorts.getByRole('button', { name: `Open cohort ${cohortTitles[cohortIds.indexOf(cohortId)]} ${cohortId}`, exact: true }).count() === 0) {
    await cohorts.getByRole('button', { name: 'Load cohorts', exact: true }).click();
    await expect(cohorts.getByRole('button', { name: `Open cohort ${cohortTitles[cohortIds.indexOf(cohortId)]} ${cohortId}`, exact: true })).toBeVisible();
  }
  await cohorts.getByRole('button', { name: `Open cohort ${cohortTitles[cohortIds.indexOf(cohortId)]} ${cohortId}`, exact: true }).click();
  await expect(staffPage.getByRole('region', { name: 'Selected cohort', exact: true })
    .getByLabel('Cohort name', { exact: true })).toHaveValue(cohortTitles[cohortIds.indexOf(cohortId)]);
}

async function createInvitation(cohortId: string, purpose: string) {
  assert.ok(staffPage && learnerId);
  stage = `${purpose} invitation: open selected cohort`;
  await openCohort(cohortId);
  const panel = staffPage.getByRole('region', { name: 'Cohort invitations', exact: true });
  stage = `${purpose} invitation: load eligible learners`;
  const candidatesResponsePromise = staffPage.waitForResponse(response => new URL(response.url()).pathname === '/api/workflow/candidatePage');
  await panel.getByRole('button', { name: 'Find enrolled learners for invitation', exact: true }).click();
  const candidatesResponse = await candidatesResponsePromise;
  stage = `${purpose} invitation: validate learner search HTTP ${candidatesResponse.status()}`;
  assert.equal(candidatesResponse.status(), 200, 'Eligible learner search succeeded');
  const candidateResult = await candidatesResponse.json() as { result?: { members?: { studentId: string }[] } };
  const candidateMembers = candidateResult.result?.members ?? [];
  const learnerFound = candidateMembers.some(item => item.studentId === learnerId);
  if (!learnerFound) {
    const { rows: [eligibility] } = await owner.query(`SELECT p.active AS person_active,p.eligible_until>clock_timestamp() AS eligible,
      coalesce(m.active,false) AS member_active,coalesce(e.active,false) AS enrollment_active
      FROM venture_data.people p LEFT JOIN venture_data.org_members m ON m.org_id=$2 AND m.person_id=p.person_id
      LEFT JOIN venture_data.enrollments e ON e.org_id=$2 AND e.course_id=$3 AND e.person_id=p.person_id WHERE p.person_id=$1`,
    [learnerId, orgId, courseId]);
    console.error(`Safe learner search diagnostic: rows=${candidateMembers.length}; personActive=${eligibility?.person_active===true}; eligible=${eligibility?.eligible===true}; memberActive=${eligibility?.member_active===true}; enrollmentActive=${eligibility?.enrollment_active===true}`);
  }
  assert.ok(learnerFound, 'Existing enrolled learner is in candidate results');
  stage = `${purpose} invitation: wait for learner picker enablement`;
  const learner = panel.getByLabel('Learner to invite', { exact: true });
  const pickerEnabled = await learner.isEnabled().catch(() => false);
  if (!pickerEnabled) {
    const state = await panel.evaluate(root => ({
      learnerPickerDisabled: (root.querySelector('[aria-label="Learner to invite"]') as HTMLSelectElement | null)?.disabled ?? true,
      candidateSearchDisabled: (Array.from(root.querySelectorAll('button')).find(button => button.textContent?.includes('Find enrolled learners for invitation')))?.disabled ?? true,
      createDisabled: (Array.from(root.querySelectorAll('button')).find(button => button.textContent?.includes('Create invitation link')))?.disabled ?? true,
      workingStatus: Array.from(root.querySelectorAll('[role="status"]')).some(element => element.textContent?.includes('Working')),
    }));
    console.error(`Safe learner picker state: ${JSON.stringify(state)}`);
  }
  assert.ok(pickerEnabled, 'Learner picker becomes enabled after candidate search');
  await expect(learner.locator(`option[value="${learnerId}"]`)).toHaveCount(1);
  stage = `${purpose} invitation: select enrolled learner`;
  await learner.selectOption(learnerId);
  stage = `${purpose} invitation: wait for create button enablement`;
  const createButton = panel.getByRole('button', { name: 'Create invitation link', exact: true });
  await expect(createButton).toBeEnabled();
  stage = `${purpose} invitation: send create request`;
  const requestPromise = staffPage.waitForRequest(request => new URL(request.url()).pathname === '/api/workflow/createCohortInvitation');
  await createButton.click();
  const requestObserved = await requestPromise;
  assert.equal(requestObserved.method(), 'POST', 'Invitation creation uses a same-origin POST');
  stage = `${purpose} invitation: await create response`;
  const response = await requestObserved.response();
  assert.ok(response, 'Invitation creation returned an HTTP response');
  stage = `${purpose} invitation: validate create HTTP ${response.status()}`;
  assert.equal(response.status(), 200, `${purpose} invitation create response`);
  const body = response.request().postDataJSON() as Record<string, unknown>;
  const request: CreateRequest = {
    requestId: String(body.requestId),
    learnerId: String(body.learnerId),
    cohortId: String(body.cohortId),
    expectedCohortVersion: Number(body.expectedCohortVersion),
    token: String(body.token),
    tokenHash: tokenDigest(String(body.token)),
  };
  createRequests.push(request);
  assert.equal(request.learnerId, learnerId, 'Invite targets the existing synthetic student');
  assert.equal(request.cohortId, cohortId, 'Invite is scoped to the selected cohort');
  assert.match(request.token, /^[A-Za-z0-9_-]{43}$/, 'Browser generated a 32-byte base64url token');
  const payload = await response.json() as { result?: Record<string, unknown> };
  const inviteId = payload.result?.inviteId;
  assert.ok(uuid(inviteId), 'Create response contains the agreed inviteId field');
  request.inviteId = inviteId;
  const inviteUrl = await panel.getByLabel('One-time invitation link', { exact: true }).inputValue();
  const expectedUrl = `${origin}/studio#cohort-invite=${request.token}`;
  assert.ok(inviteUrl === expectedUrl, 'Displayed link matches the browser token (contents redacted)');
  await panel.getByRole('button', { name: 'Copy invitation link', exact: true }).click();
  await expect(panel.getByRole('status').last()).toHaveText('Invitation link copied.');
  const clipboard = await staffPage.evaluate(() => navigator.clipboard.readText());
  assert.ok(clipboard === inviteUrl, 'Copied link matches the displayed link (contents redacted)');
  stage = `${purpose} invitation: wait for metadata history`;
  const row = panel.locator('li').filter({ hasText: learnerId }).filter({ hasText: 'pending · created' });
  await expect(row).toHaveCount(1);
  stage = `${purpose} invitation: reload metadata history`;
  const historyResponsePromise = staffPage.waitForResponse(item => new URL(item.url()).pathname === '/api/workflow/cohortInvitationPage');
  await panel.getByRole('button', { name: 'Load invitations', exact: true }).click();
  const historyResponse = await historyResponsePromise;
  assert.equal(historyResponse.status(), 200, 'Invitation history response');
  const history = await historyResponse.json();
  const historyText = JSON.stringify(history);
  assert.ok(!historyText.includes(request.token), 'Invitation history never returns the raw token');
  assert.ok(!historyText.includes('inviteUrl'), 'Invitation history never returns an invitation URL');
  const rows = (history as { result?: { invitations?: Record<string, unknown>[] } }).result?.invitations ?? [];
  assert.ok(rows.some(row => row.inviteId === inviteId), 'Invitation history exposes the public inviteId');
  return { inviteId, token: request.token, inviteUrl };
}

async function acceptInStudent(inviteUrl: string, expectedStatus: number) {
  assert.ok(studentPage);
  stage = expectedStatus === 200 ? 'recipient opens invitation fragment' : 'recipient opens blocked invitation fragment';
  const fragment = new URL(inviteUrl).hash;
  await studentPage.evaluate(value => { window.location.hash = value; }, fragment);
  stage = expectedStatus === 200 ? 'recipient invitation prompt visibility' : 'blocked invitation prompt visibility';
  const invitation = studentPage.getByRole('region', { name: 'Cohort invitation', exact: true });
  await expect(invitation.getByRole('button', { name: 'Accept cohort invitation', exact: true })).toBeVisible();
  stage = expectedStatus === 200 ? 'recipient accepts invitation' : 'recipient attempts blocked invitation';
  const responsePromise = studentPage.waitForResponse(response => new URL(response.url()).pathname === '/api/workflow/acceptCohortInvitation');
  await invitation.getByRole('button', { name: 'Accept cohort invitation', exact: true }).click();
  const response = await responsePromise;
  stage = `validate invitation response HTTP ${response.status()}`;
  assert.equal(response.status(), expectedStatus, 'Invitation acceptance status');
  if (expectedStatus === 200) {
    stage = 'validate accepted result invite id';
    const payload = await response.json() as { result?: Record<string, unknown> };
    assert.ok(uuid(payload.result?.inviteId), 'Accepted result contains inviteId');
    stage = 'validate accepted result status';
    assert.equal(payload.result?.status, 'accepted');
    stage = 'show accepted invitation confirmation';
    await expect(invitation.getByRole('status')).toContainText('Invitation accepted');
  } else {
    stage = 'show generic unavailable invitation response';
    await expect(invitation.getByRole('status')).toHaveText('This cohort invitation is unavailable. Ask the organisation to send a new link.');
  }
  stage = 'clear invitation URL fragment after result';
  assert.equal(await studentPage.evaluate(() => window.location.hash), '', 'Invitation fragment is cleared after an outcome');
}

try {
  assert.equal(await fetch(origin, { signal: AbortSignal.timeout(1000) }).then(() => true, () => false), false, 'Test port is free');
  stage = 'connect to synthetic database and resolve author';
  await owner.connect();
  const staff = await owner.query('SELECT person_id FROM venture_data.people WHERE auth_subject=$1', [staffSubject]);
  assert.equal(staff.rowCount, 1, 'Synthetic preview author is provisioned');
  authorId = staff.rows[0].person_id;
  stage = 'resolve designated synthetic learner account';
  const authUser = await owner.query(
    'SELECT id FROM auth.users WHERE email=$1 AND email_confirmed_at IS NOT NULL AND banned_until IS NULL', [learnerEmail],
  );
  assert.equal(authUser.rowCount, 1, 'Exactly one confirmed, unbanned designated synthetic learner exists');
  learnerSubject = authUser.rows[0].id;
  assert.notEqual(learnerSubject, staffSubject, 'Staff and student test identities are distinct');
  const learner = await owner.query('SELECT person_id,active,eligible_until FROM venture_data.people WHERE auth_subject=$1', [learnerSubject]);
  assert.ok(learner.rowCount === 0 || learner.rowCount === 1, 'Synthetic learner subject has at most one person mapping');
  if (learner.rowCount === 0) {
    learnerId = randomUUID();
    learnerPersonCreated = true;
  } else {
    assert.ok(learner.rows[0].active && new Date(learner.rows[0].eligible_until).getTime() > Date.now(),
      'Existing synthetic learner mapping is active and eligible');
    learnerId = learner.rows[0].person_id;
  }
  assert.notEqual(learnerId, authorId, 'Staff and student people are distinct');

  stage = 'seed exact disposable organisation, course, enrolment, and cohorts';
  await owner.query('BEGIN');
  if (learnerPersonCreated) {
    await owner.query("INSERT INTO venture_data.people(person_id,auth_subject,eligible_until) VALUES($1,$2,clock_timestamp()+interval '1 day')",
      [learnerId, learnerSubject]);
  }
  await owner.query('INSERT INTO venture_data.organizations(org_id) VALUES($1)', [orgId]);
  await owner.query('INSERT INTO venture_data.org_members(org_id,person_id,can_author) VALUES($1,$2,true),($1,$3,false)', [orgId, authorId, learnerId]);
  await owner.query('INSERT INTO venture_data.courses(org_id,course_id,title) VALUES($1,$2,$3)', [orgId, courseId, courseTitle]);
  await owner.query('INSERT INTO venture_data.course_staff(org_id,course_id,person_id,can_grade) VALUES($1,$2,$3,true)', [orgId, courseId, authorId]);
  await owner.query('INSERT INTO venture_data.enrollments(org_id,course_id,person_id) VALUES($1,$2,$3)', [orgId, courseId, learnerId]);
  for (let index = 0; index < cohortIds.length; index++) {
    await owner.query('INSERT INTO venture_data.course_cohorts(org_id,course_id,cohort_id,title,created_by) VALUES($1,$2,$3,$4,$5)',
      [orgId, courseId, cohortIds[index], cohortTitles[index], authorId]);
  }
  await owner.query('COMMIT');
  seeded = true;

  const env = { ...process.env, VENTURE_ORIGIN: origin, NEXT_TELEMETRY_DISABLED: '1' };
  for (const key of Object.keys(env)) if (key.startsWith('VENTURE_PREVIEW_') || key.startsWith('VENTURE_STAGING_')) delete env[key as keyof typeof env];
  server = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'start', '-H', '127.0.0.1', '-p', '54838'], {
    env, stdio: ['ignore', 'ignore', 'pipe'],
  });
  attachSafeDiagnostics(server);
  let ready = false;
  for (let attempt = 0; attempt < 60; attempt++) {
    if (server.exitCode !== null) throw new Error('Local preview server exited');
    if (await fetch(origin + '/studio').then(response => response.ok, () => false)) { ready = true; break; }
    await delay(500);
  }
  assert.ok(ready, 'Local Next.js preview server is ready');

  browser = await chromium.launch({ channel: 'msedge', headless: true });
  staffContext = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  studentContext = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  await staffContext.grantPermissions(['clipboard-read', 'clipboard-write'], { origin });
  await localOnly(staffContext);
  await localOnly(studentContext);
  staffPage = await staffContext.newPage();
  studentPage = await studentContext.newPage();
  staffPage.setDefaultTimeout(20_000);
  studentPage.setDefaultTimeout(20_000);
  await staffPage.goto(origin + '/studio');
  await studentPage.goto(origin + '/studio');

  stage = 'author MFA sign-in and workspace selection';
  await signIn(staffPage, staffEmail, staffPassword, staffTotpSecret);
  staffSignedIn = true;
  await selectWorkspace(staffPage, 'organisation');
  await staffPage.getByRole('navigation', { name: 'Organisation workspace navigation' }).getByRole('button', { name: 'People', exact: true }).click();
  const coursePicker = staffPage.getByRole('region', { name: 'Course cohorts', exact: true });
  await coursePicker.getByRole('button', { name: 'Load cohort courses', exact: true }).click();
  await coursePicker.getByLabel('Cohort course', { exact: true }).selectOption(courseId);
  await coursePicker.getByRole('button', { name: 'Load cohorts', exact: true }).click();
  await expect(coursePicker.getByRole('button', { name: `Open cohort ${cohortTitles[0]} ${cohortIds[0]}`, exact: true })).toBeVisible();

  stage = 'create and copy primary one-time invitation';
  const primary = await createInvitation(cohortIds[0], 'Primary');
  assert.equal(createRequests.length, 1);
  const persisted = await owner.query(
    'SELECT token_hash,created_by,intended_person_id FROM venture_data.cohort_invitations WHERE org_id=$1 AND invitation_id=$2',
    [orgId, primary.inviteId],
  );
  assert.equal(persisted.rowCount, 1, 'One invitation is persisted');
  assert.deepEqual(persisted.rows[0].token_hash, tokenDigest(primary.token), 'Database stores only the token digest');
  assert.equal(persisted.rows[0].created_by, authorId);
  assert.equal(persisted.rows[0].intended_person_id, learnerId);
  const audit = await owner.query('SELECT input,result FROM venture_audit.cohort_invitation_events WHERE org_id=$1 AND invitation_id=$2', [orgId, primary.inviteId]);
  assert.ok(audit.rows.every(row => !JSON.stringify(row).includes(primary.token)), 'Audit data contains no raw token');

  stage = 'wrong-user rejection';
  const wrongUserResponse = await staffPage.request.post(origin + '/api/workflow/acceptCohortInvitation', {
    headers: { Origin: origin, 'Content-Type': 'application/json', 'X-Venture-Request': '1' },
    data: { token: primary.token },
  });
  assert.equal(wrongUserResponse.status(), 403, 'A different authenticated account cannot accept the link');
  assert.equal((await owner.query('SELECT count(*)::int n FROM venture_data.cohort_members WHERE org_id=$1 AND cohort_id=$2', [orgId, cohortIds[0]])).rows[0].n, 0,
    'Wrong-user attempt does not create cohort membership');

  stage = 'recipient sign-in and workspace selection';
  await signIn(studentPage, learnerEmail!, learnerPassword!);
  studentSignedIn = true;
  await selectWorkspace(studentPage, 'student');

  stage = 'intended learner acceptance and replay';
  await acceptInStudent(primary.inviteUrl, 200);
  assert.equal((await owner.query('SELECT count(*)::int n FROM venture_data.cohort_members WHERE org_id=$1 AND cohort_id=$2 AND person_id=$3',
    [orgId, cohortIds[0], learnerId])).rows[0].n, 1, 'Intended learner is added exactly once');
  assert.equal((await owner.query('SELECT count(*)::int n FROM venture_data.enrollments WHERE org_id=$1 AND course_id=$2 AND person_id=$3',
    [orgId, courseId, learnerId])).rows[0].n, 1, 'Accepting a cohort invite does not create or change course enrollment');
  await acceptInStudent(primary.inviteUrl, 200);
  assert.equal((await owner.query("SELECT count(*)::int n FROM venture_audit.cohort_invitation_events WHERE org_id=$1 AND invitation_id=$2 AND action='accepted'",
    [orgId, primary.inviteId])).rows[0].n, 1, 'Replay is idempotent and audits acceptance once');

  stage = 'staff revocation invitation: create';
  const revoked = await createInvitation(cohortIds[1], 'Revocation');
  stage = 'staff revocation invitation: open revoke control';
  await openCohort(cohortIds[1]);
  const revokePanel = staffPage.getByRole('region', { name: 'Cohort invitations', exact: true });
  stage = 'staff revocation invitation: click revoke';
  const revokeResponsePromise = staffPage.waitForResponse(response => new URL(response.url()).pathname === '/api/workflow/revokeCohortInvitation');
  await revokePanel.getByRole('button', { name: 'Revoke invitation', exact: true }).click();
  const revokeResponse = await revokeResponsePromise;
  stage = `staff revocation invitation: validate HTTP ${revokeResponse.status()}`;
  assert.equal(revokeResponse.status(), 200, 'Staff can revoke an unused invitation');
  const revokeBody = revokeResponse.request().postDataJSON() as { requestId?: unknown };
  assert.ok(uuid(revokeBody.requestId), 'Revocation uses a request id');
  revokeRequestIds.add(revokeBody.requestId);
  const revokedAt = await owner.query('SELECT revoked_at FROM venture_data.cohort_invitations WHERE org_id=$1 AND invitation_id=$2', [orgId, revoked.inviteId]);
  assert.ok(revokedAt.rows[0]?.revoked_at, 'Revocation persisted');
  await acceptInStudent(revoked.inviteUrl, 403);

  stage = 'expiry and archive invitation: create';
  const archived = await createInvitation(cohortIds[3], 'Archive');
  stage = 'expire archive invitation for denial check';
  await owner.query('UPDATE venture_data.cohort_invitations SET created_at=clock_timestamp()-interval \'2 days\', expires_at=clock_timestamp()-interval \'1 second\' WHERE org_id=$1 AND invitation_id=$2',
    [orgId, archived.inviteId]);
  assert.equal((await owner.query('SELECT count(*)::int n FROM venture_data.cohort_invitations WHERE org_id=$1 AND invitation_id=$2 AND expires_at<=clock_timestamp()',
    [orgId, archived.inviteId])).rows[0].n, 1, 'Synthetic expiry fixture is expired');
  stage = 'expired invitation rejected';
  await acceptInStudent(archived.inviteUrl, 403);
  stage = 'restore exact pending invitation before archive';
  await owner.query('UPDATE venture_data.cohort_invitations SET created_at=clock_timestamp(), expires_at=clock_timestamp()+interval \'7 days\' WHERE org_id=$1 AND invitation_id=$2',
    [orgId, archived.inviteId]);

  stage = 'archive invalidates the pending invitation';
  await openCohort(cohortIds[3]);
  staffPage!.once('dialog', dialog => dialog.accept());
  const archiveResponsePromise = staffPage.waitForResponse(response => new URL(response.url()).pathname === '/api/workflow/manageCohort');
  await staffPage.getByRole('region', { name: 'Selected cohort', exact: true }).getByRole('button', { name: 'Archive cohort', exact: true }).click();
  const archiveResponse = await archiveResponsePromise;
  assert.equal(archiveResponse.status(), 200, 'Cohort archive succeeded');
  assert.equal((await owner.query("SELECT count(*)::int n FROM venture_audit.cohort_invitation_events WHERE org_id=$1 AND invitation_id=$2 AND action='archive_invalidated'",
    [orgId, archived.inviteId])).rows[0].n, 1, 'Archive invalidation is audited once');
  await acceptInStudent(archived.inviteUrl, 403);

  assert.equal(externalBrowserRequests, 0, 'Both browsers used same-origin requests only');
  console.log('ok - copied cohort invite, wrong-user denial, intended acceptance, replay, revocation, expiry and archive blocking passed');
} catch (error) {
  console.error(`Synthetic cohort invitation browser failed during ${stage}; credentials and invitation contents omitted.`);
  if (error instanceof Error) {
    const detail = error as Error & { code?: unknown };
    const safeName = /^[A-Za-z]{1,40}$/.test(detail.name) ? detail.name : 'Error';
    const safeCode = typeof detail.code === 'string' && /^[A-Za-z0-9_]{1,12}$/.test(detail.code) ? detail.code : undefined;
    console.error(`Safe failure classification: ${safeName}${safeCode ? `; SQLSTATE ${safeCode}` : ''}`);
  }
  process.exitCode = 1;
} finally {
  const signOut = async (page: Page | undefined, wasSignedIn: boolean) => {
    if (!page || !wasSignedIn) return;
    try {
      const response = await page.request.post(origin + '/api/auth/sign-out', {
        headers: { Origin: origin, 'Content-Type': 'application/json', 'X-Venture-Request': '1' }, data: {}, timeout: 10_000,
      });
      assert.equal(response.status(), 200, 'Synthetic browser session revoked');
    } catch { console.error('Synthetic browser session cleanup was not confirmed.'); process.exitCode = 1; }
  };
  await signOut(staffPage, staffSignedIn);
  await signOut(studentPage, studentSignedIn);
  await browser?.close().catch(() => {});
  server?.kill();
  if (seeded) try {
    await owner.query('BEGIN');
    assert.equal((await owner.query('SELECT count(*)::int n FROM venture_data.organizations WHERE org_id=$1', [orgId])).rows[0].n, 1,
      'Exact disposable organisation exists');
    assert.equal((await owner.query('SELECT count(*)::int n FROM venture_data.courses WHERE org_id=$1 AND course_id=$2 AND title=$3',
      [orgId, courseId, courseTitle])).rows[0].n, 1, 'Exact disposable course exists');
    assert.deepEqual(new Set((await owner.query('SELECT cohort_id FROM venture_data.course_cohorts WHERE org_id=$1 AND course_id=$2', [orgId, courseId])).rows.map(row => row.cohort_id)),
      new Set(cohortIds), 'Only the four known cohorts exist');
    const membershipRows = await owner.query('SELECT person_id,can_author FROM venture_data.org_members WHERE org_id=$1', [orgId]);
    assert.equal(membershipRows.rowCount, 2, 'Only preview author and designated learner are organisation members');
    assert.ok(membershipRows.rows.some(row => row.person_id === authorId && row.can_author));
    assert.ok(membershipRows.rows.some(row => row.person_id === learnerId && !row.can_author));
    const enrolments = await owner.query('SELECT course_id,person_id FROM venture_data.enrollments WHERE org_id=$1', [orgId]);
    assert.deepEqual(enrolments.rows, [{ course_id: courseId, person_id: learnerId }], 'Only the designated learner is enrolled');
    const expectedByRequest = new Map(createRequests.map(request => [request.requestId, request]));
    const invitationRows = await owner.query(`SELECT invitation_id,course_id,cohort_id,intended_person_id,token_hash,created_by,
      expected_cohort_version,request_id,accepted_by,accepted_at,revoked_at,expires_at
      FROM venture_data.cohort_invitations WHERE org_id=$1`, [orgId]);
    assert.equal(invitationRows.rowCount, createRequests.length, 'Only invitation requests created by this run exist');
    const inviteIds = new Set<string>();
    for (const row of invitationRows.rows) {
      const expected = expectedByRequest.get(row.request_id);
      assert.ok(expected, 'No foreign or unknown invitation request exists');
      assert.equal(expected.inviteId, row.invitation_id);
      assert.equal(row.course_id, courseId);
      assert.equal(row.cohort_id, expected.cohortId);
      assert.equal(row.intended_person_id, learnerId);
      assert.equal(row.created_by, authorId);
      assert.equal(row.expected_cohort_version, expected.expectedCohortVersion);
      assert.deepEqual(row.token_hash, expected.tokenHash);
      inviteIds.add(row.invitation_id);
    }
    const memberRows = await owner.query('SELECT course_id,cohort_id,person_id FROM venture_data.cohort_members WHERE org_id=$1', [orgId]);
    assert.ok(memberRows.rows.length <= 1 && memberRows.rows.every(row => row.course_id === courseId && row.cohort_id === cohortIds[0] && row.person_id === learnerId),
      'Only the intended primary-cohort membership may exist');
    const events = await owner.query('SELECT invitation_id,action,actor,request_id,input,result FROM venture_audit.cohort_invitation_events WHERE org_id=$1', [orgId]);
    assert.equal(events.rowCount, createRequests.length + (memberRows.rows.length ? 1 : 0) + revokeRequestIds.size + (cohortIds.length === 4 && invitationRows.rows.some(row => row.cohort_id === cohortIds[3] && row.revoked_at) ? 1 : 0),
      'Audit has only known create/accept/revoke/archive events');
    assert.ok(events.rows.every(row => {
      if (!inviteIds.has(row.invitation_id)) return false;
      if (createRequests.some(request => JSON.stringify({ input: row.input, result: row.result }).includes(request.token))) return false;
      if (row.action === 'created') return row.actor === authorId && expectedByRequest.has(row.request_id);
      if (row.action === 'accepted') return row.actor === learnerId && row.request_id === null;
      if (row.action === 'revoked') return row.actor === authorId && revokeRequestIds.has(row.request_id);
      if (row.action === 'archive_invalidated') return row.actor === authorId && row.request_id === null;
      return false;
    }), 'Invitation audit rows are scoped to exact known actions and contain no token');

    const scoped = await owner.query(`SELECT table_schema,table_name FROM information_schema.columns
      WHERE table_schema IN ('venture_data','venture_audit') AND column_name='org_id' ORDER BY 1,2`);
    const expectedCounts: Record<string, number> = {
      'venture_data.organizations': 1,
      'venture_data.courses': 1,
      'venture_data.org_members': 2,
      'venture_data.course_staff': 1,
      'venture_data.enrollments': 1,
      'venture_data.course_cohorts': 4,
      'venture_data.cohort_members': memberRows.rows.length,
      'venture_data.cohort_invitations': createRequests.length,
      'venture_audit.cohort_events': 1,
      'venture_audit.cohort_invitation_events': events.rows.length,
    };
    for (const table of scoped.rows) {
      const name = `${table.table_schema}.${table.table_name}`;
      const count = (await owner.query(`SELECT count(*)::int n FROM ${name} WHERE org_id=$1`, [orgId])).rows[0].n;
      assert.equal(count, expectedCounts[name] ?? 0, `Cleanup guard: exact row count for ${name}`);
    }
    for (const table of [
      'venture_audit.cohort_invitation_events', 'venture_data.cohort_invitations', 'venture_data.cohort_members',
      'venture_audit.cohort_events', 'venture_data.course_cohorts', 'venture_data.course_staff', 'venture_data.enrollments',
      'venture_data.courses', 'venture_data.org_members', 'venture_data.organizations',
    ]) await owner.query(`DELETE FROM ${table} WHERE org_id=$1`, [orgId]);
    if (learnerPersonCreated) {
      assert.equal((await owner.query('DELETE FROM venture_data.people WHERE person_id=$1 AND auth_subject=$2 RETURNING person_id',
        [learnerId, learnerSubject])).rowCount, 1, 'Only this run-created synthetic learner mapping is removed');
    }
    await owner.query('COMMIT');
    console.log('ok - exact synthetic organisation, cohorts, invitation history, membership and audit cleanup completed');
  } catch {
    await owner.query('ROLLBACK').catch(() => {});
    console.error('Exact synthetic cohort invitation cleanup guard failed; no broader cleanup was attempted.');
    process.exitCode = 1;
  }
  await owner.end().catch(() => {});
}
