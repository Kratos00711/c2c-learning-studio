import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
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
const email = process.env.VENTURE_PREVIEW_EMAIL;
const password = process.env.VENTURE_PREVIEW_PASSWORD;
const secret = process.env.VENTURE_PREVIEW_TOTP_SECRET;
const org = process.env.VENTURE_PREVIEW_ORG;
const subject = process.env.VENTURE_PREVIEW_SUBJECT;
assert.ok(email && email.startsWith('preview-') && email.endsWith('@example.test') && password && secret && org && subject, 'Synthetic preview configuration required');
const origin = 'http://127.0.0.1:54816';
const title = `Browser lab ${randomUUID()}`;
const quizTitle = `Browser quiz ${randomUUID()}`;
const lessonTitle = `Browser lesson ${randomUUID()}`;
const quizQuestion = 'Which option completes this synthetic browser test?';
const source = 'def greet(name):\n  return "Hello, " + name\n# नमस्ते';
const starter = '# Start here\ndef greet(name):\n  pass\n';
const learner = { subject: randomUUID(), person: randomUUID(), email: `workflow-${randomUUID()}@example.test`, password: randomBytes(32).toString('base64url') };
let server: ChildProcess | undefined;
let browser: Browser | undefined;
let diagnosticPage: Page | undefined;
const serverErrors: string[] = [];
let signInRequestObserved = false;
let cleanupNeeded = false;
let stage = 'starting local browser test';

