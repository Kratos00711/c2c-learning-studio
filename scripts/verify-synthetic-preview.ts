import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { resolve } from 'node:path';
import { Client } from 'pg';
import { syntheticAdminConfig, syntheticGatewayPassword } from './synthetic-config.ts';
import { previewTotp } from './preview-totp.ts';

const adminConfig = syntheticAdminConfig();
syntheticGatewayPassword(process.env.VENTURE_DATABASE_URL ?? '');
const email = process.env.VENTURE_PREVIEW_EMAIL;
const password = process.env.VENTURE_PREVIEW_PASSWORD;
const secret = process.env.VENTURE_PREVIEW_TOTP_SECRET;
const org = process.env.VENTURE_PREVIEW_ORG;
const subject = process.env.VENTURE_PREVIEW_SUBJECT;
assert.ok(email?.startsWith('preview-') && email.endsWith('@example.test') && password && secret && org && subject);
const origin = 'http://127.0.0.1:54812';
let child: ChildProcess | undefined;
let cookie: string | undefined;
const testTitle = `Disposable editor verification ${randomUUID()}`;
const code = 'def greet(name):\n  return "Hello, " + name\n# नमस्ते';
let cleanupNeeded = false;
async function post(path: string, body: object | undefined, status: number) {
  const response = await fetch(`${origin}/api/${path}`, { method: 'POST', headers: {
    origin, 'content-type': 'application/json', 'x-venture-request': '1', ...(cookie ? { cookie } : {}),
  }, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(10000) });
  const setCookie = response.headers.get('set-cookie');
  if (setCookie) cookie = setCookie.split(';')[0];
  const payload = await response.json();
  assert.equal(response.status, status, `${path} returned ${response.status} (${typeof payload?.error === 'string' ? payload.error : 'no error code'})`);
  return payload;
}
async function resetPreviewSubmitBudget() {
  const client = new Client(adminConfig);
  try {
    await client.connect();
    await client.query("DELETE FROM venture_limits.buckets WHERE route='submit' AND subject=$1", [subject]);
  } finally { await client.end(); }
}
try {
  // Refuse an already occupied port rather than accidentally testing another server.
  try { await fetch(origin, { signal: AbortSignal.timeout(1000) }); throw new Error('Preview verification port is already occupied'); }
  catch (error) { if ((error as Error).message === 'Preview verification port is already occupied') throw error; }
  const env = { ...process.env, VENTURE_ORIGIN: origin, NEXT_TELEMETRY_DISABLED: '1' };
  for (const key of Object.keys(env)) if (key.startsWith('VENTURE_PREVIEW_') || key.startsWith('VENTURE_STAGING_')) delete env[key as keyof typeof env];
  child = spawn(process.execPath, [resolve('node_modules/next/dist/bin/next'), 'start', '-H', '127.0.0.1', '-p', '54812'], { env, stdio: 'ignore' });
  let ready = false;
  for (let i = 0; i < 50; i++) {
    if (child.exitCode !== null) throw new Error('Local verification server exited');
    try { const response = await fetch(origin, { signal: AbortSignal.timeout(1000) }); if (response.ok) { ready = true; break; } } catch { /* starting */ }
    await delay(200);
  }
  assert.ok(ready, 'Local verification server did not become ready');
  await post('auth/sign-in', { email, password }, 200);
  await post(`workspaces/student/${org}`, undefined, 200);
  await post(`workspaces/organisation/${org}`, undefined, 403);
  await post('workspaces/admin', undefined, 403);
  await post('auth/sign-out', undefined, 200);
  cookie = undefined;
  // Enrollment consumed the current TOTP; wait for a new code.
  await delay(30000 - Date.now() % 30000 + 400);
  await post('auth/sign-in', { email, password, code: previewTotp(secret) }, 200);
  await post(`workspaces/student/${org}`, undefined, 200);
  await post(`workspaces/organisation/${org}`, undefined, 200);
  await post('workspaces/admin', undefined, 200);
  await post('auth/recover', { action: 'request', email: 'not-an-email' }, 400);
  await post('auth/recover', { action: 'complete', accessToken: 'bad', refreshToken: 'bad', password: 'too short' }, 400);
  const courses = await post('workflow/courses', { orgId: org }, 200);
  assert.ok(Array.isArray(courses.result) && courses.result.length === 1, 'Preview course missing');
  const courseId = courses.result[0].courseId;
  const quizCatalog = await post('workflow/studioQuizCatalogPage', { orgId: org, courseId, after: null }, 200);
  assert.ok(Array.isArray(quizCatalog.result?.quizzes) && quizCatalog.result.quizzes.some((item: { title: string }) => item.title === 'Check your understanding'), 'Preview quiz missing from cursor catalog');
  assert.equal(quizCatalog.result.nextAfter, null, 'Short preview quiz catalog should not expose a continuation cursor');
  const labCatalog = await post('workflow/studioLabCatalogPage', { orgId: org, courseId, after: null }, 200);
  assert.ok(Array.isArray(labCatalog.result?.labs) && labCatalog.result.labs.some((item: { title: string }) => item.title === 'Introduce your project'), 'Preview lab missing from cursor catalog');
  assert.equal(labCatalog.result.nextAfter, null, 'Short preview lab catalog should not expose a continuation cursor');
  await post('workflow/studioQuizCatalogPage', { orgId: org, courseId, after: { title: 'incomplete' } }, 400);
  await post('workflow/studioLabCatalogPage', { orgId: org, courseId, after: { title: 'incomplete' } }, 400);
  const lessonCatalog = await post('workflow/studioLessonPage', { orgId: org, courseId, after: null }, 200);
  assert.ok(Array.isArray(lessonCatalog.result?.lessons) && lessonCatalog.result.lessons.some((item: { title: string }) => item.title === 'Your first lesson'), 'Preview lesson missing from cursor catalog');
  assert.equal(lessonCatalog.result.nextAfter, null, 'Short preview lesson catalog should not expose a continuation cursor');
  await post('workflow/studioLessonPage', { orgId: org, courseId, after: { unpositioned: true } }, 400);
  for (const [action, expectedTitle] of [['studioLessons', 'Your first lesson'], ['studioQuizzes', 'Check your understanding'], ['studioLabs', 'Introduce your project']]) {
    const payload = await post(`workflow/${action}`, { orgId: org, courseId }, 200);
    assert.ok(Array.isArray(payload.result) && payload.result.some((item: { title: string }) => item.title === expectedTitle), `Preview ${action} seed content missing`);
  }
  cleanupNeeded = true;
  const lab = await post('workflow/createLab', { orgId: org, courseId, title: testTitle, instructions: 'Disposable source-text verification' }, 200);
  assert.ok(typeof lab.result === 'string', 'Test lab was not created');
  const visibleLabs = await post('workflow/studentLabPage', { orgId: org, after: null }, 200);
  assert.ok(visibleLabs.result?.labs?.some((item: { labId: string }) => item.labId === lab.result), 'Enrolled preview learner cannot see the newly created lab');
  const visibleDraft = await post('workflow/labDraft', { orgId: org, labId: lab.result }, 200);
  assert.equal(visibleDraft.result?.version, 0, 'New lab does not expose an empty student draft');
  await post('auth/sign-out', undefined, 200);
  cookie = undefined;
  await post('auth/sign-in', { email, password }, 200);
  await post(`workspaces/student/${org}`, undefined, 200);
  await resetPreviewSubmitBudget();
  const initial = await post('workflow/labDraft', { orgId: org, labId: lab.result }, 200);
  assert.equal(initial.result?.version, 0);
  assert.equal(initial.result?.content, null);
  const saveBody = { orgId: org, labId: lab.result, version: 0, content: code };
  const saved = await post('workflow/saveLabDraft', saveBody, 200);
  assert.equal(saved.result?.version, 1);
  assert.equal(saved.result?.content, code);
  const retried = await post('workflow/saveLabDraft', saveBody, 200);
  assert.equal(retried.result?.version, 1);
  const conflict = await post('workflow/saveLabDraft', { ...saveBody, content: 'stale edit' }, 409);
  assert.equal(conflict.error, 'draft_conflict');
  const otherDraft = await post('workflow/labDraft', { orgId: randomUUID(), labId: lab.result }, 403);
  assert.equal(otherDraft.error, 'not_permitted', 'Unknown tenant draft reads must be denied');
  const discarded = await post('workflow/discardLabDraft', { orgId: org, labId: lab.result, version: 1 }, 200);
  assert.equal(discarded.result?.version, 2);
  assert.equal(discarded.result?.content, null);
  const discardRetry = await post('workflow/discardLabDraft', { orgId: org, labId: lab.result, version: 1 }, 200);
  assert.equal(discardRetry.result?.version, 2);
  await resetPreviewSubmitBudget();
  const savedAgain = await post('workflow/saveLabDraft', { ...saveBody, version: 2 }, 200);
  assert.equal(savedAgain.result?.version, 3);
  const versioned = { orgId: org, labId: lab.result, content: code, version: 3 };
  await post('workflow/submitVersionedLab', { ...versioned, version: 2 }, 409);
  const receipt = await post('workflow/submitVersionedLab', versioned, 200);
  assert.ok(typeof receipt.result === 'string', 'Source submission receipt missing');
  const retryReceipt = await post('workflow/submitVersionedLab', versioned, 200);
  assert.equal(retryReceipt.result, receipt.result);
  await post('workflow/submitVersionedLab', { ...versioned, content: 'changed' }, 409);
  const submittedDraft = await post('workflow/labDraft', { orgId: org, labId: lab.result }, 200);
  assert.equal(submittedDraft.result, null);
  await resetPreviewSubmitBudget();
  await post('workflow/saveLabDraft', { ...saveBody, version: 3 }, 409);
  const restored = await post('workflow/labSubmission', { orgId: org, labId: lab.result }, 200);
  assert.equal(restored.result?.submissionId, receipt.result);
  assert.equal(restored.result?.content, code);
  const otherTenant = await post('workflow/labSubmission', { orgId: randomUUID(), labId: lab.result }, 403);
  assert.equal(otherTenant.error, 'not_permitted', 'Unknown tenant submission reads must be denied');
  await post('workflow/labSubmission', { orgId: org, labId: lab.result, subject }, 400);
  const studentCookie = cookie;
  cookie = undefined;
  await post('workflow/labSubmission', { orgId: org, labId: lab.result }, 401);
  cookie = studentCookie;
  const inspector = new Client(adminConfig);
  try {
    await inspector.connect();
    const { rows } = await inspector.query('SELECT content FROM venture_data.text_lab_submissions WHERE org_id=$1 AND lab_id=$2 AND submission_id=$3', [org, lab.result, receipt.result]);
    assert.equal(rows.length, 1);
    assert.equal(rows[0].content, code, 'Submitted source was changed');
    const drafts = await inspector.query('SELECT content,version FROM venture_data.lab_drafts WHERE org_id=$1 AND lab_id=$2', [org, lab.result]);
    assert.equal(drafts.rows.length, 1);
    assert.equal(drafts.rows[0].content, null, 'Submitted draft content was not cleared');
    assert.equal(drafts.rows[0].version, 4);
  } finally { await inspector.end(); }
  await post('auth/sign-out', undefined, 200);
  console.log('Synthetic preview: roles, draft versioning, conflict, discard, source submission and cleanup verified.');
} finally {
  try {
    if (cleanupNeeded) {
      const cleanup = new Client(adminConfig);
      try {
        await cleanup.connect();
        await cleanup.query('BEGIN');
        const lab = await cleanup.query('SELECT lab_id FROM venture_data.text_labs WHERE org_id=$1 AND title=$2 FOR UPDATE', [org, testTitle]);
        assert.ok(lab.rowCount !== null && lab.rowCount <= 1, 'Ambiguous disposable lab; cleanup aborted');
        if (lab.rowCount === 1) {
          const labId = lab.rows[0].lab_id;
          const foreign = await cleanup.query(`SELECT count(*)::int AS n FROM venture_data.text_lab_submissions s JOIN venture_data.people p ON p.person_id=s.person_id
            WHERE s.org_id=$1 AND s.lab_id=$2 AND p.auth_subject<>$3`, [org, labId, subject]);
          assert.equal(foreign.rows[0].n, 0, 'Another user submitted to test lab; cleanup aborted');
          await cleanup.query('DELETE FROM venture_audit.text_lab_events WHERE org_id=$1 AND submission_id IN (SELECT submission_id FROM venture_data.text_lab_submissions WHERE org_id=$1 AND lab_id=$2)', [org, labId]);
          await cleanup.query('DELETE FROM venture_data.text_lab_submissions WHERE org_id=$1 AND lab_id=$2', [org, labId]);
          await cleanup.query('DELETE FROM venture_data.lab_drafts WHERE org_id=$1 AND lab_id=$2', [org, labId]);
          await cleanup.query('DELETE FROM venture_data.text_labs WHERE org_id=$1 AND lab_id=$2 AND title=$3', [org, labId, testTitle]);
        }
        await cleanup.query('COMMIT');
        console.log('Disposable source-submission fixture cleaned up.');
      } catch (error) { await cleanup.query('ROLLBACK').catch(() => {}); throw error; }
      finally { await cleanup.end().catch(() => {}); }
    }
  } finally { child?.kill(); }
}
