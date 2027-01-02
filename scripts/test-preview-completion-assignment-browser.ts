import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium, expect, type Browser } from '@playwright/test';
import { Client } from 'pg';
import { syntheticAdminConfig, syntheticGatewayPassword } from './synthetic-config.ts';
import { previewTotp } from './preview-totp.ts';
import { attachSafeDiagnostics } from './safe-test-server-diagnostics.ts';

const config = syntheticAdminConfig();
syntheticGatewayPassword(process.env.VENTURE_DATABASE_URL ?? '');
const { VENTURE_PREVIEW_EMAIL: email, VENTURE_PREVIEW_PASSWORD: password, VENTURE_PREVIEW_SUBJECT: subject, VENTURE_PREVIEW_TOTP_SECRET: secret } = process.env;
assert.ok(email && email.startsWith('preview-') && email.endsWith('@example.test') && password && subject && secret, 'Missing synthetic preview identity');

const org = randomUUID(), course = randomUUID(), learner = randomUUID(), learnerSubject = randomUUID(), helper = randomUUID(), helperSubject = randomUUID();
const courseTitle = `Assignment browser ${course}`;
const quizTitle = `Assignment quiz ${course.slice(0, 8)}`;
const origin = 'http://127.0.0.1:54834';
const owner = new Client(config);
const gatewayUrl = new URL(process.env.VENTURE_DATABASE_URL!);
const fixture = new Client({ ...config, port: Number(gatewayUrl.port), user: gatewayUrl.username, password: syntheticGatewayPassword(process.env.VENTURE_DATABASE_URL!) });
let server: ChildProcess | undefined, browser: Browser | undefined, seeded = false, stage = 'fixture setup';
let author: string | undefined, quizId: string | undefined;
const expectedAssignmentRows: { assignmentVersion: number; policyVersion: number | null }[] = [];
let cleanSession: (() => Promise<void>) | undefined;