async function seedLearner(labId: string) {
  const client = new Client(config);
  try {
    await client.connect();
    await client.query('BEGIN');
    const course = await client.query('SELECT course_id FROM venture_data.text_labs WHERE org_id=$1 AND lab_id=$2 AND title=$3', [org, labId, title]);
    assert.equal(course.rowCount, 1, 'Expected only the lab created by this run');
    await client.query(`INSERT INTO auth.users(instance_id,id,aud,role,email,encrypted_password,email_confirmed_at,
      confirmation_token,recovery_token,email_change_token_new,email_change,raw_app_meta_data,created_at,updated_at)
      VALUES ('00000000-0000-0000-0000-000000000000',$1,'authenticated','authenticated',$2,
      extensions.crypt($3,extensions.gen_salt('bf',10)),now(),'','','','',
      '{"provider":"email","providers":["email"]}',now(),now())`, [learner.subject, learner.email, learner.password]);
    await client.query(`INSERT INTO auth.identities(provider_id,user_id,identity_data,provider,created_at,updated_at)
      VALUES ($1::text,$1::uuid,jsonb_build_object('sub',$1::text,'email',$2::text,'email_verified',true),'email',now(),now())`, [learner.subject, learner.email]);
    await client.query("INSERT INTO venture_data.people VALUES ($1,$2,true,now()+interval '1 day')", [learner.person, learner.subject]);
    await client.query('INSERT INTO venture_data.enrollments(org_id,course_id,person_id,active) VALUES ($1,$2,$3,true)', [org, course.rows[0].course_id, learner.person]);
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally { await client.end(); }
}

async function cleanup() {
  const client = new Client(config);
  try {
    await client.connect();
    await client.query('BEGIN');
    const lab = await client.query('SELECT lab_id FROM venture_data.text_labs WHERE org_id=$1 AND title=$2 FOR UPDATE', [org, title]);
    assert.ok(lab.rowCount !== null && lab.rowCount <= 1, 'Ambiguous disposable lab');
    if (lab.rowCount === 1) {
      const labId = lab.rows[0].lab_id;
      const foreign = await client.query(`SELECT
        (SELECT count(*) FROM venture_data.text_lab_submissions s JOIN venture_data.people p ON p.person_id=s.person_id
          WHERE s.org_id=$1 AND s.lab_id=$2 AND p.auth_subject IS DISTINCT FROM $4) +
        (SELECT count(*) FROM venture_data.lab_drafts d JOIN venture_data.people p ON p.person_id=d.person_id
          WHERE d.org_id=$1 AND d.lab_id=$2 AND p.auth_subject IS DISTINCT FROM $4) +
        (SELECT count(*) FROM venture_data.lab_starters s JOIN venture_data.people p ON p.person_id=s.published_by
          WHERE s.org_id=$1 AND s.lab_id=$2 AND p.auth_subject IS DISTINCT FROM $3) AS n`, [org, labId, subject, learner.subject]);
      assert.equal(Number(foreign.rows[0].n), 0, 'Another subject used this lab; cleanup stopped');
      const submissionsForLab = `SELECT submission_id FROM venture_data.text_lab_submissions WHERE org_id=$1 AND lab_id=$2`;
      const foreignCorrections = await client.query(`SELECT count(*)::int AS n FROM venture_data.lab_corrections c JOIN venture_data.people p ON p.person_id=c.proposed_by
        WHERE c.org_id=$1 AND c.submission_id IN (${submissionsForLab}) AND p.auth_subject IS DISTINCT FROM $3`, [org, labId, subject]);
      assert.equal(foreignCorrections.rows[0].n, 0, 'Another author used this correction; cleanup stopped');
      await client.query(`DELETE FROM venture_audit.lab_correction_events WHERE org_id=$1 AND correction_id IN (SELECT correction_id FROM venture_data.lab_corrections WHERE org_id=$1 AND submission_id IN (${submissionsForLab}))`, [org, labId]);
      await client.query(`DELETE FROM venture_data.lab_correction_rejections WHERE org_id=$1 AND submission_id IN (${submissionsForLab})`, [org, labId]);
      await client.query(`DELETE FROM venture_data.lab_correction_approvals WHERE org_id=$1 AND submission_id IN (${submissionsForLab})`, [org, labId]);
      await client.query(`DELETE FROM venture_data.lab_corrections WHERE org_id=$1 AND submission_id IN (${submissionsForLab})`, [org, labId]);
      await client.query(`DELETE FROM venture_audit.lab_review_events WHERE org_id=$1 AND submission_id IN (${submissionsForLab})`, [org, labId]);
      await client.query(`DELETE FROM venture_data.lab_grade_releases WHERE org_id=$1 AND submission_id IN (${submissionsForLab})`, [org, labId]);
      await client.query(`DELETE FROM venture_data.lab_reviews WHERE org_id=$1 AND submission_id IN (${submissionsForLab})`, [org, labId]);
      await client.query('DELETE FROM venture_audit.text_lab_events WHERE org_id=$1 AND submission_id IN (SELECT submission_id FROM venture_data.text_lab_submissions WHERE org_id=$1 AND lab_id=$2)', [org, labId]);
      await client.query('DELETE FROM venture_data.text_lab_submissions WHERE org_id=$1 AND lab_id=$2', [org, labId]);
      await client.query('DELETE FROM venture_data.lab_drafts WHERE org_id=$1 AND lab_id=$2', [org, labId]);
      await client.query('DELETE FROM venture_data.lab_test_cases WHERE org_id=$1 AND lab_id=$2', [org, labId]);
      await client.query('DELETE FROM venture_data.lab_starters WHERE org_id=$1 AND lab_id=$2', [org, labId]);
      const removed = await client.query('DELETE FROM venture_data.text_labs WHERE org_id=$1 AND lab_id=$2 AND title=$3', [org, labId, title]);
      assert.equal(removed.rowCount, 1);
    }
    const quiz = await client.query('SELECT quiz_id FROM venture_data.studio_quizzes WHERE org_id=$1 AND title=$2 FOR UPDATE', [org, quizTitle]);
    assert.ok(quiz.rowCount !== null && quiz.rowCount <= 1, 'Ambiguous disposable quiz');
    if (quiz.rowCount === 1) {
      const quizId = quiz.rows[0].quiz_id;
      const foreign = await client.query(`SELECT count(*)::int AS n FROM venture_data.attempts a
        JOIN venture_data.people p ON p.person_id=a.person_id
        WHERE a.org_id=$1 AND a.quiz_id=$2 AND p.auth_subject IS DISTINCT FROM $3`, [org, quizId, learner.subject]);
      assert.equal(foreign.rows[0].n, 0, 'Another subject attempted this quiz; cleanup stopped');
      await client.query('DELETE FROM venture_audit.submission_events WHERE org_id=$1 AND attempt_id IN (SELECT attempt_id FROM venture_data.attempts WHERE org_id=$1 AND quiz_id=$2)', [org, quizId]);
      await client.query('DELETE FROM venture_secret.graded_answers WHERE org_id=$1 AND quiz_id=$2', [org, quizId]);
      await client.query('DELETE FROM venture_data.attempts WHERE org_id=$1 AND quiz_id=$2', [org, quizId]);
      await client.query('DELETE FROM venture_data.studio_quizzes WHERE org_id=$1 AND quiz_id=$2 AND title=$3', [org, quizId, quizTitle]);
      await client.query('DELETE FROM venture_secret.answer_keys WHERE org_id=$1 AND quiz_id=$2', [org, quizId]);
      await client.query('DELETE FROM venture_data.options WHERE org_id=$1 AND quiz_id=$2', [org, quizId]);
      await client.query('DELETE FROM venture_data.questions WHERE org_id=$1 AND quiz_id=$2', [org, quizId]);
      const removed = await client.query('DELETE FROM venture_data.quizzes WHERE org_id=$1 AND quiz_id=$2', [org, quizId]);
      assert.equal(removed.rowCount, 1);
    }
    const lesson = await client.query('SELECT lesson_id FROM venture_data.course_lessons WHERE org_id=$1 AND title=$2 FOR UPDATE', [org, lessonTitle]);
    assert.ok(lesson.rowCount !== null && lesson.rowCount <= 1, 'Ambiguous disposable lesson');
    if (lesson.rowCount === 1) {
      const lessonId = lesson.rows[0].lesson_id;
      const foreign = await client.query(`SELECT
        (SELECT count(*) FROM venture_data.lesson_progress lp JOIN venture_data.people p ON p.person_id=lp.person_id
          WHERE lp.org_id=$1 AND lp.lesson_id=$2 AND p.auth_subject IS DISTINCT FROM $4) +
        (SELECT count(*) FROM venture_audit.lesson_publication_events e JOIN venture_data.people p ON p.person_id=e.actor
          WHERE e.org_id=$1 AND e.lesson_id=$2 AND p.auth_subject IS DISTINCT FROM $3) AS n`, [org, lessonId, subject, learner.subject]);
      assert.equal(Number(foreign.rows[0].n), 0, 'Another subject used this lesson; cleanup stopped');
      await client.query('DELETE FROM venture_audit.lesson_events WHERE org_id=$1 AND lesson_id=$2', [org, lessonId]);
      await client.query('DELETE FROM venture_data.lesson_progress WHERE org_id=$1 AND lesson_id=$2', [org, lessonId]);
      await client.query('DELETE FROM venture_audit.lesson_publication_events WHERE org_id=$1 AND lesson_id=$2', [org, lessonId]);
      const removed = await client.query('DELETE FROM venture_data.course_lessons WHERE org_id=$1 AND lesson_id=$2 AND title=$3', [org, lessonId, lessonTitle]);
      assert.equal(removed.rowCount, 1);
    }
    await client.query('DELETE FROM venture_data.enrollments WHERE org_id=$1 AND person_id=$2', [org, learner.person]);
    await client.query('DELETE FROM venture_limits.buckets WHERE subject=$1', [learner.subject]);
    await client.query('DELETE FROM venture_data.people WHERE person_id=$1 AND auth_subject=$2', [learner.person, learner.subject]);
    await client.query('DELETE FROM auth.users WHERE id=$1 AND email=$2', [learner.subject, learner.email]);
    await client.query('COMMIT');
    console.log('ok - disposable browser lesson and assessment fixtures cleaned up');
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    const detail = error as { code?: unknown };
    console.error('Synthetic lab cleanup classification:', typeof detail?.code === 'string' && /^[0-9A-Z]{5}$/.test(detail.code) ? detail.code : 'unknown');
    throw error;
  } finally { await client.end().catch(() => {}); }
}

try {
  try { await fetch(origin, { signal: AbortSignal.timeout(1000) }); throw new Error('Browser test port occupied'); }
  catch (error) { if ((error as Error).message === 'Browser test port occupied') throw error; }
  const env = { ...process.env, VENTURE_ORIGIN: origin, NEXT_TELEMETRY_DISABLED: '1' };
  for (const key of Object.keys(env)) if (key.startsWith('VENTURE_PREVIEW_') || key.startsWith('VENTURE_STAGING_')) delete env[key as keyof typeof env];
  server = spawn(process.execPath, [resolve('node_modules/next/dist/bin/next'), 'start', '-H', '127.0.0.1', '-p', '54816'], { env, stdio: ['ignore', 'ignore', 'pipe'] });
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
  const staffPage = await context.newPage();
  let page = staffPage;
  diagnosticPage = page;
  page.setDefaultTimeout(12000);
  page.on('request', request => {
    if (request.url() === origin + '/api/auth/sign-in' && request.method() === 'POST') signInRequestObserved = true;
  });
  page.on('response', response => {
    const url = new URL(response.url());
    if (url.origin === origin && response.status() >= 500 && /^\/api\/(?:auth|workflow)\/[A-Za-z0-9-]+$/.test(url.pathname)) {
      serverErrors.push(`${url.pathname} HTTP ${response.status()}`);
      if (serverErrors.length > 10) serverErrors.shift();
    }
    if (new URL(response.url()).pathname === '/api/auth/sign-in' && !response.ok())
      console.error(`Synthetic browser sign-in returned HTTP ${response.status()}.`);
  });
  await page.goto(origin + '/studio');
  const account = page.getByRole('region', { name: 'Workspace access' });
  const access = account.locator('[data-account-status]');
  stage = 'staff MFA sign-in';
  for (let attempt = 0; attempt < 2; attempt++) {
    // A fresh window avoids replaying a code used by another preview test.
    await delay(30_000 - Date.now() % 30_000 + 500);
    stage = 'entering staff sign-in fields';
    await account.getByLabel('Email', { exact: true }).fill(email);
    await account.getByLabel('Password', { exact: true }).fill(password);
    await account.getByLabel('Authenticator code for staff and admins').fill(previewTotp(secret));
    const form = account.locator('form[action="/api/auth/sign-in"]');
    assert.ok(await form.evaluate(node => (node as HTMLFormElement).checkValidity()), 'Staff sign-in form is valid');
    stage = 'submitting staff credentials and waiting for the sign-in response';
    signInRequestObserved = false;
    const [response] = await Promise.all([
      page.waitForResponse(response => response.url() === origin + '/api/auth/sign-in' &&
        response.request().method() === 'POST', { timeout: 35_000 }),
      account.getByRole('button', { name: 'Sign in', exact: true }).click(),
    ]);
    if (attempt === 0 && response.status() === 503) {
      console.log('note - Auth temporarily unavailable; retrying once with a fresh code');
      continue;
    }
    assert.equal(response.status(), 200, 'Staff sign-in HTTP status');
    break;
  }
  stage = 'waiting for the signed-in account status';
  await expect(access).toHaveText('Signed in.', { timeout: 20000 });
  stage = 'opening organisation workspace';
  const workspaceForm = account.locator('form').filter({ has: page.getByRole('heading', { name: 'Check workspace access' }) });
  const workspace = workspaceForm.getByRole('combobox').first();
  const organisation = workspaceForm.locator('select[name="organisation"]');
  async function workspaceRead(button: string, path: string) {
    for (let attempt = 0; attempt < 2; attempt++) {
      const [response] = await Promise.all([
        page.waitForResponse(response => new URL(response.url()).pathname === path && response.request().method() === 'POST', { timeout: 35_000 }),
        page.getByRole('button', { name: button, exact: true }).click(),
      ]);
      if (attempt === 0 && response.status() === 503 && (await response.json()).error === 'temporarily_unavailable') {
        console.log('note - workspace read temporarily unavailable; retrying once');
        continue;
      }
      assert.equal(response.status(), 200, 'Workspace read HTTP status');
      return;
    }
  }
  stage = 'discovering organisation workspace';
  await workspace.selectOption('organisation');
  await workspaceRead('Find my organisations', '/api/workspaces/list');
  await expect(access).toHaveText('Choose an available organisation.', { timeout: 20_000 });
  await organisation.selectOption(org);
  stage = 'checking organisation workspace access';
  await workspaceRead('Check access', '/api/workspaces/organisation/' + org);
  await expect(page.getByRole('heading', { name: 'Your studio' })).toBeVisible({ timeout: 20_000 });
  stage = 'opening organisation build screen';
  await page.getByRole('navigation', { name: 'Organisation workspace navigation' }).getByRole('button', { name: 'Build' }).click();
  await expect(page.getByRole('heading', { name: 'Course studio' })).toBeVisible();
  stage = 'loading assigned organisation courses';
  await workspaceRead('Load my courses', '/api/workflow/studioCoursePage');
  await expect(page.getByLabel('Lab title', { exact: true })).toBeVisible({ timeout: 20000 });
  stage = 'filling the disposable quiz';
  await page.getByLabel('Quiz title').fill(quizTitle);
  await page.getByLabel('Question', { exact: true }).fill(quizQuestion);
  await page.getByLabel('Option A', { exact: true }).fill('The first option');
  await page.getByLabel('Option B', { exact: true }).fill('The second option');
  await page.getByLabel('Correct option').selectOption('0');
  cleanupNeeded = true;
  stage = 'publishing disposable quiz';
  await page.getByRole('button', { name: 'Publish quiz', exact: true }).click();
  await expect(page.locator('section[aria-label="Course studio"] > p[role="status"]')).toHaveText('Quiz published for enrolled students.', { timeout: 20000 });
  stage = 'publishing disposable lesson';
  await page.getByLabel('Lesson title').fill(lessonTitle);
  await page.getByLabel('Lesson content').fill('Disposable synthetic lesson content.');
  await page.getByRole('button', { name: 'Publish lesson', exact: true }).click();
  await expect(page.locator('section[aria-label="Course studio"] > p[role="status"]')).toHaveText('Lesson published.', { timeout: 20000 });
  await page.getByLabel('Lab title', { exact: true }).fill(title);
  await page.getByLabel('Instructions', { exact: true }).fill('Disposable synthetic browser test.');
  await page.getByLabel('Starter language').selectOption('python');
  await page.getByLabel('Starter code (optional)').fill(starter);
  await page.getByRole('button', { name: 'Add test case' }).click();
  const sampleCase = page.getByRole('group', { name: 'Test case 1' });
  await sampleCase.getByLabel('Case label').fill('Public example');
  await sampleCase.getByLabel('Case input').fill('hello\n');
  await sampleCase.getByLabel('Expected output').fill('world\n');
  await page.getByRole('button', { name: 'Add test case' }).click();
  const privateCase = page.getByRole('group', { name: 'Test case 2' });
  await privateCase.getByLabel('Case label').fill('Private synthetic case');
  await privateCase.getByLabel('Case input').fill('private synthetic input');
  await privateCase.getByLabel('Expected output').fill('private synthetic output');
  await privateCase.getByLabel('Case visibility').selectOption('private');
  const authorCaseA11y = await new AxeBuilder({ page }).include('fieldset').withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  assert.deepEqual(authorCaseA11y.violations.map(violation => violation.id), []);
  const invalidCaseStatus = await page.evaluate(async ({ orgId, courseId }) => {
    const response = await fetch('/api/workflow/createCodeLabWithCases', { method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Venture-Request': '1' },
      body: JSON.stringify({ orgId, courseId, title: 'Invalid', instructions: 'Invalid', language: 'python', starterCode: '',
        cases: [{ label: 'Bad', input: '', expected: '', visibility: 'sample', actor: 'forged' }] }) });
    return response.status;
  }, { orgId: org, courseId: randomUUID() });
  assert.equal(invalidCaseStatus, 400);
  cleanupNeeded = true;
  stage = 'publishing disposable lab';
  const createLabResponse = page.waitForResponse(response => new URL(response.url()).pathname === '/api/workflow/createCodeLabWithCases');
  await page.getByRole('button', { name: 'Publish text lab' }).click();
  const created = await (await createLabResponse).json();
  assert.ok(typeof created.result === 'string');
  const labId = created.result as string;
  await expect(page.locator('section[aria-label="Course studio"] > p[role="status"]')).toHaveText('Lab published for enrolled students.', { timeout: 20000 });
  await page.getByRole('button', { name: 'Load quizzes and labs' }).click();
  const studioLab = page.locator('section').filter({ has: page.getByRole('heading', { name: `Lab: ${title}`, exact: true }) }).last();
  await studioLab.getByRole('button', { name: 'Load lab starter' }).click();
  await expect(studioLab.getByText('Starter language: python')).toBeVisible();
  await expect(studioLab.locator('pre')).toHaveText(starter);
  await studioLab.getByRole('button', { name: 'Load lab test cases' }).click();
  const studioCases = studioLab.getByRole('region', { name: 'Published lab test cases' });
  await expect(studioCases.getByText('Public example · sample')).toBeVisible();
  await expect(studioCases.getByText('Private synthetic case · private')).toBeVisible();
  console.log('ok - staff published and inspected starter and sample/private cases');
  console.log('ok - staff published disposable lesson, quiz and lab through browser');
  stage = 'creating a separate synthetic learner';
  await seedLearner(labId);
  const studentContext = await browser.newContext();
  await studentContext.route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
  page = await studentContext.newPage();
  diagnosticPage = page;
  page.setDefaultTimeout(12000);
  await page.goto(origin + '/studio');
  const studentAccount = page.getByRole('region', { name: 'Workspace access' });
  const studentAccess = studentAccount.locator('[data-account-status]');
  stage = 'signing in as the disposable learner';
  await studentAccount.getByLabel('Email', { exact: true }).fill(learner.email);
  await studentAccount.getByLabel('Password', { exact: true }).fill(learner.password);
  await studentAccount.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(studentAccess).toHaveText('Signed in.', { timeout: 20_000 });
  stage = 'discovering student organisations';
  await page.getByRole('button', { name: 'Find my organisations' }).click();
  await expect(studentAccess).toHaveText('Choose an available organisation.');
  stage = 'confirming student workspace access';
  await studentAccount.locator('select[name="organisation"]').selectOption(org);
  await page.getByRole('button', { name: 'Check access' }).click();
  const nav = page.getByRole('navigation', { name: 'Student workspace navigation' });
  await expect(nav).toBeVisible({ timeout: 20000 });
  stage = 'student reads and marks lesson';
  await nav.getByRole('button', { name: 'Learn' }).click();
  await page.getByRole('button', { name: 'Open Getting started with c2c' }).click({ timeout: 20000 });
  await page.getByRole('button', { name: `Open ${lessonTitle}` }).click({ timeout: 20000 });
  await expect(page.getByText('Disposable synthetic lesson content.')).toBeVisible();
  await page.getByRole('button', { name: 'Mark complete', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Self-marked complete' })).toBeDisabled({ timeout: 20000 });
  console.log('ok - student read and self-marked a lesson through browser');
  await nav.getByRole('button', { name: 'Practice' }).click();
  stage = 'student submits disposable quiz';
  const quizListResponse = page.waitForResponse(response => new URL(response.url()).pathname === '/api/workflow/studentQuizPage');
  await page.getByRole('button', { name: 'Load my quizzes' }).click();
  const initialQuizList = await (await quizListResponse).json();
  const initialQuiz = initialQuizList.result.quizzes.find((item: { title: string }) => item.title === quizTitle);
  assert.equal(initialQuiz?.status, 'not_started'); assert.equal(initialQuiz?.receipt, null);
  assert.deepEqual(Object.keys(initialQuiz).sort(), ['courseTitle', 'deadline', 'edition', 'quizId', 'receipt', 'rootQuizId', 'serverTime', 'status', 'submittedAt', 'title'].sort());
  assert.equal(initialQuiz.edition, 1); assert.equal(initialQuiz.rootQuizId, initialQuiz.quizId);
  const foreignQuizStatus = await page.evaluate(async orgId => {
    const response = await fetch('/api/workflow/studentQuizPage', { method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Venture-Request': '1' }, body: JSON.stringify({ orgId, after: null }) });
    return { status: response.status, payload: await response.json() };
  }, randomUUID());
  assert.equal(foreignQuizStatus.status, 200); assert.deepEqual(foreignQuizStatus.payload.result, { quizzes: [], nextAfter: null });
  const quiz = page.locator('li').filter({ hasText: quizTitle });
  await expect(quiz).toBeVisible({ timeout: 20000 });
  await expect(quiz.getByText('Not started', { exact: true })).toBeVisible();
  await quiz.getByRole('button', { name: 'Open quiz' }).click();
  await expect(page.getByText(quizQuestion, { exact: true })).toBeVisible();
  await expect(quiz.getByText('In progress', { exact: false })).toBeVisible();
  await page.getByLabel('The first option').check();
  const submitQuizResponse = page.waitForResponse(response => new URL(response.url()).pathname === '/api/quiz/submissions');
  await page.getByRole('button', { name: 'Submit answer' }).click();
  const submittedQuiz = await (await submitQuizResponse).json();
  assert.ok(typeof submittedQuiz.receipt === 'string');
  const workflowStatus = page.locator('section[aria-label="Enrolled quizzes"] > p[role="status"]');
  await expect(workflowStatus).toContainText('Answer submitted. Receipt', { timeout: 20000 });
  console.log('ok - student opened and submitted quiz through browser');
  stage = 'student opens disposable lab';
  await page.getByRole('button', { name: 'Load my labs' }).click();
  const lab = page.locator('form').filter({ has: page.getByRole('heading', { name: title, exact: true }) });
  await expect(lab).toBeVisible({ timeout: 20000 });
  const foreignSample = await page.evaluate(async ({ orgId, labId }) => {
    const response = await fetch('/api/workflow/studentLabSamples', { method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Venture-Request': '1' }, body: JSON.stringify({ orgId, labId }) });
    return { status: response.status, payload: await response.json() };
  }, { orgId: randomUUID(), labId });
  assert.equal(foreignSample.status, 200); assert.equal(foreignSample.payload.result, null);
  const sampleResponse = page.waitForResponse(response => new URL(response.url()).pathname === '/api/workflow/studentLabSamples');
  await lab.getByRole('button', { name: 'Load sample test cases' }).click();
  const samplePayload = await (await sampleResponse).json();
  assert.deepEqual(samplePayload.result, [{ label: 'Public example', input: 'hello\n', expected: 'world\n' }]);
  const sampleCases = lab.getByRole('region', { name: 'Sample test cases' });
  await expect(sampleCases.getByText('Public example', { exact: true })).toBeVisible();
  await expect(sampleCases.getByText('Private synthetic case')).toHaveCount(0);
  await sampleCases.getByText('Public example', { exact: true }).click();
  const sampleA11y = await new AxeBuilder({ page }).include('[aria-label="Sample test cases"]').withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  assert.deepEqual(sampleA11y.violations.map(violation => violation.id), []);
  console.log('ok - student receives only sample case data; private case is absent from response');
  // Simulate a starter-read outage: the existing draft editor must remain usable.
  await page.route('**/api/workflow/studentLabStarter', route => route.fulfill({ status: 503, contentType: 'application/json', body: '{"error":"temporarily_unavailable"}' }));
  await lab.getByRole('button', { name: 'Open editor / load draft' }).click();
  await expect(workflowStatus).toContainText('starter code is temporarily unavailable', { timeout: 20000 });
  await expect(lab.getByLabel('Your submission')).toBeVisible();
  await page.unroute('**/api/workflow/studentLabStarter');
  await page.route('**/api/workflow/studentLabStarter', route => route.fulfill({ status: 401, contentType: 'application/json', body: '{"error":"unauthorized"}' }));
  await lab.getByRole('button', { name: 'Reload saved draft' }).click();
  await expect(workflowStatus).toHaveText('Sign in again to continue.', { timeout: 20000 });
  await page.unroute('**/api/workflow/studentLabStarter');
  await lab.getByRole('button', { name: 'Reload saved draft' }).click();
  await expect(lab.getByLabel('Editor language')).toHaveValue('python', { timeout: 20000 });
  await lab.getByRole('button', { name: 'Insert starter code' }).click();
  await expect(lab.getByLabel('Your submission')).toHaveValue(starter);
  await lab.getByLabel('Your submission').fill(source);
  page.once('dialog', dialog => dialog.dismiss());
  await lab.getByRole('button', { name: 'Insert starter code' }).click();
  await expect(lab.getByLabel('Your submission')).toHaveValue(source);
  stage = 'saving and reloading draft';
  await lab.getByRole('button', { name: 'Save draft' }).click();
  await expect(workflowStatus).toHaveText('Draft saved.', { timeout: 20000 });
  await lab.getByRole('button', { name: 'Reload saved draft' }).click();
  await expect(workflowStatus).toHaveText('Saved draft loaded.', { timeout: 20000 });
  await expect(lab.getByLabel('Your submission')).toHaveValue(source);
  stage = 'submitting lab';
  await lab.getByRole('button', { name: 'Submit lab', exact: true }).click();
  await expect(workflowStatus).toContainText('Lab submitted. Receipt', { timeout: 20000 });
  await expect(lab.getByLabel('Your submission')).toHaveAttribute('readonly', '');
  console.log('ok - student saved, reloaded and submitted lab source through browser');
  stage = 'restoring receipt after page reload';
  await page.reload();
  await page.getByRole('button', { name: 'Find my organisations' }).click();
  await expect(studentAccess).toHaveText('Choose an available organisation.');
  await page.getByRole('button', { name: 'Check access' }).click();
  stage = 'restoring lesson progress after reload';
  await nav.getByRole('button', { name: 'Learn' }).click();
  await page.getByRole('button', { name: 'Open Getting started with c2c' }).click({ timeout: 20000 });
  const lessonRow = page.getByRole('listitem').filter({ hasText: lessonTitle });
  await expect(lessonRow.getByText('Self-marked complete')).toBeVisible({ timeout: 20000 });
  stage = 'restoring quiz status after reload';
  await nav.getByRole('button', { name: 'Practice' }).click();
  const restoredQuizResponse = page.waitForResponse(response => new URL(response.url()).pathname === '/api/workflow/studentQuizPage');
  await page.getByRole('button', { name: 'Load my quizzes' }).click();
  const restoredQuizList = await (await restoredQuizResponse).json();
  const restoredQuiz = restoredQuizList.result.quizzes.find((item: { title: string }) => item.title === quizTitle);
  assert.equal(restoredQuiz?.status, 'submitted'); assert.equal(restoredQuiz?.receipt, submittedQuiz.receipt);
  await expect(quiz.getByRole('button', { name: 'Submitted', exact: true })).toBeDisabled({ timeout: 20000 });
  await expect(quiz.getByText('Receipt:', { exact: false })).toBeVisible();
  await expect(quiz.getByText('Submitted', { exact: false }).first()).toBeVisible();
  stage = 'restoring lab receipt after reload';
  await page.getByRole('button', { name: 'Load my labs' }).click();
  await expect(lab).toBeVisible({ timeout: 20000 });
  await lab.getByRole('button', { name: 'Load my submitted work' }).click();
  await expect(lab.getByLabel('Your submission')).toHaveValue(source, { timeout: 20000 });
  await expect(lab.getByText('Receipt:', { exact: false })).toBeVisible();
  console.log('ok - submitted source and receipt restored after browser reload');

  const feedback = page.getByRole('region', { name: 'Released lab feedback' });
  const feedbackText = 'The synthetic submission demonstrates the requested behaviour.';
  const feedbackCard = feedback.getByRole('listitem').filter({ has: page.getByRole('heading', { name: title, exact: true }) });
  stage = 'staff saves the disposable review';
  diagnosticPage = staffPage;
  await staffPage.getByRole('navigation', { name: 'Organisation workspace navigation' }).getByRole('button', { name: 'Review' }).click();
  await staffPage.getByRole('searchbox', { name: 'Search all lab titles or student IDs', exact: true }).fill(title);
  await staffPage.getByLabel('Search status', { exact: true }).selectOption('needs_review');
  await staffPage.getByRole('button', { name: 'Load submissions' }).click();
  const reviewCard = staffPage.getByRole('heading', { name: title, exact: true }).locator('..');
  await expect(reviewCard).toBeVisible();
  console.log('ok - staff finds the real submitted lab with server-side title and needs-review filters');
  await reviewCard.getByLabel('Score out of 100').fill('87');
  await reviewCard.getByLabel('Feedback').fill(feedbackText);
  await expect(staffPage.locator('form').filter({ has: staffPage.getByRole('heading', { name: 'Lab reviews' }) }).locator('select[name="courseId"]')).toBeDisabled();
  staffPage.once('dialog', dialog => dialog.dismiss());
  await staffPage.getByRole('button', { name: 'Load submissions' }).click();
  await expect(reviewCard.getByLabel('Feedback')).toHaveValue(feedbackText);
  await staffPage.getByRole('button', { name: 'Account and workspace' }).click();
  staffPage.once('dialog', dialog => dialog.dismiss());
  await account.getByRole('button', { name: 'Sign out', exact: true }).click();
  await expect(reviewCard.getByLabel('Feedback')).toHaveValue(feedbackText);
  await staffPage.getByRole('button', { name: 'Account and workspace' }).click();
  const reviewStatus = staffPage.getByLabel('Review status');
  await reviewStatus.selectOption('released');
  await expect(reviewCard).toBeHidden();
  await reviewStatus.selectOption('needs_review');
  await expect(reviewCard).toBeVisible();
  await expect(reviewCard.getByLabel('Score out of 100')).toHaveValue('87');
  await expect(reviewCard.getByLabel('Feedback')).toHaveValue(feedbackText);
  await staffPage.getByLabel('Search lab or student ID').fill('no matching lab');
  await expect(reviewCard).toBeHidden();
  await staffPage.getByLabel('Search lab or student ID').fill(title);
  await expect(reviewCard).toBeVisible();
  await reviewCard.getByRole('button', { name: 'Save review' }).click();
  await expect(reviewCard).toBeHidden();
  await reviewStatus.selectOption('awaiting_release');
  await expect(reviewCard).toBeVisible();
  await expect(reviewCard.getByRole('button', { name: 'Release grade' })).toBeEnabled({ timeout: 20_000 });

  stage = 'student feedback excludes the unreleased review';
  diagnosticPage = page;
  await nav.getByRole('button', { name: 'Feedback' }).click();
  await expect(feedback.getByRole('button', { name: 'Refresh feedback' })).toBeEnabled({ timeout: 20_000 });
  await expect(feedbackCard).toHaveCount(0);

  stage = 'staff releases the disposable grade';
  diagnosticPage = staffPage;
  await reviewCard.getByRole('button', { name: 'Release grade' }).click();
  await expect(reviewCard).toBeHidden();
  await reviewStatus.selectOption('released');
  await expect(reviewCard).toBeVisible();
  await expect(reviewCard.getByRole('button', { name: 'Released', exact: true })).toBeDisabled({ timeout: 20_000 });

  stage = 'real correction proposal and uncertain response retry';
  await delay(60_000 - Date.now() % 60_000 + 1000);
  await reviewCard.getByLabel('Corrected score').fill('91');
  await reviewCard.getByLabel('Corrected feedback').fill('Updated synthetic feedback');
  await reviewCard.getByLabel('Reason for correction').fill('Synthetic review adjustment');
  staffPage.once('dialog', dialog => dialog.dismiss());
  await staffPage.getByRole('button', { name: 'Load submissions' }).click();
  await expect(reviewCard.getByLabel('Reason for correction')).toHaveValue('Synthetic review adjustment');
  const proposalIds: string[] = [];
  await staffPage.route('**/api/workflow/proposeCorrection', async route => {
    proposalIds.push(route.request().postDataJSON().correctionId);
    if (proposalIds.length === 1) {
      const response = await route.fetch();
      assert.equal(response.status(), 200);
      await route.fulfill({ status: 503, json: { error: 'temporarily_unavailable' } });
    } else await route.continue();
  });
  await reviewCard.getByRole('button', { name: 'Propose correction' }).click();
  await expect(reviewCard.getByRole('button', { name: 'Retry same correction' })).toBeEnabled({ timeout: 25_000 });
  await expect(reviewCard.getByLabel('Reason for correction')).toHaveAttribute('readonly', '');
  await reviewCard.getByRole('button', { name: 'Retry same correction' }).click();
  await expect(reviewCard.getByText('Proposed score 91/100')).toBeVisible({ timeout: 25_000 });
  assert.equal(proposalIds.length, 2);
  assert.equal(proposalIds[0], proposalIds[1]);
  await staffPage.unroute('**/api/workflow/proposeCorrection');
  await reviewCard.getByLabel('Reason for rejection').fill('Please reassess');
  await expect(reviewCard.getByRole('button', { name: 'Approve correction' })).toBeDisabled();
  staffPage.once('dialog', dialog => dialog.dismiss());
  await reviewCard.getByRole('button', { name: 'Load corrections' }).click();
  await expect(reviewCard.getByLabel('Reason for rejection')).toHaveValue('Please reassess');
  await reviewCard.getByLabel('Reason for rejection').fill('');
  console.log('ok - real correction proposal survives an uncertain response and rejection text is guarded');

  stage = 'student opens released feedback and the submitted source';
  diagnosticPage = page;
  await feedback.getByRole('button', { name: 'Refresh feedback' }).click();
  await expect(feedbackCard.getByText('Score 87/100')).toBeVisible({ timeout: 20_000 });
  await expect(feedbackCard.getByText(feedbackText)).toBeVisible();
  await feedbackCard.getByRole('button', { name: 'View submitted work' }).click();
  await expect(feedbackCard.locator('pre')).toHaveText(source, { timeout: 20_000 });
  await expect(feedbackCard.getByText('Receipt:', { exact: false })).toBeVisible();
  const feedbackA11y = await new AxeBuilder({ page }).include('section[aria-label="Released lab feedback"]')
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  assert.deepEqual(feedbackA11y.violations.map(violation => violation.id), []);
  console.log('ok - reviewer filters submissions without losing input; feedback hides unreleased reviews and shows released work');

  await page.getByRole('button', { name: 'Account and workspace' }).click();
  await page.getByRole('button', { name: 'Sign out', exact: true }).click();
  await expect(studentAccess).toHaveText('Signed out.');
  await staffPage.getByRole('button', { name: 'Account and workspace' }).click();
  await account.getByRole('button', { name: 'Sign out', exact: true }).click();
  await expect(access).toHaveText('Signed out.');
} catch (error) {
  const kind = error instanceof Error && /timeout/i.test(error.message) ? 'timeout' : 'assertion or service error';
  if (error instanceof Error && !stage.includes('sign-in') && !stage.includes('credentials')) console.error('Browser workflow assertion:', error.message.split('\n').slice(0, 3).join(' '));
  console.error(`Synthetic browser lab test failed during ${stage} (${kind}); credentials and traces are not recorded.`);
  if (stage.includes('sign-in response')) console.error(`Browser sent sign-in request: ${signInRequestObserved ? 'yes' : 'no'}`);
  if (serverErrors.length) console.error('Recent 5xx routes (may include deliberate fault injection): ' + serverErrors.join(', '));
  const alerts = await diagnosticPage?.locator('[role="alert"]').allTextContents().catch(() => []);
  for (const alert of alerts ?? []) {
    if (/temporarily unavailable/i.test(alert)) console.error('Observed UI error: temporarily unavailable');
    else if (/too many requests/i.test(alert)) console.error('Observed UI error: rate limited');
    else if (/permission/i.test(alert)) console.error('Observed UI error: permission denied');
  }
  process.exitCode = 1;
} finally {
  await browser?.close().catch(() => {});
  server?.kill();
  if (cleanupNeeded) try { await cleanup(); } catch { console.error('Targeted synthetic browser lab cleanup failed; inspect fixture before rerunning.'); process.exitCode = 1; }
}