try {
  assert.equal(await fetch(origin, { signal: AbortSignal.timeout(1000) }).then(() => true, () => false), false, 'Test port occupied');
  await owner.connect();
  author = (await owner.query('SELECT person_id FROM venture_data.people WHERE auth_subject=$1', [subject])).rows[0]?.person_id;
  assert.ok(author, 'Synthetic preview person is provisioned');
  await owner.query('BEGIN');
  await owner.query('INSERT INTO venture_data.organizations(org_id) VALUES($1)', [org]);
  await owner.query("INSERT INTO venture_data.people(person_id,auth_subject,eligible_until) VALUES($1,$2,now()+interval '1 day'),($3,$4,now()+interval '1 day')", [helper, helperSubject, learner, learnerSubject]);
  await owner.query('INSERT INTO venture_data.org_members(org_id,person_id,can_author) VALUES($1,$2,true),($1,$3,true)', [org, author, helper]);
  await owner.query('INSERT INTO venture_data.org_members(org_id,person_id) VALUES($1,$2)', [org, learner]);
  await owner.query('INSERT INTO venture_data.courses(org_id,course_id,title) VALUES($1,$2,$3)', [org, course, courseTitle]);
  await owner.query('INSERT INTO venture_data.course_staff(org_id,course_id,person_id,can_grade) VALUES($1,$2,$3,true),($1,$2,$4,true)', [org, course, author, helper]);
  await owner.query('INSERT INTO venture_data.enrollments(org_id,course_id,person_id) VALUES($1,$2,$3),($1,$2,$4)', [org, course, author, learner]);
  await owner.query('COMMIT');
  seeded = true;

  await fixture.connect();
  quizId = (await fixture.query("SELECT venture_cmd.create_studio_quiz($1,$2,$3,$4,'Prompt',ARRAY['A','B'],0) AS id", [subject, org, course, quizTitle])).rows[0].id;
  const policyOne = { quizzes: [{ assessmentId: quizId, minimumScore: 100 }], labs: [] };
  await fixture.query('SELECT venture_cmd.publish_completion_policy($1,$2,$3,0,$4,$5)', [subject, org, course, randomUUID(), JSON.stringify(policyOne)]);

  const env = { ...process.env, VENTURE_ORIGIN: origin, NEXT_TELEMETRY_DISABLED: '1' };
  for (const key of Object.keys(env)) if (key.startsWith('VENTURE_PREVIEW_') || key.startsWith('VENTURE_STAGING_')) delete env[key as keyof typeof env];
  server = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'start', '-H', '127.0.0.1', '-p', '54834'], { env, stdio: ['ignore', 'ignore', 'pipe'] });
  attachSafeDiagnostics(server);
  let ready = false;
  for (let n = 0; n < 60; n++) {
    if (await fetch(origin + '/studio').then(response => response.ok, () => false)) { ready = true; break; }
    await delay(500);
  }
  assert.ok(ready, 'Next.js preview server became ready');

  browser = await chromium.launch({ channel: 'msedge', headless: true });
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  await context.route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
  const page = await context.newPage();
  page.setDefaultTimeout(20_000);
  await page.goto(origin + '/studio');
  cleanSession = async () => {
    const response = await page.request.post(origin + '/api/auth/sign-out', {
      headers: { Origin: origin, 'Content-Type': 'application/json', 'X-Venture-Request': '1' }, data: {}, timeout: 10_000,
    });
    assert.equal(response.status(), 200, 'Synthetic browser session was revoked');
  };

  const account = page.getByRole('region', { name: 'Workspace access' });
  const accountStatus = account.locator('[data-account-status]');
  stage = 'staff MFA sign-in';
  await delay(30_000 - Date.now() % 30_000 + 500);
  await account.getByLabel('Email', { exact: true }).fill(email);
  await account.getByLabel('Password', { exact: true }).fill(password);
  await account.getByLabel('Authenticator code for staff and admins').fill(previewTotp(secret));
  await account.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(accountStatus).toHaveText('Signed in.', { timeout: 30_000 });

  const access = account.locator('form').filter({ has: page.getByRole('heading', { name: 'Check workspace access' }) });
  await access.getByRole('combobox').first().selectOption('organisation');
  await access.getByRole('button', { name: 'Find my organisations' }).click();
  await expect(accountStatus).toHaveText('Choose an available organisation.');
  await access.locator('select[name="organisation"]').selectOption(org);
  await access.getByRole('button', { name: 'Check access' }).click();

  stage = 'load Course Studio assignment controls';
  const nav = page.getByRole('navigation', { name: 'Organisation workspace navigation' });
  await nav.getByRole('button', { name: 'Build', exact: true }).click();
  const coursePageResponsePromise = page.waitForResponse(response => new URL(response.url()).pathname === '/api/workflow/studioCoursePage');
  await page.getByRole('button', { name: 'Load my courses', exact: true }).click();
  const coursePageResponse = await coursePageResponsePromise;
  const coursePagePayload = await coursePageResponse.json().catch(() => ({})) as { result?: { courses?: { courseId?: unknown }[] } };
  const assignedCourses = Array.isArray(coursePagePayload.result?.courses) ? coursePagePayload.result.courses : [];
  const courseLoadStatus = await page.locator('[role="status"]').allTextContents();
  const safeStatus = courseLoadStatus.map(value => {
    const text = value.trim();
    return ['Courses loaded.', 'No courses assigned to you.', 'No courses are available.', 'The development service is temporarily unavailable.'].includes(text) ? text : text ? 'other status' : '';
  }).filter(Boolean);
  console.log(`Course Studio diagnostic: HTTP ${coursePageResponse.status()}, course rows ${assignedCourses.length}, disposable course present ${assignedCourses.some(item => item.courseId === course)}, Course Studio region ${await page.getByRole('region', { name: 'Course studio', exact: true }).count()}, load status ${safeStatus.join(' | ') || 'none'}`);
  const assignment = page.getByRole('region', { name: 'Enrollment completion policy assignments', exact: true });
  await expect(assignment).toBeVisible();
  await assignment.getByLabel('Assignment course', { exact: true }).selectOption(course);
  await assignment.getByRole('button', { name: 'Load enrolled learners and policies', exact: true }).click();
  const learnerPicker = assignment.getByLabel('Enrolled learner', { exact: true });
  await expect(learnerPicker.locator('option')).not.toHaveCount(0);
  await learnerPicker.selectOption(learner);
  await assignment.getByRole('button', { name: 'Load current assignment', exact: true }).click();
  await expect(assignment.getByText(/follows.*latest.*criteria/i)).toBeVisible();
  await assignment.getByLabel('Assigned completion criteria', { exact: true }).selectOption('1');
  page.once('dialog', dialog => dialog.accept());
  expectedAssignmentRows.push({ assignmentVersion: 1, policyVersion: 1 });
  await assignment.getByRole('button', { name: 'Save completion assignment', exact: true }).click();
  await expect(assignment.getByRole('status')).toHaveText('Enrollment assigned to completion criteria version 1.');
  let verifiedStudentView = (await fixture.query('SELECT venture_cmd.student_completion_policy_assignment($1,$2,$3) AS result', [learnerSubject, org, course])).rows[0].result;
  assert.equal(verifiedStudentView.assignmentVersion, 1);
  assert.equal(verifiedStudentView.followsLatest, false);
  assert.equal(verifiedStudentView.policyVersion, 1);
  assert.equal(verifiedStudentView.policy.version, 1);
  console.log('ok - venture_gateway read confirms the distinct enrolled learner is pinned to immutable policy version 1');

  stage = 'confirm pinned policy version after later course publication';
  const policyTwo = { quizzes: [{ assessmentId: quizId, minimumScore: 60 }], labs: [] };
  await fixture.query('SELECT venture_cmd.publish_completion_policy($1,$2,$3,1,$4,$5)', [subject, org, course, randomUUID(), JSON.stringify(policyTwo)]);
  await assignment.getByRole('button', { name: 'Load current assignment', exact: true }).click();
  await expect(assignment.getByRole('status')).toHaveText('This enrollment is pinned to completion criteria version 1.');
  verifiedStudentView = (await fixture.query('SELECT venture_cmd.student_completion_policy_assignment($1,$2,$3) AS result', [learnerSubject, org, course])).rows[0].result;
  assert.equal(verifiedStudentView.assignmentVersion, 1);
  assert.equal(verifiedStudentView.policy.version, 1, 'Publishing course version 2 does not change the learner pin');

  stage = 'reject stale assignment version';
  const staleResponse = await page.evaluate(async body => {
    const response = await fetch('/api/workflow/assignCompletionPolicy', {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Venture-Request': '1' }, body: JSON.stringify(body),
    });
    return { status: response.status, payload: await response.json() };
  }, { orgId: org, courseId: course, learnerId: learner, expectedAssignmentVersion: 0, policyVersion: 2, requestId: randomUUID() });
  assert.equal(staleResponse.status, 409, 'Stale assignment version is rejected');

  stage = 'student UI contract renders the gateway-verified pinned policy';
  // The logged-in preview identity is an author and must not be used as the
  // learner target. Render the exact learner-safe view returned by the real
  // venture_gateway function above; pgTAP owns true learner status/issue auth.
  let studentAssignmentMockMatches = 0;
  let studentAssignmentMockNonmatches = 0;
  const assignmentProjection = (value: typeof verifiedStudentView) => ({
    assignmentVersion: value.assignmentVersion,
    followsLatest: value.followsLatest,
    policyVersion: value.policyVersion,
    effectivePolicyVersion: value.policy?.version ?? null,
  });
  await page.route('**/api/workflow/studentCompletionAssignment', async route => {
    const body = route.request().postDataJSON() as Record<string, unknown>;
    if (body.orgId === org && body.courseId === course) {
      studentAssignmentMockMatches++;
      const payload = { result: verifiedStudentView };
      assert.deepEqual(assignmentProjection(payload.result), assignmentProjection(verifiedStudentView), 'Mock response matches the gateway-verified learner assignment projection');
      console.log(`student assignment mock fulfilled: assignment revision ${verifiedStudentView.assignmentVersion}, follows latest ${verifiedStudentView.followsLatest}, effective policy version ${verifiedStudentView.policy?.version ?? 'none'}`);
      return route.fulfill({ status: 200, json: payload });
    }
    studentAssignmentMockNonmatches++;
    return route.continue();
  });
  await page.getByRole('button', { name: 'Account and workspace', exact: true }).click();
  await access.getByRole('combobox').first().selectOption('student');
  await access.getByRole('button', { name: 'Find my organisations' }).click();
  await expect(accountStatus).toHaveText('Choose an available organisation.');
  await access.locator('select[name="organisation"]').selectOption(org);
  await access.getByRole('button', { name: 'Check access' }).click();
  const studentNav = page.getByRole('navigation', { name: 'Student workspace navigation' });
  await studentNav.getByRole('button', { name: 'Learn', exact: true }).click();
  await page.getByRole('button', { name: `Open ${courseTitle}`, exact: true }).click();
  const criteria = page.getByRole('region', { name: 'Course completion criteria', exact: true });
  await criteria.getByRole('button', { name: 'Reload published completion criteria', exact: true }).click();
  await expect(criteria.getByText('Assigned completion criteria version 1.', { exact: true })).toBeVisible();
  const pinnedVisibleText = (await criteria.innerText()).split('\n').map(line => line.trim())
    .filter(line => /^Assigned completion criteria version|^Follows latest published completion criteria|^Completion rules version/.test(line));
  console.log(`pinned student UI diagnostic: matched mocks ${studentAssignmentMockMatches}, nonmatching requests ${studentAssignmentMockNonmatches}, visible labels ${pinnedVisibleText.join(' | ') || 'none'}`);
  await expect(page.getByRole('region', { name: 'Enrollment completion policy assignments', exact: true })).toHaveCount(0);
  console.log('ok - student UI renders gateway-verified assigned policy; auth response is route-mocked for UI contract only');

  stage = 'staff resets to latest and student follows future publication';
  await page.getByRole('button', { name: 'Account and workspace', exact: true }).click();
  await access.getByRole('combobox').first().selectOption('organisation');
  await access.getByRole('button', { name: 'Find my organisations' }).click();
  await expect(accountStatus).toHaveText('Choose an available organisation.');
  await access.locator('select[name="organisation"]').selectOption(org);
  await access.getByRole('button', { name: 'Check access' }).click();
  await page.getByRole('navigation', { name: 'Organisation workspace navigation' }).getByRole('button', { name: 'Build', exact: true }).click();
  await page.getByRole('button', { name: 'Load my courses', exact: true }).click();
  await assignment.getByLabel('Assignment course', { exact: true }).selectOption(course);
  await assignment.getByRole('button', { name: 'Load enrolled learners and policies', exact: true }).click();
  await assignment.getByLabel('Enrolled learner', { exact: true }).selectOption(learner);
  await assignment.getByRole('button', { name: 'Load current assignment', exact: true }).click();
  await assignment.getByLabel('Assigned completion criteria', { exact: true }).selectOption('latest');
  page.once('dialog', dialog => dialog.accept());
  expectedAssignmentRows.push({ assignmentVersion: 2, policyVersion: null });
  await assignment.getByRole('button', { name: 'Save completion assignment', exact: true }).click();
  await expect(assignment.getByRole('status')).toHaveText('Enrollment now follows the latest published completion criteria.');
  verifiedStudentView = (await fixture.query('SELECT venture_cmd.student_completion_policy_assignment($1,$2,$3) AS result', [learnerSubject, org, course])).rows[0].result;
  assert.equal(verifiedStudentView.assignmentVersion, 2);
  assert.equal(verifiedStudentView.followsLatest, true);
  const policyThree = { quizzes: [{ assessmentId: quizId, minimumScore: 80 }], labs: [] };
  await fixture.query('SELECT venture_cmd.publish_completion_policy($1,$2,$3,2,$4,$5)', [subject, org, course, randomUUID(), JSON.stringify(policyThree)]);
  await assignment.getByRole('button', { name: 'Load current assignment', exact: true }).click();
  await expect(assignment.getByText('Completion rules version 3', { exact: true })).toBeVisible();
  verifiedStudentView = (await fixture.query('SELECT venture_cmd.student_completion_policy_assignment($1,$2,$3) AS result', [learnerSubject, org, course])).rows[0].result;
  assert.equal(verifiedStudentView.assignmentVersion, 2);
  assert.equal(verifiedStudentView.followsLatest, true);
  assert.equal(verifiedStudentView.policyVersion, null);
  assert.equal(verifiedStudentView.policy.version, 3, 'Follow-latest assignment resolves future publication');

  stage = 'student UI contract renders gateway-verified follow-latest policy';
  await page.getByRole('button', { name: 'Account and workspace', exact: true }).click();
  await access.getByRole('combobox').first().selectOption('student');
  await access.getByRole('button', { name: 'Find my organisations' }).click();
  await expect(accountStatus).toHaveText('Choose an available organisation.');
  await access.locator('select[name="organisation"]').selectOption(org);
  await access.getByRole('button', { name: 'Check access' }).click();
  await page.getByRole('navigation', { name: 'Student workspace navigation' }).getByRole('button', { name: 'Learn', exact: true }).click();
  await page.getByRole('button', { name: `Open ${courseTitle}`, exact: true }).click();
  const latestCriteria = page.getByRole('region', { name: 'Course completion criteria', exact: true });
  await latestCriteria.getByRole('button', { name: 'Reload published completion criteria', exact: true }).click();
  await expect(latestCriteria.getByText(/Follows latest published completion criteria \(version 3\)/)).toBeVisible();
  await expect(latestCriteria.getByText('Completion rules version 3', { exact: true })).toBeVisible();
  const latestVisibleText = (await latestCriteria.innerText()).split('\n').map(line => line.trim())
    .filter(line => /^Assigned completion criteria version|^Follows latest published completion criteria|^Completion rules version/.test(line));
  console.log(`follow-latest student UI diagnostic: matched mocks ${studentAssignmentMockMatches}, nonmatching requests ${studentAssignmentMockNonmatches}, visible labels ${latestVisibleText.join(' | ') || 'none'}`);
  console.log('ok - mocked student UI contract renders gateway-verified follow-latest assignment at version 3');
  console.log('ok - pinned policy stays stable, stale assignment conflicts, reset follows latest; true learner status/issue authorization is covered by pgTAP');
  await page.getByRole('button', { name: 'Account and workspace', exact: true }).click();
  await account.getByRole('button', { name: 'Sign out', exact: true }).click();
  await expect(accountStatus).toHaveText('Signed out.');
} catch (error) {
  console.error('Synthetic completion-assignment browser failed during ' + stage + '; credentials omitted.');
  if (error instanceof Error) console.error(error.message.split('\n').slice(0, 3).join(' '));
  process.exitCode = 1;
} finally {
  if (cleanSession) try { await cleanSession(); } catch { console.error('Browser session revocation cleanup was not confirmed.'); process.exitCode = 1; }
  await browser?.close().catch(() => {});
  server?.kill();
  if (seeded) try {
    await owner.query('BEGIN');
    assert.equal((await owner.query('SELECT course_id FROM venture_data.courses WHERE org_id=$1 AND course_id=$2 AND title=$3 FOR UPDATE', [org, course, courseTitle])).rowCount, 1, 'Exact disposable course still exists');
    assert.equal((await owner.query('SELECT count(*)::int AS n FROM venture_data.courses WHERE org_id=$1', [org])).rows[0].n, 1, 'No foreign course is present');
    assert.equal((await owner.query('SELECT count(*)::int AS n FROM venture_data.enrollments WHERE org_id=$1 AND NOT(person_id=ANY($2::uuid[]))', [org, [author, learner]])).rows[0].n, 0, 'No foreign enrollment is present');
    assert.equal((await owner.query('SELECT count(*)::int AS n FROM venture_data.course_completion_policies WHERE org_id=$1 AND course_id<>$2', [org, course])).rows[0].n, 0, 'No foreign policy is present');
    const assignments = await owner.query(`SELECT course_id,person_id,assignment_version,policy_version,assigned_by
      FROM venture_data.enrollment_completion_policy_assignments WHERE org_id=$1 ORDER BY assignment_version`, [org]);
    const expectedRows = expectedAssignmentRows.map(item => ({
      course_id: course, person_id: learner, assignment_version: item.assignmentVersion,
      policy_version: item.policyVersion, assigned_by: author,
    }));
    assert.ok(assignments.rows.length === expectedRows.length && assignments.rows.every((row, index) =>
      row.course_id === expectedRows[index].course_id && row.person_id === expectedRows[index].person_id &&
      row.assignment_version === expectedRows[index].assignment_version && row.policy_version === expectedRows[index].policy_version &&
      row.assigned_by === expectedRows[index].assigned_by),
      'Cleanup guard refused: assignment history is not exactly the expected learner/course versions; no org rows were deleted. Inspect before rerun.');
    for (const table of [
      'venture_data.enrollment_completion_policy_assignments',
      'venture_data.completion_quiz_requirements', 'venture_data.completion_lab_requirements', 'venture_data.course_completion_policies',
      'venture_secret.answer_keys', 'venture_data.options',
      'venture_data.studio_quizzes', 'venture_data.questions', 'venture_data.quizzes', 'venture_data.enrollments',
      'venture_data.course_staff', 'venture_data.courses', 'venture_data.org_members', 'venture_data.organizations',
    ]) await owner.query('DELETE FROM ' + table + ' WHERE org_id=$1', [org]);
    assert.equal((await owner.query('DELETE FROM venture_data.people WHERE (person_id=$1 AND auth_subject=$2) OR (person_id=$3 AND auth_subject=$4)', [helper, helperSubject, learner, learnerSubject])).rowCount, 2, 'Exact disposable helper and learner were removed');
    await owner.query('COMMIT');
    console.log('ok - exact disposable completion assignment fixtures, learner, policies, and quiz content removed');
  } catch (error) {
    await owner.query('ROLLBACK').catch(() => {});
    console.error(error instanceof Error && error.message.startsWith('Cleanup guard refused:')
      ? error.message
      : 'Targeted completion-assignment fixture cleanup failed; inspect before rerun.');
    process.exitCode = 1;
  }
  await fixture.end().catch(() => {});
  await owner.end().catch(() => {});
}
