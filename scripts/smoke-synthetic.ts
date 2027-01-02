import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { Client } from 'pg';
import { syntheticAdminConfig, syntheticAuthOrigin, syntheticGatewayPassword } from './synthetic-config.ts';
import { onboard } from './onboarding-operations.ts';
import { lessonRevisionsEnabled } from '../app/lesson-revisions.ts';

const testEmail = 'v42-student@example.test';
const appOrigin = 'http://127.0.0.1:54810';
const [person, ownOrg, otherOrg, course, quiz, question, option, attempt] =
  Array.from({ length: 8 }, () => randomUUID());
let activeStep = 'initial synthetic setup';
const workflow = process.argv.includes('--workflow');
if(workflow)assert.equal(lessonRevisionsEnabled,true,'Full workflow regression requires the revision-aware app build');
const learner = { subject: randomUUID(), person: randomUUID(), email: 'workflow-' + randomUUID() + '@example.test',
  password: randomBytes(32).toString('base64url') };
const approver = { subject: randomUUID(), person: randomUUID(), email: 'workflow-' + randomUUID() + '@example.test',
  password: randomBytes(32).toString('base64url') };

const regressionReads = new Set([
  'workflow/cohortPage','workflow/cohortMembers','workflow/cohortTimetable','workflow/studentCohorts','workflow/studentCohortTimetable',
  'workflow/courseStaffPage','workflow/courseStaffCandidatePage','workflow/courseStaffHistoryPage',
  'workflow/courseProgressPageV2','workflow/studentCourseLessonPageV2','workflow/studentCourseLessonSearchPageV1','workflow/studentDashboardLessonPage',
  'workflow/studentQuizPage','workflow/studentQuizAttemptHistoryPage','workflow/studentLabPage','workflow/studentLabGradePage','workflow/studentNotificationsPage',
  'workflow/staffCompletionLearners','workflow/staffCompletionStatus','workflow/staffCompletionRecord','workflow/staffCompletionHistory',
  'workflow/completionStatus','workflow/completionRecord','workflow/completionRecordHistory',
  'workflow/quizGradeReviewPage','workflow/studentQuizGradePage',
  'workflow/completionPolicy','workflow/completionPolicyHistory','workflow/studentCompletionPolicy',
  'workflow/quizRevisionEdition', 'workflow/labRevisionEdition',
  'quiz/options', 'workspaces/list', 'workflow/adminOrganisations', 'workflow/adminOrganisationPage', 'workflow/adminStatusHistory', 'workflow/studioCoursePage', 'workflow/candidates', 'workflow/candidatePage',
  'workflow/corrections', 'workflow/courseProgress', 'workflow/courseProgressV2', 'workflow/courses',
  'workflow/labDraft', 'workflow/labGrades', 'workflow/labSubmission', 'workflow/labs',
  'workflow/lessonRevisionHistory', 'workflow/lessonRevisionHistoryPage', 'workflow/lessonRevisionState', 'workflow/lessons',
  'workflow/labRevisionState', 'workflow/labRevisionHistory', 'workflow/studioLabsV2', 'workflow/labsV2', 'workflow/reviewSearchPageV2', 'workflow/quizRevisionState', 'workflow/quizRevisionHistory', 'workflow/studioQuizzesV2', 'workflow/quizzesV3', 'workflow/quizzes', 'workflow/quizzesV2', 'workflow/reviewQueue', 'workflow/reviewPage', 'workflow/reviewSearchPage', 'workflow/studentCourseLessons',
  'workflow/studentCourseLessonsV2', 'workflow/studentLabSamples', 'workflow/studentLabStarter',
  'workflow/studentLessonsV2', 'workflow/studioLabCases', 'workflow/studioLabStarter', 'workflow/studioLabCatalogPage',
  'workflow/studioLabs', 'workflow/studioLessons', 'workflow/studioQuizzes', 'workflow/studioQuizCatalogPage',
]);

async function seedWorkflow(client: Client) {
  activeStep = 'seed synthetic workflow Auth accounts';
  await client.query('BEGIN');
  try {
    await client.query(`
      INSERT INTO auth.users(instance_id,id,aud,role,email,encrypted_password,email_confirmed_at,
        confirmation_token,recovery_token,email_change_token_new,email_change,raw_app_meta_data,created_at,updated_at)
      VALUES ('00000000-0000-0000-0000-000000000000',$1,'authenticated','authenticated',$2,
        extensions.crypt($3,extensions.gen_salt('bf',10)),now(),'','','','',
        '{"provider":"email","providers":["email"]}',now(),now())
    `, [learner.subject, learner.email, learner.password]);
    await client.query(`
      INSERT INTO auth.identities(provider_id,user_id,identity_data,provider,created_at,updated_at)
      VALUES ($1::text,$1::uuid,jsonb_build_object('sub',$1::text,'email',$2::text,'email_verified',true),'email',now(),now())
    `, [learner.subject, learner.email]);
    await client.query(`
      INSERT INTO auth.users(instance_id,id,aud,role,email,encrypted_password,email_confirmed_at,
        confirmation_token,recovery_token,email_change_token_new,email_change,raw_app_meta_data,created_at,updated_at)
      VALUES ('00000000-0000-0000-0000-000000000000',$1,'authenticated','authenticated',$2,
        extensions.crypt($3,extensions.gen_salt('bf',10)),now(),'','','','',
        '{"provider":"email","providers":["email"]}',now(),now())
    `, [approver.subject, approver.email, approver.password]);
    await client.query(`
      INSERT INTO auth.identities(provider_id,user_id,identity_data,provider,created_at,updated_at)
      VALUES ($1::text,$1::uuid,jsonb_build_object('sub',$1::text,'email',$2::text,'email_verified',true),'email',now(),now())
    `, [approver.subject, approver.email]);
    await client.query('COMMIT');
    const operator = new Client(syntheticAdminConfig());
    await operator.connect();
    try {
      const { rows: [backend] } = await operator.query('SELECT pg_backend_pid() AS pid');
      await client.query('BEGIN');
      try {
        await client.query("UPDATE auth.users SET banned_until=clock_timestamp()+interval '1 hour' WHERE id=$1", [learner.subject]);
        const pending = assert.rejects(onboard(operator, ownOrg, learner.email, 'member'), /confirmed active synthetic Auth user/);
        void pending.catch(() => {});
        const deadline = Date.now() + 4000;
        for (;;) {
          const { rows: [state] } = await client.query('SELECT cardinality(pg_blocking_pids($1))>0 AS blocked', [backend.pid]);
          if (state.blocked) break;
          assert.ok(Date.now() < deadline, 'onboarding did not wait for Auth user lock');
          await delay(30);
        }
        await client.query('COMMIT');
        await pending;
        console.log('ok - onboarding waits for and observes Auth user ban');
      } finally {
        await client.query('ROLLBACK');
        await client.query('UPDATE auth.users SET banned_until=NULL WHERE id=$1', [learner.subject]);
      }
    } finally { await operator.end(); }
    const member = await onboard(client, ownOrg, learner.email, 'member');
    learner.person = member.personId;
    const secondReviewer = await onboard(client, ownOrg, approver.email, 'author');
    approver.person = secondReviewer.personId;
    assert.equal(member.membership, 'created');
    const repeat = await onboard(client, ownOrg, learner.email, 'member');
    assert.equal(repeat.membership, 'existing');
    await assert.rejects(onboard(client, otherOrg, 'missing@example.test', 'member'));
    await assert.rejects(onboard(client, ownOrg, 'not-synthetic@example.com', 'member'));
    await client.query('UPDATE venture_data.org_members SET active=false WHERE org_id=$1 AND person_id=$2', [ownOrg, learner.person]);
    await assert.rejects(onboard(client, ownOrg, learner.email, 'author'));
    await client.query('UPDATE venture_data.org_members SET active=true WHERE org_id=$1 AND person_id=$2', [ownOrg, learner.person]);
    const author = await onboard(client, ownOrg, testEmail, 'author');
    assert.equal(author.author, true);
    const repeatAuthor = await onboard(client, ownOrg, testEmail, 'author');
    assert.equal(repeatAuthor.author, true);
    const audit = await client.query('SELECT action FROM venture_audit.onboarding_events WHERE org_id=$1 ORDER BY action', [ownOrg]);
    assert.deepEqual(audit.rows.map(row => row.action), ['author_granted', 'author_granted', 'member_added', 'member_added']);
    console.log('ok - operator onboards member and author, retries safely and audits changes');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  }
}

async function seed(client: Client, subject: string) {
  activeStep = 'seed synthetic tenant and quiz';
  await client.query('BEGIN');
  try {
    await client.query("INSERT INTO venture_data.people VALUES ($1,$2,true,now()+interval '1 hour')", [person, subject]);
    await client.query("INSERT INTO venture_data.organizations(org_id,active,approval_state) VALUES ($1,true,'approved'),($2,true,'approved')", [ownOrg, otherOrg]);
    await client.query('INSERT INTO venture_data.org_members VALUES ($1,$2,true)', [ownOrg, person]);
    await client.query('INSERT INTO venture_data.courses VALUES ($1,$2),($3,$2)', [ownOrg, course, otherOrg]);
    await client.query('INSERT INTO venture_data.enrollments VALUES ($1,$2,$3,true)', [ownOrg, course, person]);
    await client.query('INSERT INTO venture_data.quizzes VALUES ($1,$2,$3,true),($4,$2,$3,true)', [ownOrg, course, quiz, otherOrg]);
    await client.query("INSERT INTO venture_data.questions VALUES ($1,$2,$3,'Owned prompt'),($4,$2,$3,'Other prompt')",
      [ownOrg, quiz, question, otherOrg]);
    await client.query("INSERT INTO venture_data.options VALUES ($1,$2,$3,$4,'Owned option'),($5,$2,$3,$4,'Other option')",
      [ownOrg, quiz, question, option, otherOrg]);
    await client.query('INSERT INTO venture_secret.answer_keys VALUES ($1,$2,$3,$4)', [ownOrg, quiz, question, option]);
    await client.query(`
      INSERT INTO venture_data.attempts (org_id,course_id,quiz_id,attempt_id,person_id,question_id,deadline)
      VALUES ($1,$2,$3,$4,$5,$6,now()+interval '1 hour')
    `, [ownOrg, course, quiz, attempt, person, question]);
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  }
}

async function cleanup(client: Client, subject: string) {
  await client.query('BEGIN');
  try {
    const { rows: [stale] } = await client.query(`
      SELECT coalesce(array_agg(DISTINCT m.org_id), ARRAY[]::uuid[]) AS org_ids
      FROM venture_data.people p
      JOIN venture_data.org_members m ON m.person_id=p.person_id
      WHERE p.auth_subject=$1
    `, [subject]);
    const orgIds = [...new Set([ownOrg, otherOrg, ...(stale.org_ids as string[])])];
    const staleWorkflowUsers = workflow ? await client.query(`
      SELECT DISTINCT p.auth_subject FROM venture_data.people p
      JOIN venture_data.org_members m ON m.person_id=p.person_id
      WHERE m.org_id=ANY($1::uuid[]) AND p.auth_subject IS NOT NULL AND p.auth_subject<>$2::uuid
        AND EXISTS (SELECT 1 FROM auth.users u WHERE u.id=p.auth_subject
          AND u.email ~ '^workflow-[0-9a-f]{8}-([0-9a-f]{4}-){3}[0-9a-f]{12}@example[.]test$')
    `, [orgIds, subject]) : { rows: [] as { auth_subject: string }[] };
    if (workflow) await client.query('DELETE FROM venture_audit.support_request_events WHERE ticket_id IN (SELECT ticket_id FROM venture_data.support_requests WHERE org_id = ANY($1::uuid[]))',[orgIds]);
    for (const table of [
      'venture_audit.organisation_status_events',
      ...(workflow ? ['venture_audit.course_staff_events','venture_audit.cohort_session_events','venture_data.cohort_sessions','venture_audit.cohort_events','venture_data.cohort_members','venture_data.course_cohorts','venture_audit.completion_issue_events','venture_data.course_completion_records','venture_audit.quiz_release_events','venture_data.quiz_grade_releases','venture_data.completion_quiz_requirements','venture_data.completion_lab_requirements','venture_data.course_completion_policies','venture_data.support_requests','venture_data.lab_published_revisions','venture_data.lab_revision_drafts','venture_data.lab_test_cases','venture_data.lab_starters','venture_data.quiz_published_revisions','venture_data.quiz_revision_drafts','venture_audit.lesson_events','venture_audit.lesson_publication_events','venture_data.lesson_progress','venture_data.course_lessons','venture_audit.lab_correction_events','venture_data.lab_correction_rejections','venture_data.lab_correction_approvals','venture_data.lab_corrections','venture_audit.lab_review_events','venture_data.lab_grade_releases','venture_data.lab_reviews','venture_audit.text_lab_events','venture_data.text_lab_submissions','venture_data.lab_drafts','venture_data.lab_rubric_criteria','venture_data.text_labs','venture_audit.onboarding_events','venture_audit.enrollment_events'] : []),
      ...(workflow ? ['venture_data.student_notification_reads'] : []),
      'venture_audit.submission_events', 'venture_secret.graded_answers', 'venture_data.attempts',
      ...(workflow ? ['venture_data.quiz_attempt_policies'] : []),
      ...(workflow ? ['venture_data.studio_quizzes', 'venture_data.course_staff'] : []),
      'venture_secret.answer_keys', 'venture_data.options', 'venture_data.questions', 'venture_data.quizzes',
      'venture_data.enrollments', 'venture_data.org_members', 'venture_data.courses', 'venture_data.organizations',
    ]) await client.query('DELETE FROM ' + table + ' WHERE org_id = ANY($1::uuid[])', [orgIds]);
    await client.query('DELETE FROM venture_limits.buckets WHERE subject=$1', [subject]);
    await client.query('DELETE FROM venture_data.platform_admins WHERE person_id=$1', [person]);
    await client.query('DELETE FROM venture_data.people WHERE person_id=$1', [person]);
    await client.query('DELETE FROM venture_data.people WHERE auth_subject=$1', [subject]);
    if (workflow) {
      await client.query('DELETE FROM venture_limits.buckets WHERE subject=$1', [learner.subject]);
      await client.query('DELETE FROM venture_data.people WHERE auth_subject=$1', [learner.subject]);
      await client.query('DELETE FROM venture_limits.buckets WHERE subject=$1', [approver.subject]);
      await client.query('DELETE FROM venture_data.people WHERE auth_subject=$1', [approver.subject]);
      await client.query('DELETE FROM auth.users WHERE id=$1 AND email=$2', [learner.subject, learner.email]);
      await client.query('DELETE FROM auth.users WHERE id=$1 AND email=$2', [approver.subject, approver.email]);
      for (const user of staleWorkflowUsers.rows) await client.query('DELETE FROM auth.users WHERE id=$1', [user.auth_subject]);
    }
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  }
}

async function cleanupWithFreshConnection(subject: string) {
  let lastError: unknown;
  for (let attempt = 0; attempt < 3; attempt++) {
    const client = new Client(syntheticAdminConfig());
    client.on('error', () => {});
    try {
      await client.connect();
      await cleanup(client, subject);
      return;
    } catch (error) {
      lastError = error;
      const code = (error as NodeJS.ErrnoException).code;
      if (!['ECONNRESET', 'ECONNREFUSED', 'ETIMEDOUT', 'EACCES', 'EPIPE', '57P01', '08006'].includes(code ?? '')) throw error;
    } finally { await client.end().catch(() => {}); }
    if (attempt < 2) await delay(1000 * (attempt + 1));
  }
  throw lastError;
}

async function ready(app: ChildProcess) {
  for (let poll = 0; poll < 40; poll++) {
    if (app.exitCode !== null) throw new Error('Next.js stopped before becoming ready');
    try {
      const response = await fetch(appOrigin, { signal: AbortSignal.timeout(1000) });
      if (response.ok && (await response.text()).includes('Learning workspaces')) return;
    } catch {
      // The server may still be starting.
    }
    await delay(250);
  }
  throw new Error('Next.js did not become ready');
}

async function unenrollSmokeFactor(auth: SupabaseClient['auth'], subject: string, factorId: string) {
  const client = new Client(syntheticAdminConfig());
  client.on('error', () => {});
  try {
    await client.connect();
    // A failed or timed-out response can arrive after Auth commits the removal.
    for (let attempt = 0; attempt < 2; attempt++) {
      const { error } = await auth.mfa.unenroll({ factorId });
      const { rows: [state] } = await client.query(`SELECT EXISTS (
        SELECT 1 FROM auth.mfa_factors WHERE id=$1 AND user_id=$2
      ) AS present`, [factorId, subject]);
      if (!state.present) {
        console.log('ok - disposable TOTP factor removal verified');
        return;
      }
      if (attempt === 0 && error && (!error.status || error.status >= 500)) {
        await delay(1_000);
        continue;
      }
      throw new assert.AssertionError({ message: `Disposable TOTP factor still present after unenroll (Auth HTTP ${error?.status ?? 'unknown'})` });
    }
  } finally { await client.end(); }
}

async function post(label: string, path: string, status: number, cookie?: string, body?: object) {
  activeStep = label;
  const headers = new Headers({ origin: appOrigin, 'content-type': 'application/json', 'x-venture-request': '1' });
  if (cookie) headers.set('cookie', cookie);
  const send = () => fetch(appOrigin + '/api/' + path, {
    method: 'POST', headers, body: body && JSON.stringify(body), signal: AbortSignal.timeout(20_000),
  });
  let response = await send();
  let payload = await response.json();
  // An explicit temporary error permits one retry of a regression read or a
  // password-only sign-in. Never retry a workflow mutation or reuse a TOTP code.
  const passwordSignIn = path === 'auth/sign-in' && body && !('code' in body);
  if ((passwordSignIn || regressionReads.has(path)) && status === 200 &&
      response.status === 503 && payload.error === 'temporarily_unavailable') {
    console.log('note - temporarily unavailable; retrying once before ' + label);
    await delay(1_000);
    response = await send();
    payload = await response.json();
  }
  // The real per-subject submit budget is five per minute. This long synthetic
  // suite can hit it; a 429 means the gateway rejected the request before the
  // command. Wait for the next window once, without changing production limits.
  if (status !== 429 && response.status === 429 && payload.error === 'rate_limited') {
    console.log('note - rate limit reached; waiting for next window before ' + label);
    await delay(60_000 - Date.now() % 60_000);
    await delay(1_000);
    response = await send();
    payload = await response.json();
  }
  assert.equal(response.status, status, label + ' returned ' + (payload.error ?? response.status));
  assert.equal(response.headers.get('cache-control'), 'no-store');
  console.log('ok - ' + label);
  return { payload, cookie: response.headers.get('set-cookie')?.split(';')[0] };
}

async function raceRevocation(owner: Client, mutate: () => Promise<unknown>, restore: () => Promise<unknown>,
  sql: string, params: unknown[], label: string) {
  activeStep = label;
  const url = new URL(process.env.VENTURE_DATABASE_URL!);
  const gateway = new Client({ host: url.hostname, port: Number(url.port), database: 'postgres', user: url.username,
    password: decodeURIComponent(url.password), ssl: { ca: process.env.VENTURE_DATABASE_CA, rejectUnauthorized: true },
    connectionTimeoutMillis: 6000, query_timeout: 10000 });
  await gateway.connect();
  try {
    // The gateway uses a transaction pooler. Pin this connection's backend until
    // the observation and pending command finish, so the recorded PID stays valid.
    await gateway.query('BEGIN');
    const { rows: [backend] } = await gateway.query('SELECT pg_backend_pid() AS pid');
    await owner.query('BEGIN');
    try {
      await mutate();
      const pending = assert.rejects(gateway.query(sql, params), { code: '42501' });
      void pending.catch(() => {});
      const deadline = Date.now() + 4000;
      for (;;) {
        const { rows: [state] } = await owner.query('SELECT cardinality(pg_blocking_pids($1))>0 AS blocked', [backend.pid]);
        if (state.blocked) break;
        assert.ok(Date.now() < deadline, label + ' did not wait for lifecycle lock');
        await delay(30);
      }
      await owner.query('COMMIT');
      await pending;
      console.log('ok - ' + label);
    } finally {
      await owner.query('ROLLBACK');
      await restore();
    }
  } finally {
    await gateway.query('ROLLBACK').catch(() => {});
    await gateway.end();
  }
}

async function raceDraftAndSubmit(owner: Client, orgId: string, courseId: string) {
  const labId = randomUUID();
  await owner.query("INSERT INTO venture_data.text_labs(org_id,course_id,lab_id,title,instructions) VALUES($1,$2,$3,'Disposable draft race','Synthetic only')", [orgId, courseId, labId]);
  const url = new URL(process.env.VENTURE_DATABASE_URL!);
  const config = { host: url.hostname, port: Number(url.port), database: 'postgres', user: url.username,
    password: decodeURIComponent(url.password), ssl: { ca: process.env.VENTURE_DATABASE_CA, rejectUnauthorized: true },
    connectionTimeoutMillis: 6000, query_timeout: 10000 };
  const first = new Client(config), second = new Client(config);
  try {
    await Promise.all([first.connect(), second.connect()]);
    const [save, submission] = await Promise.allSettled([
      first.query('SELECT venture_cmd.save_lab_draft($1,$2,$3,$4,$5)', [learner.subject, orgId, labId, 'Race draft', 0]),
      second.query('SELECT venture_cmd.submit_text_lab($1,$2,$3,$4)', [learner.subject, orgId, labId, 'Race submission']),
    ]);
    assert.notEqual(save.status, submission.status, 'Exactly one concurrent action should win');
    if (submission.status === 'rejected') {
      assert.equal((submission.reason as { code?: string }).code, '55000');
      assert.equal(save.status, 'fulfilled');
      await first.query('SELECT venture_cmd.discard_lab_draft($1,$2,$3,1)', [learner.subject, orgId, labId]);
      await second.query('SELECT venture_cmd.submit_text_lab($1,$2,$3,$4)', [learner.subject, orgId, labId, 'Race submission']);
    } else {
      assert.equal(save.status, 'rejected');
      if (save.status === 'rejected') assert.equal((save.reason as { code?: string }).code, '55000');
    }
    const { rows: [state] } = await owner.query(`SELECT
      (SELECT count(*)::int FROM venture_data.text_lab_submissions WHERE org_id=$1 AND lab_id=$2 AND person_id=$3) AS submissions,
      (SELECT count(*)::int FROM venture_data.lab_drafts WHERE org_id=$1 AND lab_id=$2 AND person_id=$3 AND content IS NOT NULL) AS visible_drafts`,
    [orgId, labId, learner.person]);
    assert.deepEqual(state, { submissions: 1, visible_drafts: 0 });
    console.log('ok - concurrent draft save and legacy submission cannot bypass an active draft');
  } finally {
    await Promise.allSettled([first.end(), second.end()]);
    await owner.query('BEGIN');
    try {
      await owner.query('DELETE FROM venture_audit.text_lab_events WHERE org_id=$1 AND submission_id IN (SELECT submission_id FROM venture_data.text_lab_submissions WHERE org_id=$1 AND lab_id=$2)', [orgId, labId]);
      await owner.query('DELETE FROM venture_data.text_lab_submissions WHERE org_id=$1 AND lab_id=$2', [orgId, labId]);
      await owner.query('DELETE FROM venture_data.lab_drafts WHERE org_id=$1 AND lab_id=$2', [orgId, labId]);
      await owner.query("DELETE FROM venture_data.text_labs WHERE org_id=$1 AND lab_id=$2 AND title='Disposable draft race'", [orgId, labId]);
      await owner.query('COMMIT');
    } catch (error) { await owner.query('ROLLBACK'); throw error; }
  }
}

async function runWorkflow(owner: Client, staffCookie: string) {
  const { cookie } = await post('separate student account signs in', 'auth/sign-in', 200, undefined,
    { email: learner.email, password: learner.password });
  assert.ok(cookie);
  const authorSubject = (await owner.query('SELECT auth_subject FROM venture_data.people WHERE person_id=$1', [person])).rows[0].auth_subject;
  await raceRevocation(owner,
    () => owner.query('UPDATE venture_data.org_members SET can_author=false WHERE org_id=$1 AND person_id=$2', [ownOrg, person]),
    () => owner.query('UPDATE venture_data.org_members SET can_author=true WHERE org_id=$1 AND person_id=$2', [ownOrg, person]),
    'SELECT venture_cmd.create_course($1,$2,$3)', [authorSubject, ownOrg, 'Race course'],
    'course creation waits for author permission revocation');
  await post('student token cannot create a course', 'workflow/createCourse', 403, cookie, { orgId: ownOrg, title: 'Denied' });
  await post('MFA author cannot create in another tenant', 'workflow/createCourse', 403, staffCookie,
    { orgId: otherOrg, title: 'Denied' });
  const { payload: created } = await post('organisation author creates a course', 'workflow/createCourse', 200, staffCookie,
    { orgId: ownOrg, title: 'Synthetic course' });
  const courseId = created.result;
  const { payload: createdCourseStaffRoster } = await post('course creator sees the initial manager roster', 'workflow/courseStaffPage', 200, staffCookie,
    { orgId: ownOrg, courseId, after: null });
  assert.equal(createdCourseStaffRoster.result.actorCanManageStaff, true);
  assert.equal(createdCourseStaffRoster.result.members.length, 1);
  assert.equal(createdCourseStaffRoster.result.members[0].personId, person);
  const { payload: staffCandidates } = await post('course manager sees only eligible author candidates', 'workflow/courseStaffCandidatePage', 200, staffCookie,
    { orgId: ownOrg, courseId, after: null });
  assert.deepEqual(staffCandidates.result.members, [{ personId: approver.person }]);
  await post('learner cannot read a course staff roster', 'workflow/courseStaffPage', 403, cookie,
    { orgId: ownOrg, courseId, after: null });
  await post('course staff roster is tenant scoped', 'workflow/courseStaffPage', 403, staffCookie,
    { orgId: otherOrg, courseId, after: null });
  const addStaff = { orgId: ownOrg, courseId, expectedVersion: 1, requestId: randomUUID(), action: 'add', targetPersonId: approver.person, value: null };
  await owner.query("DELETE FROM venture_limits.buckets WHERE route='submit' AND subject=$1", [authorSubject]);
  const { payload: addedStaff } = await post('course manager assigns an eligible organisation author', 'workflow/manageCourseStaff', 200, staffCookie, addStaff);
  assert.deepEqual(addedStaff.result, { version: 2, replayed: false });
  await owner.query("DELETE FROM venture_limits.buckets WHERE route='submit' AND subject=$1", [authorSubject]);
  const { payload: replayedStaff } = await post('course team add request replays exactly', 'workflow/manageCourseStaff', 200, staffCookie, addStaff);
  assert.deepEqual(replayedStaff.result, { version: 2, replayed: true });
  await owner.query("DELETE FROM venture_limits.buckets WHERE route='submit' AND subject=$1", [authorSubject]);
  await post('course team request ID cannot change intent', 'workflow/manageCourseStaff', 409, staffCookie, { ...addStaff, action: 'remove' });
  let { payload: updatedRoster } = await post('new course author has no extra permissions by default', 'workflow/courseStaffPage', 200, staffCookie,
    { orgId: ownOrg, courseId, after: null });
  const addedAuthor = updatedRoster.result.members.find((member: { personId: string }) => member.personId === approver.person);
  assert.equal(addedAuthor.canGrade, false);
  assert.equal(addedAuthor.canManageStaff, false);
  await owner.query("DELETE FROM venture_limits.buckets WHERE route='submit' AND subject=$1", [authorSubject]);
  await post('manager grants course review permission separately', 'workflow/manageCourseStaff', 200, staffCookie,
    { orgId: ownOrg, courseId, expectedVersion: 2, requestId: randomUUID(), action: 'set_grade', targetPersonId: approver.person, value: true });
  await owner.query("DELETE FROM venture_limits.buckets WHERE route='submit' AND subject=$1", [authorSubject]);
  await post('manager promotes a course author explicitly', 'workflow/manageCourseStaff', 200, staffCookie,
    { orgId: ownOrg, courseId, expectedVersion: 3, requestId: randomUUID(), action: 'set_manager', targetPersonId: approver.person, value: true });
  const { payload: courseStaffHistoryResult } = await post('course staff can read private change history', 'workflow/courseStaffHistoryPage', 200, staffCookie,
    { orgId: ownOrg, courseId, afterAt: null, afterEventId: null });
  assert.equal(courseStaffHistoryResult.result.events.length, 3);
  assert.deepEqual(Object.keys(courseStaffHistoryResult.result.events[0]).sort(),
    ['action','actorPersonId','eventId','newCanGrade','newCanManageStaff','occurredAt','oldCanGrade','oldCanManageStaff','requestId','targetPersonId','version'].sort());
  await post('student cannot publish a lesson', 'workflow/createLesson', 403, cookie,
    { orgId: ownOrg, courseId, title: 'Denied', content: 'Denied' });
  await post('author cannot publish a lesson across tenants', 'workflow/createLesson', 403, staffCookie,
    { orgId: otherOrg, courseId, title: 'Denied', content: 'Denied' });
  await raceRevocation(owner,
    () => owner.query('UPDATE venture_data.org_members SET can_author=false WHERE org_id=$1 AND person_id=$2', [ownOrg, person]),
    () => owner.query('UPDATE venture_data.org_members SET can_author=true WHERE org_id=$1 AND person_id=$2', [ownOrg, person]),
    'SELECT venture_cmd.create_lesson($1,$2,$3,$4,$5)', [authorSubject, ownOrg, courseId, 'Race lesson', 'Content'],
    'lesson publication waits for author revocation');
  await owner.query("DELETE FROM venture_limits.buckets WHERE route='submit' AND subject=$1", [authorSubject]);
  const { payload: createdLesson } = await post('author publishes an immutable lesson', 'workflow/createLesson', 200, staffCookie,
    { orgId: ownOrg, courseId, title: 'Synthetic lesson', content: 'Learn the basics.' });
  const lessonId = createdLesson.result;
  await post('student cannot access the studio lesson library', 'workflow/studioLessons', 403, cookie, { orgId: ownOrg, courseId });
  const { payload: studioLessons } = await post('assigned author sees published lesson', 'workflow/studioLessons', 200, staffCookie, { orgId: ownOrg, courseId });
  assert.deepEqual(studioLessons.result, [{ lessonId, title: 'Synthetic lesson', content: 'Learn the basics.' }]);
  await owner.query('UPDATE venture_data.org_members SET can_author=false WHERE org_id=$1 AND person_id=$2', [ownOrg, person]);
  try {
    const { payload: revokedStudio } = await post('author revocation immediately hides studio lessons', 'workflow/studioLessons', 200, staffCookie, { orgId: ownOrg, courseId });
    assert.deepEqual(revokedStudio.result, []);
  } finally {
    await owner.query('UPDATE venture_data.org_members SET can_author=true WHERE org_id=$1 AND person_id=$2', [ownOrg, person]);
  }
  await owner.query("INSERT INTO venture_data.course_lessons(org_id,course_id,title,content) VALUES($1,$3,'Private fixture','Other course content'),($2,$3,'Other tenant fixture','Other tenant content')", [ownOrg, otherOrg, course]);
  const { payload: unassignedLessons } = await post('unassigned course lessons stay private', 'workflow/studioLessons', 200, staffCookie, { orgId: ownOrg, courseId: course });
  assert.deepEqual(unassignedLessons.result, []);
  const { payload: crossTenantLessons } = await post('studio lessons are tenant isolated', 'workflow/studioLessons', 200, staffCookie, { orgId: otherOrg, courseId: course });
  assert.deepEqual(crossTenantLessons.result, []);
  const { payload: hiddenLessons } = await post('unenrolled student cannot see the lesson', 'workflow/lessons', 200, cookie, { orgId: ownOrg });
  assert.deepEqual(hiddenLessons.result, []);
  const { payload: hiddenOutline } = await post('unenrolled student cannot see the course outline', 'workflow/studentCourseLessons', 200, cookie, { orgId: ownOrg, courseId });
  assert.deepEqual(hiddenOutline.result, []);
  const { payload: hiddenProgress } = await post('unenrolled student sees no course progress', 'workflow/courseProgress', 200, cookie, { orgId: ownOrg });
  assert.deepEqual(hiddenProgress.result, []);
  await post('unenrolled student cannot complete the lesson', 'workflow/completeLesson', 403, cookie, { orgId: ownOrg, lessonId });
  await raceRevocation(owner,
    () => owner.query('UPDATE venture_data.org_members SET can_author=false WHERE org_id=$1 AND person_id=$2', [ownOrg, person]),
    () => owner.query('UPDATE venture_data.org_members SET can_author=true WHERE org_id=$1 AND person_id=$2', [ownOrg, person]),
    'SELECT venture_cmd.create_studio_quiz($1,$2,$3,$4,$5,$6,$7)', [authorSubject, ownOrg, courseId, 'Race quiz', 'Prompt', ['A','B'], 0],
    'quiz publication waits for author permission revocation');
  const { payload: courses } = await post('author can find their assigned course', 'workflow/courses', 200, staffCookie, { orgId: ownOrg });
  assert.deepEqual(courses.result, [{ courseId, title: 'Synthetic course' }]);
  const { payload: studioCoursesPage } = await post('author can page assigned Studio courses', 'workflow/studioCoursePage', 200, staffCookie, { orgId: ownOrg, after: null });
  assert.deepEqual(studioCoursesPage.result.courses, [{ courseId, title: 'Synthetic course' }]);
  assert.equal(studioCoursesPage.result.nextAfter, null);
  await post('Studio course page rejects forged actor input', 'workflow/studioCoursePage', 400, staffCookie, { orgId: ownOrg, after: null, subject: authorSubject });
  await post('an author cannot publish to an unassigned course', 'workflow/createQuiz', 403, staffCookie,
    { orgId: ownOrg, courseId: course, title: 'Denied', prompt: 'Denied', options: ['A','B'], correctIndex: 0 });
  const { payload: published } = await post('organisation author publishes a single-question quiz', 'workflow/createQuiz', 200, staffCookie,
    { orgId: ownOrg, courseId, title: 'Synthetic quiz', prompt: 'Choose A', options: ['A','B'], correctIndex: 0 });
  const quizId = published.result;
  await post('student cannot access the studio quiz catalog', 'workflow/studioQuizzes', 403, cookie, { orgId: ownOrg, courseId });
  const { payload: quizCatalog } = await post('assigned author sees quiz metadata', 'workflow/studioQuizzes', 200, staffCookie, { orgId: ownOrg, courseId });
  assert.deepEqual(quizCatalog.result, [{ quizId, title: 'Synthetic quiz', published: true }]);
  await owner.query("INSERT INTO venture_data.studio_quizzes(org_id,quiz_id,question_id,title) VALUES($1,$3,$4,'Unassigned quiz'),($2,$3,$4,'Other tenant quiz')", [ownOrg, otherOrg, quiz, question]);
  const { payload: unassignedQuizzes } = await post('unassigned course quizzes stay private', 'workflow/studioQuizzes', 200, staffCookie, { orgId: ownOrg, courseId: course });
  assert.deepEqual(unassignedQuizzes.result, []);
  const { payload: otherQuizzes } = await post('studio quizzes are tenant isolated', 'workflow/studioQuizzes', 200, staffCookie, { orgId: otherOrg, courseId: course });
  assert.deepEqual(otherQuizzes.result, []);
  const input = { orgId: ownOrg, quizId };
  await post('unenrolled student cannot start the published quiz', 'workflow/start', 403, cookie, input);
  await post('student cannot enroll themselves', 'workflow/enroll', 403, cookie, { orgId: ownOrg, courseId, studentId: learner.person });
  await owner.query("DELETE FROM venture_limits.buckets WHERE route='submit' AND subject=(SELECT auth_subject FROM venture_data.people WHERE person_id=$1)", [person]);
  await post('author cannot enroll into another tenant', 'workflow/enroll', 403, staffCookie, { orgId: otherOrg, courseId, studentId: learner.person });
  await owner.query("DELETE FROM venture_limits.buckets WHERE route='submit' AND subject=(SELECT auth_subject FROM venture_data.people WHERE person_id=$1)", [person]);
  await post('author cannot enroll into an unassigned course', 'workflow/enroll', 403, staffCookie, { orgId: ownOrg, courseId: course, studentId: learner.person });
  const enrollment = { orgId: ownOrg, courseId, studentId: learner.person };
  await raceRevocation(owner,
    () => owner.query('UPDATE venture_data.org_members SET active=false WHERE org_id=$1 AND person_id=$2', [ownOrg, learner.person]),
    () => owner.query('UPDATE venture_data.org_members SET active=true WHERE org_id=$1 AND person_id=$2', [ownOrg, learner.person]),
    'SELECT venture_cmd.enroll_student($1,$2,$3,$4)', [authorSubject, ownOrg, courseId, learner.person],
    'enrollment waits for student membership revocation');
  await post('student cannot list organisation members', 'workflow/candidates', 403, cookie, { orgId: ownOrg, courseId });
  await post('author cannot list members of another tenant', 'workflow/candidates', 403, staffCookie, { orgId: otherOrg, courseId });
  const { payload: beforeEnrollment } = await post('author lists eligible organisation members', 'workflow/candidates', 200, staffCookie, { orgId: ownOrg, courseId });
  assert.ok(beforeEnrollment.result.some((item: { studentId: string; status: string }) => item.studentId === learner.person && item.status === 'available'));
  const { payload: enrolled } = await post('author enrolls eligible organisation member', 'workflow/enroll', 200, staffCookie, enrollment);
  assert.equal(enrolled.result, 'enrolled');
  const { payload: repeated } = await post('repeated enrollment is idempotent', 'workflow/enroll', 200, staffCookie, enrollment);
  assert.equal(repeated.result, 'already_enrolled');
  const { payload: afterEnrollment } = await post('directory reflects enrolled status', 'workflow/candidates', 200, staffCookie, { orgId: ownOrg, courseId });
  assert.ok(afterEnrollment.result.some((item: { studentId: string; status: string }) => item.studentId === learner.person && item.status === 'enrolled'));
  const audit = await owner.query('SELECT count(*)::int AS events FROM venture_audit.enrollment_events WHERE org_id=$1 AND course_id=$2 AND person_id=$3', [ownOrg, courseId, learner.person]);
  assert.equal(audit.rows[0].events, 1);
  const { payload: initialProgress } = await post('enrolled student sees course progress', 'workflow/courseProgress', 200, cookie, { orgId: ownOrg });
  assert.deepEqual(initialProgress.result, [{ courseId, courseTitle: 'Synthetic course', lessonCount: 1, completedCount: 0 }]);
  const { payload: otherProgress } = await post('course progress is isolated by tenant', 'workflow/courseProgress', 200, cookie, { orgId: otherOrg });
  assert.deepEqual(otherProgress.result, []);
  const { payload: lessons } = await post('enrolled student sees the lesson', 'workflow/lessons', 200, cookie, { orgId: ownOrg });
  assert.deepEqual(lessons.result, [{ lessonId, title: 'Synthetic lesson', content: 'Learn the basics.', courseTitle: 'Synthetic course', completed: false }]);
  const { payload: outline } = await post('student loads the selected course outline', 'workflow/studentCourseLessons', 200, cookie, { orgId: ownOrg, courseId });
  assert.deepEqual(outline.result, [{ lessonId, title: 'Synthetic lesson', content: 'Learn the basics.', completed: false }]);
  await post('course outline rejects a forged actor field', 'workflow/studentCourseLessons', 400, cookie, { orgId: ownOrg, courseId, subject: learner.subject });
  await post('course outline requires an authenticated session', 'workflow/studentCourseLessons', 401, undefined, { orgId: ownOrg, courseId });
  const { payload: otherOutline } = await post('course outline is tenant isolated', 'workflow/studentCourseLessons', 200, cookie, { orgId: otherOrg, courseId });
  assert.deepEqual(otherOutline.result, []);
  const { payload: unselectedOutline } = await post('student cannot load an unenrolled course outline', 'workflow/studentCourseLessons', 200, cookie, { orgId: ownOrg, courseId: course });
  assert.deepEqual(unselectedOutline.result, []);
  const { payload: otherLessons } = await post('student cannot see lessons across tenants', 'workflow/lessons', 200, cookie, { orgId: otherOrg });
  assert.deepEqual(otherLessons.result, []);
  await post('student cannot complete a lesson across tenants', 'workflow/completeLesson', 403, cookie, { orgId: otherOrg, lessonId });
  await raceRevocation(owner,
    () => owner.query('UPDATE venture_data.enrollments SET active=false WHERE org_id=$1 AND course_id=$2 AND person_id=$3', [ownOrg, courseId, learner.person]),
    () => owner.query('UPDATE venture_data.enrollments SET active=true WHERE org_id=$1 AND course_id=$2 AND person_id=$3', [ownOrg, courseId, learner.person]),
    'SELECT venture_cmd.complete_lesson($1,$2,$3)', [learner.subject, ownOrg, lessonId],
    'lesson completion waits for enrollment revocation');
  await owner.query("DELETE FROM venture_limits.buckets WHERE route='submit' AND subject=$1", [learner.subject]);
  await post('enrolled student completes a lesson', 'workflow/completeLesson', 200, cookie, { orgId: ownOrg, lessonId });
  await post('lesson completion retry is idempotent', 'workflow/completeLesson', 200, cookie, { orgId: ownOrg, lessonId });
  const { payload: completedLessons } = await post('lesson progress persists', 'workflow/lessons', 200, cookie, { orgId: ownOrg });
  assert.equal(completedLessons.result[0].completed, true);
  const { payload: completedOutline } = await post('course outline reflects self-marked progress', 'workflow/studentCourseLessons', 200, cookie, { orgId: ownOrg, courseId });
  assert.equal(completedOutline.result[0].completed, true);
  const { payload: updatedProgress } = await post('course progress reflects completed lesson', 'workflow/courseProgress', 200, cookie, { orgId: ownOrg });
  assert.deepEqual(updatedProgress.result, [{ courseId, courseTitle: 'Synthetic course', lessonCount: 1, completedCount: 1 }]);
  const lessonAudit = await owner.query('SELECT (SELECT count(*)::int FROM venture_audit.lesson_events WHERE org_id=$1 AND lesson_id=$2) AS completed, (SELECT count(*)::int FROM venture_audit.lesson_publication_events WHERE org_id=$1 AND lesson_id=$2) AS published', [ownOrg, lessonId]);
  assert.deepEqual(lessonAudit.rows, [{ completed: 1, published: 1 }]);
  await owner.query("DELETE FROM venture_limits.buckets WHERE route='submit' AND subject=$1", [learner.subject]);
  const { payload: catalog } = await post('enrolled student sees the published quiz', 'workflow/quizzes', 200, cookie, { orgId: ownOrg });
  assert.deepEqual(catalog.result, [{ quizId, title: 'Synthetic quiz', courseTitle: 'Synthetic course', submitted: false }]);
  await post('a quiz cannot be opened in another tenant', 'workflow/start', 403, cookie, { orgId: otherOrg, quizId });
  await raceRevocation(owner,
    () => owner.query('UPDATE venture_data.enrollments SET active=false WHERE org_id=$1 AND course_id=$2 AND person_id=$3', [ownOrg, courseId, learner.person]),
    () => owner.query('UPDATE venture_data.enrollments SET active=true WHERE org_id=$1 AND course_id=$2 AND person_id=$3', [ownOrg, courseId, learner.person]),
    'SELECT venture_cmd.start_studio_quiz($1,$2,$3)', [learner.subject, ownOrg, quizId],
    'quiz start waits for enrollment revocation');
  const { payload: opened } = await post('enrolled student starts the quiz and receives options', 'workflow/start', 200, cookie, input);
  assert.deepEqual(Object.keys(opened.result).sort(), ['attemptId','deadline','options','prompt','submitted']);
  assert.equal(opened.result.prompt, 'Choose A');
  assert.deepEqual(opened.result.options.map((x: { label: string }) => x.label).sort(), ['A','B']);
  assert.ok(opened.result.options.every((x: object) => Object.keys(x).sort().join(',') === 'label,optionId'));
  const { payload: reopened } = await post('reopening returns the same attempt and deadline', 'workflow/start', 200, cookie, input);
  assert.deepEqual(reopened, opened);
  const choice = opened.result.options.find((x: { label: string }) => x.label === 'A');
  const submission = { orgId: ownOrg, attemptId: opened.result.attemptId, optionId: choice.optionId };
  await raceRevocation(owner,
    () => owner.query('UPDATE venture_data.quizzes SET published=false WHERE org_id=$1 AND quiz_id=$2', [ownOrg, quizId]),
    () => owner.query('UPDATE venture_data.quizzes SET published=true WHERE org_id=$1 AND quiz_id=$2', [ownOrg, quizId]),
    'SELECT venture_cmd.submit_answer($1,$2,$3,$4)', [learner.subject, ownOrg, submission.attemptId, choice.optionId],
    'quiz submission waits for quiz unpublication');
  const { payload: receipt } = await post('enrolled student submits and receives only the receipt', 'quiz/submissions', 200, cookie, submission);
  assert.deepEqual(receipt, { receipt: submission.attemptId });
  const { payload: retry } = await post('repeating the same submission returns the same receipt', 'quiz/submissions', 200, cookie, submission);
  assert.deepEqual(retry, receipt);
  const { payload: completed } = await post('quiz catalogue reflects submission', 'workflow/quizzes', 200, cookie, { orgId: ownOrg });
  assert.equal(completed.result[0].submitted, true);
  const { rows } = await owner.query(`
    SELECT g.score,(SELECT count(*)::int FROM venture_audit.submission_events a WHERE a.org_id=$1 AND a.attempt_id=$2) AS events
    FROM venture_secret.graded_answers g WHERE g.org_id=$1 AND g.attempt_id=$2
  `, [ownOrg, submission.attemptId]);
  assert.deepEqual(rows, [{ score: 1, events: 1 }]);
  await owner.query("DELETE FROM venture_limits.buckets WHERE route='submit' AND subject=(SELECT auth_subject FROM venture_data.people WHERE person_id=$1)", [person]);
  await post('student cannot create a lab', 'workflow/createLab', 403, cookie,
    { orgId: ownOrg, courseId, title: 'Denied', instructions: 'Denied' });
  await post('author cannot publish a lab to another tenant', 'workflow/createLab', 403, staffCookie,
    { orgId: otherOrg, courseId, title: 'Denied', instructions: 'Denied' });
  await raceRevocation(owner,
    () => owner.query('UPDATE venture_data.org_members SET can_author=false WHERE org_id=$1 AND person_id=$2', [ownOrg, person]),
    () => owner.query('UPDATE venture_data.org_members SET can_author=true WHERE org_id=$1 AND person_id=$2', [ownOrg, person]),
    'SELECT venture_cmd.create_text_lab($1,$2,$3,$4,$5)', [authorSubject, ownOrg, courseId, 'Race lab', 'Instructions'],
    'lab publication waits for author permission revocation');
  const { payload: createdLab } = await post('author publishes a text lab', 'workflow/createLab', 200, staffCookie,
    { orgId: ownOrg, courseId, title: 'Synthetic lab', instructions: 'Explain your answer.' });
  const labId = createdLab.result;
  await post('student cannot access the studio lab catalog', 'workflow/studioLabs', 403, cookie, { orgId: ownOrg, courseId });
  const { payload: labCatalog } = await post('assigned author sees lab instructions', 'workflow/studioLabs', 200, staffCookie, { orgId: ownOrg, courseId });
  assert.deepEqual(labCatalog.result, [{ labId, title: 'Synthetic lab', instructions: 'Explain your answer.' }]);
  await owner.query("INSERT INTO venture_data.text_labs(org_id,course_id,lab_id,title,instructions) VALUES($1,$3,gen_random_uuid(),'Unassigned lab','Private'),($2,$3,gen_random_uuid(),'Other tenant lab','Private')", [ownOrg, otherOrg, course]);
  const { payload: unassignedLabs } = await post('unassigned course labs stay private', 'workflow/studioLabs', 200, staffCookie, { orgId: ownOrg, courseId: course });
  assert.deepEqual(unassignedLabs.result, []);
  const { payload: otherLabs } = await post('studio labs are tenant isolated', 'workflow/studioLabs', 200, staffCookie, { orgId: otherOrg, courseId: course });
  assert.deepEqual(otherLabs.result, []);
  await owner.query('UPDATE venture_data.org_members SET can_author=false WHERE org_id=$1 AND person_id=$2', [ownOrg, person]);
  try {
    const { payload: revokedQuizzes } = await post('author revocation hides studio quizzes', 'workflow/studioQuizzes', 200, staffCookie, { orgId: ownOrg, courseId });
    const { payload: revokedLabs } = await post('author revocation hides studio labs', 'workflow/studioLabs', 200, staffCookie, { orgId: ownOrg, courseId });
    assert.deepEqual(revokedQuizzes.result, []);
    assert.deepEqual(revokedLabs.result, []);
  } finally {
    await owner.query('UPDATE venture_data.org_members SET can_author=true WHERE org_id=$1 AND person_id=$2', [ownOrg, person]);
  }
  const { payload: labs } = await post('enrolled student sees the text lab', 'workflow/labs', 200, cookie, { orgId: ownOrg });
  assert.deepEqual(labs.result, [{ labId, title: 'Synthetic lab', instructions: 'Explain your answer.', courseTitle: 'Synthetic course', submitted: false }]);
  await raceDraftAndSubmit(owner, ownOrg, courseId);
  const { payload: absentSubmission } = await post('unsubmitted lab has no receipt', 'workflow/labSubmission', 200, cookie, { orgId: ownOrg, labId });
  assert.equal(absentSubmission.result, null);
  const { payload: initialDraft } = await post('new lab draft starts empty', 'workflow/labDraft', 200, cookie, { orgId: ownOrg, labId });
  assert.equal(initialDraft.result.version, 0);
  assert.equal(initialDraft.result.content, null);
  await owner.query('INSERT INTO venture_data.enrollments(org_id,course_id,person_id,active) VALUES($1,$2,$3,true)', [ownOrg, courseId, person]);
  await raceRevocation(owner,
    () => owner.query('UPDATE venture_data.enrollments SET active=false WHERE org_id=$1 AND course_id=$2 AND person_id=$3', [ownOrg, courseId, learner.person]),
    () => owner.query('UPDATE venture_data.enrollments SET active=true WHERE org_id=$1 AND course_id=$2 AND person_id=$3', [ownOrg, courseId, learner.person]),
    'SELECT venture_cmd.save_lab_draft($1,$2,$3,$4,$5)', [learner.subject, ownOrg, labId, 'Race draft', 0],
    'draft save waits for and observes enrolment revocation');
  await owner.query("DELETE FROM venture_limits.buckets WHERE route='submit' AND subject=$1", [learner.subject]);
  const draftInput = { orgId: ownOrg, labId, version: 0, content: 'Draft one.' };
  const { payload: draftSaved } = await post('student saves draft', 'workflow/saveLabDraft', 200, cookie, draftInput);
  assert.equal(draftSaved.result.version, 1);
  const { payload: draftRetry } = await post('identical draft retry is safe', 'workflow/saveLabDraft', 200, cookie, draftInput);
  assert.equal(draftRetry.result.version, 1);
  await post('stale draft cannot overwrite a newer version', 'workflow/saveLabDraft', 409, cookie, { ...draftInput, content: 'Stale change.' });
  const { payload: staffDraft } = await post('another enrolled user cannot read student draft', 'workflow/labDraft', 200, staffCookie, { orgId: ownOrg, labId });
  assert.equal(staffDraft.result.version, 0);
  assert.equal(staffDraft.result.content, null);
  const { payload: crossDraft } = await post('student draft is hidden across tenants', 'workflow/labDraft', 200, cookie, { orgId: otherOrg, labId });
  assert.equal(crossDraft.result, null);
  await post('legacy submission cannot bypass a saved draft', 'workflow/submitLab', 409, cookie, { orgId: ownOrg, labId, content: 'Legacy stale answer' });
  await owner.query("DELETE FROM venture_limits.buckets WHERE route='submit' AND subject=$1", [learner.subject]);
  const { payload: discardedDraft } = await post('student discards draft', 'workflow/discardLabDraft', 200, cookie, { orgId: ownOrg, labId, version: 1 });
  assert.equal(discardedDraft.result.version, 2);
  const { payload: discardRetry } = await post('draft discard retry is safe', 'workflow/discardLabDraft', 200, cookie, { orgId: ownOrg, labId, version: 1 });
  assert.equal(discardRetry.result.version, 2);
  await owner.query("DELETE FROM venture_limits.buckets WHERE route='submit' AND subject=$1", [learner.subject]);
  const { payload: savedAgain } = await post('student saves after discard', 'workflow/saveLabDraft', 200, cookie, { ...draftInput, version: 2 });
  assert.equal(savedAgain.result.version, 3);
  await post('student cannot submit a lab to another tenant', 'workflow/submitLab', 403, cookie,
    { orgId: otherOrg, labId, content: 'answer' });
  await raceRevocation(owner,
    () => owner.query('UPDATE venture_data.enrollments SET active=false WHERE org_id=$1 AND course_id=$2 AND person_id=$3', [ownOrg, courseId, learner.person]),
    () => owner.query('UPDATE venture_data.enrollments SET active=true WHERE org_id=$1 AND course_id=$2 AND person_id=$3', [ownOrg, courseId, learner.person]),
    'SELECT venture_cmd.submit_text_lab($1,$2,$3,$4)', [learner.subject, ownOrg, labId, 'Race answer'],
    'lab submission waits for and observes enrolment revocation');
  const labSubmission = { orgId: ownOrg, labId, content: 'My synthetic answer.', version: 3 };
  await post('stale draft version cannot be submitted', 'workflow/submitVersionedLab', 409, cookie, { ...labSubmission, version: 2 });
  const { payload: labReceipt } = await post('student submits text lab', 'workflow/submitVersionedLab', 200, cookie, labSubmission);
  const { payload: hiddenDraft } = await post('submission hides saved draft', 'workflow/labDraft', 200, cookie, { orgId: ownOrg, labId });
  assert.equal(hiddenDraft.result, null);
  await post('draft save is rejected after submission', 'workflow/saveLabDraft', 409, cookie, { ...draftInput, version: 3 });
  const clearedDraft = await owner.query('SELECT content,version FROM venture_data.lab_drafts WHERE org_id=$1 AND lab_id=$2 AND person_id=$3', [ownOrg, labId, learner.person]);
  assert.deepEqual(clearedDraft.rows, [{ content: null, version: 4 }]);
  const { payload: ownSubmission } = await post('student can restore own lab submission', 'workflow/labSubmission', 200, cookie, { orgId: ownOrg, labId });
  assert.equal(ownSubmission.result.submissionId, labReceipt.result);
  assert.equal(ownSubmission.result.content, labSubmission.content);
  const { payload: staffSubmission } = await post('another enrolled user cannot read student submission', 'workflow/labSubmission', 200, staffCookie, { orgId: ownOrg, labId });
  assert.equal(staffSubmission.result, null);
  const { payload: crossSubmission } = await post('student submission is hidden across tenants', 'workflow/labSubmission', 200, cookie, { orgId: otherOrg, labId });
  assert.equal(crossSubmission.result, null);
  await owner.query('UPDATE venture_data.enrollments SET active=false WHERE org_id=$1 AND course_id=$2 AND person_id=$3', [ownOrg, courseId, learner.person]);
  try {
    const { payload: revokedSubmission } = await post('revoked enrollment hides student submission', 'workflow/labSubmission', 200, cookie, { orgId: ownOrg, labId });
    assert.equal(revokedSubmission.result, null);
  } finally {
    await owner.query('UPDATE venture_data.enrollments SET active=true WHERE org_id=$1 AND course_id=$2 AND person_id=$3', [ownOrg, courseId, learner.person]);
  }
  const { payload: repeatedLab } = await post('same lab submission returns the same receipt', 'workflow/submitVersionedLab', 200, cookie, labSubmission);
  assert.deepEqual(repeatedLab, labReceipt);
  await owner.query("DELETE FROM venture_limits.buckets WHERE route='submit' AND subject=$1", [learner.subject]);
  await post('changed lab submission is rejected', 'workflow/submitVersionedLab', 409, cookie, { ...labSubmission, content: 'Changed' });
  const labRows = await owner.query('SELECT count(*)::int AS events FROM venture_audit.text_lab_events WHERE org_id=$1 AND submission_id=$2', [ownOrg, labReceipt.result]);
  assert.equal(labRows.rows[0].events, 1);
  const { payload: hidden } = await post('unreleased grade is hidden from student', 'workflow/labGrades', 200, cookie, { orgId: ownOrg });
  assert.deepEqual(hidden.result, []);
  const reviewInput = { orgId: ownOrg, submissionId: labReceipt.result, score: 85, feedback: 'Good explanation.' };
  await post('student cannot review a lab', 'workflow/reviewLab', 403, cookie, reviewInput);
  await post('author without grading permission cannot review', 'workflow/reviewLab', 403, staffCookie, reviewInput);
  await owner.query('UPDATE venture_data.course_staff SET can_grade=true WHERE org_id=$1 AND course_id=$2 AND person_id=$3', [ownOrg, courseId, person]);
  await raceRevocation(owner,
    () => owner.query('UPDATE venture_data.course_staff SET can_grade=false WHERE org_id=$1 AND course_id=$2 AND person_id=$3', [ownOrg, courseId, person]),
    () => owner.query('UPDATE venture_data.course_staff SET can_grade=true WHERE org_id=$1 AND course_id=$2 AND person_id=$3', [ownOrg, courseId, person]),
    'SELECT venture_cmd.review_text_lab($1,$2,$3,$4,$5)', [authorSubject, ownOrg, labReceipt.result, 85, 'Good explanation.'],
    'lab review waits for and observes grading permission revocation');
  await owner.query("DELETE FROM venture_limits.buckets WHERE route='submit' AND subject=(SELECT auth_subject FROM venture_data.people WHERE person_id=$1)", [person]);
  await post('reviewer cannot access another tenant', 'workflow/reviewQueue', 403, staffCookie, { orgId: otherOrg, courseId });
  await post('paged reviews reject another tenant', 'workflow/reviewPage', 403, staffCookie, { orgId: otherOrg, courseId, after: null });
  await post('paged reviews reject malformed cursor', 'workflow/reviewPage', 400, staffCookie, { orgId: ownOrg, courseId, after: 'invalid' });
  const { payload: reviewPage } = await post('assigned reviewer sees paged lab', 'workflow/reviewPage', 200, staffCookie, { orgId: ownOrg, courseId, after: null });
  assert.equal(reviewPage.result.submissions.length, 1);
  assert.equal(reviewPage.result.submissions[0].content, labSubmission.content);
  assert.equal(reviewPage.result.nextAfter, null);
  const { payload: searchedReview } = await post('assigned reviewer searches whole queue', 'workflow/reviewSearchPage', 200, staffCookie,
    { orgId: ownOrg, courseId, after: null, status: 'needs_review', query: '' });
  assert.equal(searchedReview.result.submissions.length, 1);
  assert.equal(searchedReview.result.submissions[0].content, labSubmission.content);
  await post('queue search rejects malformed status', 'workflow/reviewSearchPage', 400, staffCookie,
    { orgId: ownOrg, courseId, after: null, status: 'invalid', query: '' });
  await post('queue search rejects another tenant', 'workflow/reviewSearchPage', 403, staffCookie,
    { orgId: otherOrg, courseId, after: null, status: 'all', query: '' });
  const { payload: queue } = await post('assigned reviewer sees submitted lab', 'workflow/reviewQueue', 200, staffCookie, { orgId: ownOrg, courseId });
  assert.equal(queue.result.length, 1);
  assert.equal(queue.result[0].content, labSubmission.content);
  assert.equal(queue.result[0].score, null);
  await post('assigned reviewer records grade and feedback', 'workflow/reviewLab', 200, staffCookie, reviewInput);
  await post('identical review retry succeeds', 'workflow/reviewLab', 200, staffCookie, reviewInput);
  await post('changed review is rejected', 'workflow/reviewLab', 409, staffCookie, { ...reviewInput, score: 90 });
  const { payload: stillHidden } = await post('saved review stays hidden until release', 'workflow/labGrades', 200, cookie, { orgId: ownOrg });
  assert.deepEqual(stillHidden.result, []);
  await raceRevocation(owner,
    () => owner.query('UPDATE venture_data.organizations SET active=false WHERE org_id=$1', [ownOrg]),
    () => owner.query('UPDATE venture_data.organizations SET active=true WHERE org_id=$1', [ownOrg]),
    'SELECT venture_cmd.release_lab_grade($1,$2,$3)', [authorSubject, ownOrg, labReceipt.result],
    'grade release waits for and observes organisation suspension');
  await post('assigned reviewer releases the grade', 'workflow/releaseLab', 200, staffCookie, { orgId: ownOrg, submissionId: labReceipt.result });
  await post('release retry is idempotent', 'workflow/releaseLab', 200, staffCookie, { orgId: ownOrg, submissionId: labReceipt.result });
  const { payload: visible } = await post('student sees released grade and feedback', 'workflow/labGrades', 200, cookie, { orgId: ownOrg });
  assert.equal(visible.result.length, 1);
  assert.equal(visible.result[0].score, 85);
  assert.equal(visible.result[0].feedback, 'Good explanation.');
  const auditReview = await owner.query('SELECT action FROM venture_audit.lab_review_events WHERE org_id=$1 AND submission_id=$2 ORDER BY action', [ownOrg, labReceipt.result]);
  assert.deepEqual(auditReview.rows.map(row => row.action), ['release', 'review']);
  await owner.query("DELETE FROM venture_limits.buckets WHERE route='submit' AND subject=(SELECT auth_subject FROM venture_data.people WHERE person_id=$1)", [person]);
  const correction = { orgId: ownOrg, submissionId: labReceipt.result, correctionId: randomUUID(), score: 92, feedback: 'Corrected feedback.', reason: 'Scoring error' };
  await post('student cannot propose grade correction', 'workflow/proposeCorrection', 403, cookie, correction);
  await post('reviewer proposes correction', 'workflow/proposeCorrection', 200, staffCookie, correction);
  await post('same correction retry is idempotent', 'workflow/proposeCorrection', 200, staffCookie, correction);
  await post('different pending correction is rejected', 'workflow/proposeCorrection', 409, staffCookie, { ...correction, correctionId: randomUUID() });
  await post('proposer cannot approve own correction', 'workflow/approveCorrection', 403, staffCookie,
    { orgId: ownOrg, submissionId: labReceipt.result, correctionId: correction.correctionId });
  const { payload: pendingGrade } = await post('pending correction remains invisible to student', 'workflow/labGrades', 200, cookie, { orgId: ownOrg });
  assert.equal(pendingGrade.result[0].score, 85);
  const { payload: pendingCorrectionPage } = await post('student feedback shows pending correction state', 'workflow/studentLabGradePage', 200, cookie, { orgId: ownOrg, after: null });
  const pendingCorrectionGrade = pendingCorrectionPage.result.grades.find((item: { labId: string }) => item.labId === labId);
  assert.equal(pendingCorrectionGrade?.correctionStatus, 'pending');
  assert.equal(pendingCorrectionGrade?.score, 85);
  assert.equal(pendingCorrectionGrade?.correctionReason, undefined);
  assert.equal(pendingCorrectionGrade?.proposedScore, undefined);
  const authClient = createClient(syntheticAuthOrigin, process.env.VENTURE_SUPABASE_PUBLISHABLE_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch: (input, init) => fetch(input, { ...init, signal: AbortSignal.timeout(12000) }) },
  }).auth;
  const signIn = await authClient.signInWithPassword({ email: approver.email, password: approver.password });
  assert.ok(!signIn.error, `Approver password sign-in failed (code ${signIn.error?.code ?? 'unknown'}, status ${signIn.error?.status ?? 'unknown'}, type ${signIn.error?.name ?? 'unknown'})`);
  const factor = await authClient.mfa.enroll({ factorType: 'totp', friendlyName: 'Disposable approver' });
  assert.ok(!factor.error, `Approver MFA enrollment failed (code ${factor.error?.code ?? 'unknown'}, status ${factor.error?.status ?? 'unknown'}, type ${factor.error?.name ?? 'unknown'})`);
  const secret = factor.data.totp.secret;
  if (Date.now() % 30000 > 25000) await delay(30000 - Date.now() % 30000 + 200);
  const step = Math.floor(Date.now() / 30000);
  const verified = await authClient.mfa.challengeAndVerify({ factorId: factor.data.id, code: totp(secret, step) });
  assert.ok(!verified.error, `Approver MFA verification failed (code ${verified.error?.code ?? 'unknown'}, status ${verified.error?.status ?? 'unknown'}, type ${verified.error?.name ?? 'unknown'})`);
  await delay(Math.max(0, (step + 1) * 30000 + 350 - Date.now()));
  const login = await post('independent reviewer signs in with MFA', 'auth/sign-in', 200, undefined,
    { email: approver.email, password: approver.password, code: totp(secret, Math.floor(Date.now() / 30000)) });
  assert.ok(login.cookie);
  const approval = { orgId: ownOrg, submissionId: labReceipt.result, correctionId: correction.correctionId };
  await post('independent reviewer cannot approve across tenants', 'workflow/approveCorrection', 403, login.cookie, { ...approval, orgId: otherOrg });
  const { payload: proposals } = await post('independent reviewer sees the proposal', 'workflow/corrections', 200, login.cookie,
    { orgId: ownOrg, submissionId: labReceipt.result });
  assert.equal(proposals.result[0].reason, correction.reason);
  await post('independent reviewer approves correction', 'workflow/approveCorrection', 200, login.cookie, approval);
  await post('same approval retry is idempotent', 'workflow/approveCorrection', 200, login.cookie, approval);
  const { payload: corrected } = await post('student sees corrected grade only after approval', 'workflow/labGrades', 200, cookie, { orgId: ownOrg });
  assert.equal(corrected.result[0].score, 92);
  assert.equal(corrected.result[0].feedback, correction.feedback);
  const { payload: approvedCorrectionPage } = await post('student feedback shows approved correction state', 'workflow/studentLabGradePage', 200, cookie, { orgId: ownOrg, after: null });
  const approvedCorrectionGrade = approvedCorrectionPage.result.grades.find((item: { labId: string }) => item.labId === labId);
  assert.equal(approvedCorrectionGrade?.correctionStatus, 'approved');
  assert.equal(approvedCorrectionGrade?.score, 92);
  assert.equal(approvedCorrectionGrade?.feedback, correction.feedback);
  const correctionAudit = await owner.query('SELECT action FROM venture_audit.lab_correction_events WHERE org_id=$1 AND correction_id=$2 ORDER BY action', [ownOrg, correction.correctionId]);
  assert.deepEqual(correctionAudit.rows.map(row => row.action), ['approved', 'proposed']);
  await owner.query("DELETE FROM venture_limits.buckets WHERE route='submit' AND subject IN ($1,$2)", [approver.subject, (await owner.query('SELECT auth_subject FROM venture_data.people WHERE person_id=$1', [person])).rows[0].auth_subject]);
  const rejected = { ...correction, correctionId: randomUUID(), score: 70, reason: 'Second proposal' };
  await post('reviewer proposes another correction', 'workflow/proposeCorrection', 200, staffCookie, rejected);
  const rejection = { orgId: ownOrg, submissionId: labReceipt.result, correctionId: rejected.correctionId, reason: 'Evidence is insufficient' };
  await post('proposer cannot reject own correction', 'workflow/rejectCorrection', 403, staffCookie, rejection);
  await post('independent reviewer rejects correction', 'workflow/rejectCorrection', 200, login.cookie, rejection);
  await post('identical rejection retry succeeds', 'workflow/rejectCorrection', 200, login.cookie, rejection);
  await post('rejected correction cannot be approved', 'workflow/approveCorrection', 409, login.cookie, { orgId: ownOrg, submissionId: labReceipt.result, correctionId: rejected.correctionId });
  const { payload: unchanged } = await post('rejection preserves prior approved grade', 'workflow/labGrades', 200, cookie, { orgId: ownOrg });
  assert.equal(unchanged.result[0].score, 92);
  const { payload: rejectedCorrectionPage } = await post('student feedback shows rejected correction state', 'workflow/studentLabGradePage', 200, cookie, { orgId: ownOrg, after: null });
  const rejectedCorrectionGrade = rejectedCorrectionPage.result.grades.find((item: { labId: string }) => item.labId === labId);
  assert.equal(rejectedCorrectionGrade?.correctionStatus, 'rejected');
  assert.equal(rejectedCorrectionGrade?.score, 92);
  assert.equal(rejectedCorrectionGrade?.rejectionReason, undefined);
  const { payload: history } = await post('reviewers see the rejection reason', 'workflow/corrections', 200, login.cookie, { orgId: ownOrg, submissionId: labReceipt.result });
  assert.equal(history.result.find((item: { correctionId: string }) => item.correctionId === rejected.correctionId).rejectionReason, rejection.reason);
  const raceId = randomUUID();
  await post('reviewer may propose after a rejection', 'workflow/proposeCorrection', 200, staffCookie, { ...rejected, correctionId: raceId });
  const gatewayUrl = new URL(process.env.VENTURE_DATABASE_URL!);
  const gatewayConfig = { host: gatewayUrl.hostname, port: Number(gatewayUrl.port), database: 'postgres', user: gatewayUrl.username,
    password: decodeURIComponent(gatewayUrl.password), ssl: { ca: process.env.VENTURE_DATABASE_CA, rejectUnauthorized: true },
    connectionTimeoutMillis: 6000, query_timeout: 10000 };
  const first = new Client(gatewayConfig), second = new Client(gatewayConfig);
  try {
    await Promise.all([first.connect(), second.connect()]);
    const results = await Promise.allSettled([
      first.query('SELECT venture_cmd.approve_lab_correction($1,$2,$3,$4)', [approver.subject, ownOrg, labReceipt.result, raceId]),
      second.query('SELECT venture_cmd.reject_lab_correction($1,$2,$3,$4,$5)', [approver.subject, ownOrg, labReceipt.result, raceId, 'Race decision']),
    ]);
    assert.equal(results.filter(result => result.status === 'fulfilled').length, 1);
    assert.equal(results.filter(result => result.status === 'rejected' && result.reason.code === '55000').length, 1);
    const decisions = await owner.query('SELECT count(*)::int AS n FROM venture_audit.lab_correction_events WHERE org_id=$1 AND correction_id=$2 AND action IN ($3,$4)', [ownOrg, raceId, 'approved', 'rejected']);
    assert.equal(decisions.rows[0].n, 1);
    console.log('ok - simultaneous approval and rejection serialize to one audited decision');
    const nextId = randomUUID();
    await owner.query("DELETE FROM venture_limits.buckets WHERE route='submit' AND subject=(SELECT auth_subject FROM venture_data.people WHERE person_id=$1)", [person]);
    await post('reviewer starts lifecycle lock check', 'workflow/proposeCorrection', 200, staffCookie, { ...rejected, correctionId: nextId });
    await owner.query('BEGIN');
    try {
      await owner.query('UPDATE venture_data.course_staff SET can_grade=false WHERE org_id=$1 AND course_id=$2 AND person_id=$3', [ownOrg, courseId, approver.person]);
      await first.query('BEGIN');
      const { rows: [backend] } = await first.query('SELECT pg_backend_pid() AS pid');
      const pending = first.query('SELECT venture_cmd.approve_lab_correction($1,$2,$3,$4)', [approver.subject, ownOrg, labReceipt.result, nextId]);
      const assertion = assert.rejects(pending, { code: '42501' });
      void assertion.catch(() => {});
      const end = Date.now() + 4000;
      for (;;) {
        const { rows: [state] } = await owner.query('SELECT cardinality(pg_blocking_pids($1))>0 AS blocked', [backend.pid]);
        if (state.blocked) break;
        assert.ok(Date.now() < end, 'approval waited for reviewer permission lock');
        await delay(30);
      }
      await owner.query('COMMIT');
      await assertion;
      console.log('ok - approval waits for and observes concurrent grading-permission revocation');
    } finally {
      await owner.query('ROLLBACK');
      await owner.query('UPDATE venture_data.course_staff SET can_grade=true WHERE org_id=$1 AND course_id=$2 AND person_id=$3', [ownOrg, courseId, approver.person]);
      await first.query('ROLLBACK');
    }
  } finally {
    await Promise.allSettled([first.end(), second.end()]);
  }
  await owner.query("DELETE FROM venture_limits.buckets WHERE route='submit' AND subject=$1", [authorSubject]);
  const { payload: oldEditions } = await post('learner reads quiz edition metadata', 'workflow/quizzesV3', 200, cookie, { orgId: ownOrg });
  const originalReceipt = oldEditions.result.find((q: { quizId: string }) => q.quizId === quizId)?.receipt;
  assert.ok(originalReceipt, 'Original quiz must already have a receipt');
  await post('learner cannot load quiz author answers', 'workflow/quizRevisionState', 403, cookie, { orgId: ownOrg, quizId });
  await post('quiz editor rejects a different tenant', 'workflow/quizRevisionState', 403, staffCookie, { orgId: otherOrg, quizId });
  const { payload: editState } = await post('assigned author loads quiz revision', 'workflow/quizRevisionState', 200, staffCookie, { orgId: ownOrg, quizId });
  assert.equal(editState.result.version, 1);
  const quizDraft = { orgId: ownOrg, quizId, expectedVersion: 0, title: 'Revised synthetic quiz', prompt: 'New immutable edition question', options: ['Revision A', 'Revision B'], correctIndex: 1 };
  await post('author saves quiz draft', 'workflow/saveQuizRevisionDraft', 200, staffCookie, quizDraft);
  await post('identical quiz draft retry is safe', 'workflow/saveQuizRevisionDraft', 200, staffCookie, quizDraft);
  const quizPublish = { orgId: ownOrg, quizId, expectedVersion: 1, requestId: randomUUID() };
  const { payload: edition } = await post('author publishes separate quiz edition', 'workflow/publishQuizRevision', 200, staffCookie, quizPublish);
  assert.equal(edition.result.version, 2); assert.notEqual(edition.result.quizId, quizId);
  const { payload: editionRetry } = await post('quiz publication retry returns same edition', 'workflow/publishQuizRevision', 200, staffCookie, quizPublish);
  assert.deepEqual(editionRetry.result, edition.result);
  const { payload: editionHistory } = await post('author reads quiz edition history', 'workflow/quizRevisionHistory', 200, staffCookie, { orgId: ownOrg, quizId, beforeVersion: null });
  assert.deepEqual(editionHistory.result.versions.map((q: { version: number }) => q.version), [2, 1]);
  const { payload: newEditions } = await post('learner sees distinct editions without losing receipt', 'workflow/quizzesV3', 200, cookie, { orgId: ownOrg });
  assert.equal(newEditions.result.find((q: { quizId: string }) => q.quizId === quizId)?.receipt, originalReceipt);
  assert.equal(newEditions.result.find((q: { quizId: string }) => q.quizId === edition.result.quizId)?.edition, 2);
  assert.ok(newEditions.result.every((q: object) => !Object.hasOwn(q, 'correct') && !Object.hasOwn(q, 'options') && !Object.hasOwn(q, 'prompt')));
  const { payload: newAttempt } = await post('learner starts the new immutable quiz edition', 'workflow/startQuizV2', 200, cookie, { orgId: ownOrg, quizId: edition.result.quizId });
  assert.equal(newAttempt.result.prompt, quizDraft.prompt); assert.notEqual(newAttempt.result.attemptId, originalReceipt);
  const { payload: quizAttemptHistory } = await post('learner loads private paginated quiz attempt history', 'workflow/studentQuizAttemptHistoryPage', 200, cookie,
    { orgId: ownOrg, afterDeadline: null, afterAttemptId: null });
  assert.equal(quizAttemptHistory.result.attempts.length, 2);
  assert.equal(quizAttemptHistory.result.attempts.find((item: { attemptId: string }) => item.attemptId === originalReceipt)?.status, 'submitted');
  assert.equal(quizAttemptHistory.result.attempts.find((item: { attemptId: string }) => item.attemptId === newAttempt.result.attemptId)?.status, 'in_progress');
  assert.ok(quizAttemptHistory.result.attempts.every((item: object) => !Object.hasOwn(item, 'prompt') && !Object.hasOwn(item, 'options') && !Object.hasOwn(item, 'score')));
  const { payload: otherTenantQuizHistory } = await post('quiz history is tenant-scoped', 'workflow/studentQuizAttemptHistoryPage', 200, cookie,
    { orgId: otherOrg, afterDeadline: null, afterAttemptId: null });
  assert.deepEqual(otherTenantQuizHistory.result.attempts, []);
  await post('quiz history rejects a partial cursor', 'workflow/studentQuizAttemptHistoryPage', 400, cookie,
    { orgId: ownOrg, afterDeadline: null, afterAttemptId: randomUUID() });
  await owner.query("DELETE FROM venture_limits.buckets WHERE route='submit' AND subject=$1",[authorSubject]);
  const {payload:beforeLabEditions}=await post('learner reads lab edition metadata','workflow/labsV2',200,cookie,{orgId:ownOrg});
  assert.equal(beforeLabEditions.result.find((l:{labId:string})=>l.labId===labId)?.edition,1);
  const {payload:beforeGrades}=await post('original lab grade before lab revision','workflow/labGrades',200,cookie,{orgId:ownOrg});
  const beforeGrade=beforeGrades.result.find((l:{labId:string})=>l.labId===labId);assert.ok(beforeGrade);
  await post('learner cannot load private lab revision','workflow/labRevisionState',403,cookie,{orgId:ownOrg,labId});
  await post('lab revision rejects another tenant','workflow/labRevisionState',403,staffCookie,{orgId:otherOrg,labId});
  const {payload:labState}=await post('assigned author loads lab revision','workflow/labRevisionState',200,staffCookie,{orgId:ownOrg,labId});
  assert.equal(labState.result.version,1);
  const rubricCriteria=[{id:randomUUID(),label:'Correctness',description:'Meets required behavior.',maxPoints:70},{id:randomUUID(),label:'Clarity',description:'Readable and explained.',maxPoints:30}];
  const labContent={title:'Revised synthetic lab',instructions:'Updated lab instructions',language:'python',starterCode:'print("saved")\n',cases:[
    {label:'Public',input:'sample',expected:'public-output',visibility:'sample'},
    {label:'Private',input:'hidden',expected:'REVISION_PRIVATE',visibility:'private'},
  ],rubric:rubricCriteria};
  const labDraft={orgId:ownOrg,labId,expectedVersion:0,content:labContent};
  await post('author saves lab revision draft','workflow/saveLabRevisionDraft',200,staffCookie,labDraft);
  await post('identical lab draft retry is safe','workflow/saveLabRevisionDraft',200,staffCookie,labDraft);
  const labPublication={orgId:ownOrg,labId,expectedVersion:1,requestId:randomUUID()};
  const {payload:labEdition}=await post('author publishes immutable lab edition','workflow/publishLabRevision',200,staffCookie,labPublication);
  assert.equal(labEdition.result.version,2);assert.notEqual(labEdition.result.labId,labId);
  const {payload:labEditionRetry}=await post('lab publication retry returns same edition','workflow/publishLabRevision',200,staffCookie,labPublication);
  assert.deepEqual(labEditionRetry.result,labEdition.result);
  const {payload:labSamples}=await post('new lab edition exposes only sample cases','workflow/studentLabSamples',200,cookie,{orgId:ownOrg,labId:labEdition.result.labId});
  assert.deepEqual(labSamples.result,[{label:'Public',input:'sample',expected:'public-output'}]);
  const {payload:labStarter}=await post('new edition preserves exact starter source','workflow/studentLabStarter',200,cookie,{orgId:ownOrg,labId:labEdition.result.labId});
  assert.equal(labStarter.result.starterCode,labContent.starterCode);
  assert.deepEqual(labStarter.result.rubric.map((item:{id:string;maxPoints:number})=>({id:item.id,maxPoints:item.maxPoints})),rubricCriteria.map(({id,maxPoints})=>({id,maxPoints})));
  const {payload:oldWork}=await post('original lab receipt survives revision','workflow/labSubmission',200,cookie,{orgId:ownOrg,labId});
  assert.equal(oldWork.result.submissionId,labReceipt.result);assert.equal(oldWork.result.content,labSubmission.content);
  const {payload:afterGrades}=await post('original released grade survives lab revision','workflow/labGrades',200,cookie,{orgId:ownOrg});
  assert.deepEqual(afterGrades.result.find((l:{labId:string})=>l.labId===labId),beforeGrade);
  const {payload:newWork}=await post('learner submits new lab edition separately','workflow/submitLab',200,cookie,{orgId:ownOrg,labId:labEdition.result.labId,content:'New synthetic submission'});
  assert.notEqual(newWork.result,labReceipt.result);
  const {payload:versionedQueue}=await post('review queue identifies lab edition','workflow/reviewSearchPageV2',200,staffCookie,{orgId:ownOrg,courseId,after:null,status:'all',query:''});
  assert.equal(versionedQueue.result.submissions.find((item:{submissionId:string})=>item.submissionId===newWork.result)?.edition,2);
  assert.equal(versionedQueue.result.submissions.find((item:{submissionId:string})=>item.submissionId===labReceipt.result)?.edition,1);
  const rubricQueueItem=versionedQueue.result.submissions.find((item:{submissionId:string})=>item.submissionId===newWork.result);
  assert.deepEqual(rubricQueueItem.rubric.map((item:{id:string})=>item.id),rubricCriteria.map(item=>item.id));
  await post('learner cannot see unreleased rubric grade','workflow/studentLabGradePage',200,cookie,{orgId:ownOrg,after:null}).then(({payload})=>
    assert.equal(payload.result.grades.some((item:{labId:string})=>item.labId===labEdition.result.labId),false));
  const rubricScores=[{criterionId:rubricCriteria[0].id,score:60},{criterionId:rubricCriteria[1].id,score:24}];
  const {payload:scoredLab}=await post('reviewer scores the published rubric','workflow/reviewLabWithRubric',200,staffCookie,{orgId:ownOrg,submissionId:newWork.result,rubricScores,feedback:'Clear and correct.'});
  assert.equal(scoredLab.result.score,84);assert.equal(scoredLab.result.rubricScores.length,2);
  const {payload:reviewedQueue}=await post('review queue retains criterion score snapshot','workflow/reviewSearchPageV2',200,staffCookie,{orgId:ownOrg,courseId,after:null,status:'awaiting_release',query:''});
  assert.equal(reviewedQueue.result.submissions.find((item:{submissionId:string})=>item.submissionId===newWork.result)?.rubricScores.length,2);
  await post('staff releases rubric grade','workflow/releaseLab',200,staffCookie,{orgId:ownOrg,submissionId:newWork.result});
  const {payload:releasedLabGrades}=await post('learner sees released rubric breakdown','workflow/studentLabGradePage',200,cookie,{orgId:ownOrg,after:null});
  const releasedRubricGrade=releasedLabGrades.result.grades.find((item:{labId:string})=>item.labId===labEdition.result.labId);
  assert.equal(releasedRubricGrade.score,84);assert.equal(releasedRubricGrade.rubricScores.length,2);
  await post('learner cannot inspect quiz answers','workflow/quizRevisionEdition',403,cookie,{orgId:ownOrg,quizId,version:1});
  await post('learner cannot inspect private lab cases','workflow/labRevisionEdition',403,cookie,{orgId:ownOrg,labId,version:1});
  await post('quiz inspection rejects another tenant','workflow/quizRevisionEdition',403,staffCookie,{orgId:otherOrg,quizId,version:1});
  await post('lab inspection rejects another tenant','workflow/labRevisionEdition',403,staffCookie,{orgId:otherOrg,labId,version:1});
  const {payload:oldQuizView}=await post('author inspects original immutable question and key','workflow/quizRevisionEdition',200,staffCookie,{orgId:ownOrg,quizId,version:1});
  assert.deepEqual(oldQuizView.result.content,editState.result.published);
  const {payload:newQuizView}=await post('author inspects revised immutable question and key','workflow/quizRevisionEdition',200,staffCookie,{orgId:ownOrg,quizId,version:2});
  assert.equal(newQuizView.result.content.prompt,quizDraft.prompt);
  assert.equal(newQuizView.result.content.options[newQuizView.result.content.correct],quizDraft.options[quizDraft.correctIndex]);
  const {payload:oldLabView}=await post('author inspects original immutable lab content','workflow/labRevisionEdition',200,staffCookie,{orgId:ownOrg,labId,version:1});
  assert.deepEqual(oldLabView.result.content,labState.result.published);
  const {payload:newLabView}=await post('author inspects revised private cases','workflow/labRevisionEdition',200,staffCookie,{orgId:ownOrg,labId,version:2});
  assert.equal(newLabView.result.content.cases[1].expected,labContent.cases[1].expected);
  const {payload:missingQuizView}=await post('unpublished quiz edition is unavailable','workflow/quizRevisionEdition',200,staffCookie,{orgId:ownOrg,quizId,version:99});
  assert.equal(missingQuizView.result,null);
  await post('inspection rejects invalid version','workflow/labRevisionEdition',400,staffCookie,{orgId:ownOrg,labId,version:0});
  const completionRules={quizzes:[{assessmentId:quizId,minimumScore:100}],labs:[{assessmentId:labId,minimumScore:60}]};
  const completionRequest={orgId:ownOrg,courseId,expectedVersion:0,requestId:randomUUID(),rules:completionRules};
  await owner.query("DELETE FROM venture_limits.buckets WHERE route='submit' AND subject=(SELECT auth_subject FROM venture_data.people WHERE person_id=$1)",[person]);
  await post('student cannot publish completion criteria','workflow/publishCompletionPolicy',403,cookie,completionRequest);
  await post('completion criteria require assigned tenant author','workflow/completionPolicy',403,staffCookie,{orgId:otherOrg,courseId});
  const {payload:initialPolicy}=await post('author publishes exact immutable completion criteria','workflow/publishCompletionPolicy',200,staffCookie,completionRequest);
  assert.equal(initialPolicy.result.version,1);assert.equal(initialPolicy.result.quizzes[0].assessmentId,quizId);assert.equal(initialPolicy.result.labs[0].assessmentId,labId);
  const {payload:retryPolicy}=await post('criteria publication retry preserves original version','workflow/publishCompletionPolicy',200,staffCookie,completionRequest);
  assert.deepEqual(retryPolicy.result,initialPolicy.result);
  const {payload:studentPolicy}=await post('enrolled student reads published criteria','workflow/studentCompletionPolicy',200,cookie,{orgId:ownOrg,courseId});
  assert.deepEqual(studentPolicy.result,initialPolicy.result);
  for(const item of [...studentPolicy.result.quizzes,...studentPolicy.result.labs]) assert.deepEqual(Object.keys(item).sort(),['assessmentId','edition','minimumScore','title']);
  await post('student criteria read rejects another tenant','workflow/studentCompletionPolicy',403,cookie,{orgId:otherOrg,courseId});
  await post('stale criteria publication cannot overwrite another version','workflow/publishCompletionPolicy',409,staffCookie,{...completionRequest,requestId:randomUUID()});
  await post('empty completion rules are rejected','workflow/publishCompletionPolicy',400,staffCookie,{...completionRequest,requestId:randomUUID(),expectedVersion:1,rules:{quizzes:[],labs:[]}});
  const {payload:criteriaHistory}=await post('criteria history retains exact published snapshot','workflow/completionPolicyHistory',200,staffCookie,{orgId:ownOrg,courseId,beforeVersion:null});
  assert.deepEqual(criteriaHistory.result.policies,[initialPolicy.result]);
  await owner.query("DELETE FROM venture_limits.buckets WHERE route='submit' AND subject=$1",[authorSubject]);
  const {payload:unreleasedQuizGrades}=await post('unreleased quiz scores stay private','workflow/studentQuizGradePage',200,cookie,{orgId:ownOrg,courseId,after:null});
  assert.deepEqual(unreleasedQuizGrades.result.grades,[]);
  const {payload:unreleasedCompletion}=await post('completion does not reveal unreleased quiz score','workflow/completionStatus',200,cookie,{orgId:ownOrg,courseId,expectedVersion:1});
  assert.equal(unreleasedCompletion.result.evaluation.eligible,false);assert.equal(unreleasedCompletion.result.evaluation.quizzes[0].score,null);assert.equal(unreleasedCompletion.result.evaluation.quizzes[0].status,'awaiting_release');
  const {payload:quizReviewPage}=await post('assigned grader reads submitted quiz score queue','workflow/quizGradeReviewPage',200,staffCookie,{orgId:ownOrg,courseId,after:null});
  assert.ok(quizReviewPage.result.attempts.some((item:{attemptId:string})=>item.attemptId===originalReceipt));
  await post('student cannot read staff quiz review queue','workflow/quizGradeReviewPage',403,cookie,{orgId:ownOrg,courseId,after:null});
  await post('student cannot release quiz grades','workflow/releaseQuizGrade',403,cookie,{orgId:ownOrg,attemptId:originalReceipt});
  await post('quiz grade release rejects another tenant','workflow/releaseQuizGrade',403,staffCookie,{orgId:otherOrg,attemptId:originalReceipt});
  const {payload:quizRelease}=await post('grader explicitly releases submitted quiz score','workflow/releaseQuizGrade',200,staffCookie,{orgId:ownOrg,attemptId:originalReceipt});
  const {payload:quizReleaseRetry}=await post('quiz grade release retry is idempotent','workflow/releaseQuizGrade',200,staffCookie,{orgId:ownOrg,attemptId:originalReceipt});
  assert.deepEqual(quizReleaseRetry.result,quizRelease.result);
  const {payload:visibleQuizGrades}=await post('learner sees own quiz score after release','workflow/studentQuizGradePage',200,cookie,{orgId:ownOrg,courseId,after:null});
  assert.equal(visibleQuizGrades.result.grades.length,1);
  const releasedQuizGrade=visibleQuizGrades.result.grades[0];assert.equal(releasedQuizGrade.attemptId,originalReceipt);
  assert.deepEqual(Object.keys(releasedQuizGrade).sort(),['attemptId','edition','quizId','releasedAt','score','title']);
  const storedQuizScore=(await owner.query('SELECT score*100 AS score FROM venture_secret.graded_answers WHERE org_id=$1 AND attempt_id=$2',[ownOrg,originalReceipt])).rows[0].score;
  assert.equal(releasedQuizGrade.score,storedQuizScore);
  assert.equal((await owner.query('SELECT count(*)::int AS n FROM venture_audit.quiz_release_events WHERE org_id=$1 AND attempt_id=$2',[ownOrg,originalReceipt])).rows[0].n,1);
  await post('released quiz scores remain hidden across tenants','workflow/studentQuizGradePage',403,cookie,{orgId:otherOrg,courseId,after:null});
  await owner.query('UPDATE venture_data.enrollments SET active=false WHERE org_id=$1 AND course_id=$2 AND person_id=$3',[ownOrg,courseId,learner.person]);
  try {await post('revoked enrollment hides already released quiz scores','workflow/studentQuizGradePage',403,cookie,{orgId:ownOrg,courseId,after:null});}
  finally{await owner.query('UPDATE venture_data.enrollments SET active=true WHERE org_id=$1 AND course_id=$2 AND person_id=$3',[ownOrg,courseId,learner.person]);}
  for(const actorSubject of [authorSubject,learner.subject,approver.subject])await owner.query("DELETE FROM venture_limits.buckets WHERE route='submit' AND subject=$1",[actorSubject]);
  const privateScope={orgId:ownOrg,courseId};
  const privateRules={quizzes:[],labs:[{assessmentId:labId,minimumScore:60}]};
  await post('author publishes next explicit completion policy','workflow/publishCompletionPolicy',200,staffCookie,{...privateScope,expectedVersion:1,requestId:randomUUID(),rules:privateRules});
  await post('completion refuses a silently changed policy','workflow/completionStatus',409,cookie,{...privateScope,expectedVersion:1});
  const {payload:eligibleCompletion}=await post('released assessment evidence satisfies explicit criteria','workflow/completionStatus',200,cookie,{...privateScope,expectedVersion:2});assert.equal(eligibleCompletion.result.evaluation.eligible,true);
  const {payload:privateIssue}=await post('learner creates private completion record','workflow/issueCompletion',200,cookie,{...privateScope,expectedVersion:2});
  const {payload:privateRetry}=await post('same completion request returns original record','workflow/issueCompletion',200,cookie,{...privateScope,expectedVersion:2});assert.deepEqual(privateRetry.result.record,privateIssue.result.record);
  for(const item of privateIssue.result.record.evidence.labs)assert.deepEqual(Object.keys(item).sort(),['assessmentId','correctionId','edition','evidenceId','gradedAt','minimumScore','score','status','title']);
  await post('non-enrolled staff cannot read learner completion record','workflow/completionRecord',403,login.cookie,{...privateScope,policyVersion:2});
  await post('completion record is hidden across tenants','workflow/completionRecord',403,cookie,{...privateScope,orgId:otherOrg,policyVersion:2});
  await post('completion endpoint rejects forged learner identity','workflow/completionRecord',400,cookie,{...privateScope,policyVersion:2,personId:person});
  const {payload:privateHistory}=await post('learner loads private issuance history','workflow/completionRecordHistory',200,cookie,{...privateScope,beforeVersion:null});assert.equal(privateHistory.result.records.length,1);
  const completionCorrection=randomUUID();
  const {payload:openCompletionCorrections}=await post('load existing correction state before completion validity check','workflow/corrections',200,staffCookie,{orgId:ownOrg,submissionId:labReceipt.result});
  const pendingCompletionCorrections=openCompletionCorrections.result.filter((item:{approvedAt:string|null;rejectedAt:string|null})=>!item.approvedAt&&!item.rejectedAt);
  assert.ok(pendingCompletionCorrections.length<=1);
  for(const pendingCorrection of pendingCompletionCorrections)await post('resolve synthetic pending lock-check correction','workflow/rejectCorrection',200,login.cookie,{orgId:ownOrg,submissionId:labReceipt.result,correctionId:pendingCorrection.correctionId,reason:'Synthetic completion test setup'});
  await post('reviewer proposes correction after private issuance','workflow/proposeCorrection',200,staffCookie,{orgId:ownOrg,submissionId:labReceipt.result,correctionId:completionCorrection,score:10,feedback:'Completion validity check',reason:'Synthetic correction'});
  const {payload:pendingValidity}=await post('pending correction preserves released completion validity','workflow/completionRecord',200,cookie,{...privateScope,policyVersion:2});assert.equal(pendingValidity.result.evaluation.eligible,true);
  await post('independent reviewer approves completion-affecting correction','workflow/approveCorrection',200,login.cookie,{orgId:ownOrg,submissionId:labReceipt.result,correctionId:completionCorrection});
  const {payload:correctedValidity}=await post('approved correction changes current completion validity','workflow/completionRecord',200,cookie,{...privateScope,policyVersion:2});assert.equal(correctedValidity.result.evaluation.eligible,false);assert.deepEqual(correctedValidity.result.record,privateIssue.result.record);
  const {payload:correctedRetry}=await post('completion retry after correction preserves issue evidence','workflow/issueCompletion',200,cookie,{...privateScope,expectedVersion:2});assert.deepEqual(correctedRetry.result.record,privateIssue.result.record);assert.equal(correctedRetry.result.evaluation.eligible,false);
  await post('author publishes criteria for new issuance version','workflow/publishCompletionPolicy',200,staffCookie,{...privateScope,expectedVersion:2,requestId:randomUUID(),rules:{...privateRules,labs:[{assessmentId:labId,minimumScore:1}]}});
  const {payload:olderPrivateRecord}=await post('older record does not imply latest policy satisfaction','workflow/completionRecord',200,cookie,{...privateScope,policyVersion:2});assert.equal(olderPrivateRecord.result.isCurrentPolicy,false);
  const {payload:nextPrivateIssue}=await post('new policy issues a separate private record','workflow/issueCompletion',200,cookie,{...privateScope,expectedVersion:3});assert.notEqual(nextPrivateIssue.result.record.recordId,privateIssue.result.record.recordId);
  assert.equal((await owner.query('SELECT count(*)::int AS n FROM venture_audit.completion_issue_events WHERE org_id=$1',[ownOrg])).rows[0].n,2);
  await owner.query('UPDATE venture_data.enrollments SET active=false WHERE org_id=$1 AND course_id=$2 AND person_id=$3',[ownOrg,courseId,learner.person]);
  try{await post('revoked enrollment hides issued completion record','workflow/completionRecord',403,cookie,{...privateScope,policyVersion:2});await post('revoked enrollment hides completion history','workflow/completionRecordHistory',403,cookie,{...privateScope,beforeVersion:null});}
  finally{await owner.query('UPDATE venture_data.enrollments SET active=true WHERE org_id=$1 AND course_id=$2 AND person_id=$3',[ownOrg,courseId,learner.person]);}
  const staffScope={...privateScope,learnerId:learner.person};
  const {payload:staffRoster}=await post('grader loads scoped completion roster','workflow/staffCompletionLearners',200,staffCookie,{...privateScope,after:null,prefix:'',status:'all'});
  assert.ok(staffRoster.result.learners.some((item:{learnerId:string})=>item.learnerId===learner.person));
  const {payload:staffFiltered}=await post('grader filters current-record roster by learner ID','workflow/staffCompletionLearners',200,staffCookie,{...privateScope,after:null,prefix:learner.person.replaceAll('-',''),status:'current'});assert.equal(staffFiltered.result.learners.length,1);
  const {payload:staffCurrent}=await post('grader checks released current completion evidence','workflow/staffCompletionStatus',200,staffCookie,{...staffScope,expectedVersion:3});assert.equal(staffCurrent.result.evaluation.eligible,true);
  const {payload:staffOld}=await post('grader inspects immutable older completion record','workflow/staffCompletionRecord',200,staffCookie,{...staffScope,policyVersion:2});assert.deepEqual(staffOld.result.record,privateIssue.result.record);assert.equal(staffOld.result.evaluation.eligible,false);assert.equal(staffOld.result.isCurrentPolicy,false);
  const {payload:staffHistory}=await post('grader reads selected learner issue history','workflow/staffCompletionHistory',200,staffCookie,{...staffScope,beforeVersion:null});assert.equal(staffHistory.result.records.length,2);
  await post('student cannot use staff completion roster','workflow/staffCompletionLearners',403,cookie,{...privateScope,after:null,prefix:'',status:'all'});
  await post('staff completion record denies other tenant','workflow/staffCompletionRecord',403,staffCookie,{...staffScope,orgId:otherOrg,policyVersion:2});
  await post('staff completion input rejects unknown fields','workflow/staffCompletionHistory',400,staffCookie,{...staffScope,beforeVersion:null,subject:learner.subject});
  await owner.query('UPDATE venture_data.course_staff SET can_grade=false WHERE org_id=$1 AND course_id=$2 AND person_id=$3',[ownOrg,courseId,person]);
  try{await post('revoked grading permission hides completion record','workflow/staffCompletionRecord',403,staffCookie,{...staffScope,policyVersion:2});}
  finally{await owner.query('UPDATE venture_data.course_staff SET can_grade=true WHERE org_id=$1 AND course_id=$2 AND person_id=$3',[ownOrg,courseId,person]);}
  const {payload:legacyCourseProgress}=await post('legacy progress remains available alongside course pages','workflow/courseProgressV2',200,cookie,{orgId:ownOrg});
  const {payload:coursePage}=await post('learner searches enrolled courses on the server','workflow/courseProgressPageV2',200,cookie,{orgId:ownOrg,after:null,query:courseId});
  assert.deepEqual(coursePage.result.courses,[legacyCourseProgress.result.find((item:{courseId:string})=>item.courseId===courseId)]);assert.equal(coursePage.result.nextAfter,null);
  const {payload:emptyCourseSearch}=await post('student course search can return an empty page','workflow/courseProgressPageV2',200,cookie,{orgId:ownOrg,after:null,query:'No matching synthetic course title'});assert.deepEqual(emptyCourseSearch.result.courses,[]);
  await post('student course page rejects another tenant','workflow/courseProgressPageV2',403,cookie,{orgId:otherOrg,after:null,query:''});
  await post('student course page rejects a forged subject','workflow/courseProgressPageV2',400,cookie,{orgId:ownOrg,after:null,query:'',subject:learner.subject});
  await post('student course page validates cursor shape','workflow/courseProgressPageV2',400,cookie,{orgId:ownOrg,after:'invalid',query:''});
  const {payload:lessonPage}=await post('learner loads ordered lesson page and focused revision','workflow/studentCourseLessonPageV2',200,cookie,{orgId:ownOrg,courseId,after:null,focus:lessonId});
  assert.equal(lessonPage.result.lessons.length,1);assert.equal(lessonPage.result.nextAfter,null);assert.deepEqual(lessonPage.result.focusedLesson,lessonPage.result.lessons[0]);
  await post('lesson page rejects another tenant','workflow/studentCourseLessonPageV2',403,cookie,{orgId:otherOrg,courseId,after:null,focus:null});
  await post('lesson page rejects a forged subject','workflow/studentCourseLessonPageV2',400,cookie,{orgId:ownOrg,courseId,after:null,focus:null,subject:learner.subject});
  await post('lesson page validates cursor syntax','workflow/studentCourseLessonPageV2',400,cookie,{orgId:ownOrg,courseId,after:'invalid',focus:null});
  await post('lesson page rejects unknown valid cursor','workflow/studentCourseLessonPageV2',400,cookie,{orgId:ownOrg,courseId,after:randomUUID(),focus:null});
  await post('lesson page rejects combined continuation and focus','workflow/studentCourseLessonPageV2',400,cookie,{orgId:ownOrg,courseId,after:lessonId,focus:lessonId});
  const {payload:filteredLessonPage}=await post('student searches and filters the server-side lesson page','workflow/studentCourseLessonSearchPageV1',200,cookie,{orgId:ownOrg,courseId,after:null,focus:null,query:'',progress:'all'});
  assert.ok(Array.isArray(filteredLessonPage.result.lessons));
  await post('server lesson filter rejects another tenant','workflow/studentCourseLessonSearchPageV1',403,cookie,{orgId:otherOrg,courseId,after:null,focus:null,query:'',progress:'all'});
  await post('server lesson filter rejects an unknown progress state','workflow/studentCourseLessonSearchPageV1',400,cookie,{orgId:ownOrg,courseId,after:null,focus:null,query:'',progress:'not-started'});
  await post('server lesson filter rejects forged identity','workflow/studentCourseLessonSearchPageV1',400,cookie,{orgId:ownOrg,courseId,after:null,focus:null,query:'',progress:'all',subject:learner.subject});
  const {payload:dashboardLessonPage}=await post('student dashboard lessons use the paged endpoint','workflow/studentDashboardLessonPage',200,cookie,{orgId:ownOrg,after:null});
  assert.ok(Array.isArray(dashboardLessonPage.result.lessons));
  const {payload:studentQuizPage}=await post('student practice quizzes use the paged endpoint','workflow/studentQuizPage',200,cookie,{orgId:ownOrg,after:null});
  assert.ok(Array.isArray(studentQuizPage.result.quizzes));
  assert.ok(studentQuizPage.result.quizzes.every((item:{answer?:unknown;correctIndex?:unknown})=>item.answer===undefined&&item.correctIndex===undefined));
  const {payload:studentLabPage}=await post('student practice labs use the paged endpoint','workflow/studentLabPage',200,cookie,{orgId:ownOrg,after:null});
  assert.ok(Array.isArray(studentLabPage.result.labs));
  const {payload:studentLabGrades}=await post('student feedback uses the released-grade page','workflow/studentLabGradePage',200,cookie,{orgId:ownOrg,after:null});
  assert.ok(Array.isArray(studentLabGrades.result.grades));
  assert.ok(studentLabGrades.result.grades.every((item:{correctionStatus?:string;score?:number;feedback?:string})=>['none','pending','approved','rejected'].includes(item.correctionStatus??'')));
  assert.ok(studentLabGrades.result.grades.every((item:{proposedScore?:unknown;correctionReason?:unknown})=>item.proposedScore===undefined&&item.correctionReason===undefined));
  const {payload:otherTenantQuizzes}=await post('student dashboard pages return no data for another tenant','workflow/studentQuizPage',200,cookie,{orgId:otherOrg,after:null});
  assert.deepEqual(otherTenantQuizzes.result.quizzes,[]);
  await post('student dashboard pages reject a forged actor','workflow/studentLabPage',400,cookie,{orgId:ownOrg,after:null,subject:learner.subject});
  await post('student dashboard page cursor must be a UUID','workflow/studentLabGradePage',400,cookie,{orgId:ownOrg,after:'invalid'});
  const {payload:notificationPage}=await post('student sees own released-grade activity','workflow/studentNotificationsPage',200,cookie,{orgId:ownOrg,after:null});
  assert.ok(notificationPage.result.notifications.some((item:{id:string;type:string})=>item.id===labReceipt.result&&item.type==='lab_grade_released'));
  assert.ok(notificationPage.result.notifications.some((item:{type:string})=>item.type==='lab_grade_corrected'));
  assert.ok(notificationPage.result.notifications.some((item:{id:string;type:string;quizTitle?:string})=>item.id===originalReceipt&&item.type==='quiz_grade_released'&&item.quizTitle));
  assert.ok(notificationPage.result.notifications.every((item:{score?:unknown;feedback?:unknown;reason?:unknown;proposedScore?:unknown})=>item.score===undefined&&item.feedback===undefined&&item.reason===undefined&&item.proposedScore===undefined));
  await post('notification cursor rejects malformed timestamp','workflow/studentNotificationsPage',400,cookie,{orgId:ownOrg,after:{occurredAt:'bad',id:randomUUID(),type:'lab_grade_released'}});
  await post('notification cursor rejects invalid calendar date','workflow/studentNotificationsPage',400,cookie,{orgId:ownOrg,after:{occurredAt:'2027-02-31T12:00:00.000000Z',id:randomUUID(),type:'lab_grade_released'}});
  await post('notification cursor rejects unknown grade event','workflow/studentNotificationsPage',400,cookie,{orgId:ownOrg,after:{occurredAt:'2027-01-01T12:00:00.000000Z',id:randomUUID(),type:'quiz_grade_withheld'}});
  await post('notification feed denies unlinked tenant','workflow/studentNotificationsPage',403,cookie,{orgId:otherOrg,after:null});
  await owner.query("DELETE FROM venture_limits.buckets WHERE route='submit' AND subject=(SELECT auth_subject FROM venture_data.people WHERE person_id=$1)",[person]);
  await post('student marks notification feed read','workflow/markStudentNotificationsRead',200,cookie,{orgId:ownOrg});
  const {payload:readNotificationPage}=await post('student read watermark clears prior events','workflow/studentNotificationsPage',200,cookie,{orgId:ownOrg,after:null});
  assert.equal(readNotificationPage.result.unreadCount,0);
  const group=randomUUID(),createGroup={orgId:ownOrg,courseId,cohortId:group,expectedVersion:0,requestId:randomUUID(),action:'create',title:'Synthetic cohort',learnerId:null};
  const {payload:createdGroup}=await post('assigned author creates course cohort','workflow/manageCohort',200,staffCookie,createGroup);assert.equal(createdGroup.result.version,1);
  const {payload:retryGroup}=await post('cohort create retry preserves version and audit','workflow/manageCohort',200,staffCookie,createGroup);assert.deepEqual(retryGroup.result,createdGroup.result);
  await post('cohort request cannot be reused with changed input','workflow/manageCohort',409,staffCookie,{...createGroup,title:'Different cohort'});
  const addedGroup={...createGroup,action:'add',title:null,learnerId:learner.person,expectedVersion:1,requestId:randomUUID()};
  await post('author adds enrolled learner to cohort','workflow/manageCohort',200,staffCookie,addedGroup);
  const {payload:cohortRoster}=await post('author reads eligible cohort roster','workflow/cohortMembers',200,staffCookie,{orgId:ownOrg,courseId,cohortId:group,after:null});assert.deepEqual(cohortRoster.result.members,[{learnerId:learner.person}]);
  await post('student cannot manage cohort','workflow/manageCohort',403,cookie,{...createGroup,cohortId:randomUUID(),requestId:randomUUID()});
  await post('cohort roster is isolated across tenants','workflow/cohortMembers',403,staffCookie,{orgId:otherOrg,courseId,cohortId:group,after:null});
  await post('cohort rejects forged actor field','workflow/cohortPage',400,staffCookie,{orgId:ownOrg,courseId,after:null,status:'all',subject:learner.subject});
  await post('cohort stale version cannot overwrite membership','workflow/manageCohort',409,staffCookie,{...createGroup,action:'rename',title:'Stale',requestId:randomUUID(),expectedVersion:1});
  await post('author archives course cohort','workflow/manageCohort',200,staffCookie,{...createGroup,action:'archive',title:null,requestId:randomUUID(),expectedVersion:2});
  await post('archived cohort membership stays frozen','workflow/manageCohort',409,staffCookie,{...addedGroup,action:'remove',requestId:randomUUID(),expectedVersion:3});
  const {payload:archivedGroups}=await post('author filters archived cohorts','workflow/cohortPage',200,staffCookie,{orgId:ownOrg,courseId,after:null,status:'archived'});assert.equal(archivedGroups.result.cohorts.length,1);
  await post('author restores course cohort','workflow/manageCohort',200,staffCookie,{...createGroup,action:'restore',title:null,requestId:randomUUID(),expectedVersion:3});
  await post('author removes cohort member without unenrolling','workflow/manageCohort',200,staffCookie,{...addedGroup,action:'remove',requestId:randomUUID(),expectedVersion:4});
  assert.equal((await owner.query('SELECT active FROM venture_data.enrollments WHERE org_id=$1 AND course_id=$2 AND person_id=$3',[ownOrg,courseId,learner.person])).rows[0].active,true);
  assert.equal((await owner.query('SELECT count(*)::int AS n FROM venture_audit.cohort_events WHERE org_id=$1 AND cohort_id=$2',[ownOrg,group])).rows[0].n,5);

  await post('learner rejoins group for timetable','workflow/manageCohort',200,staffCookie,{...addedGroup,expectedVersion:5,requestId:randomUUID()});
  const sessionId=randomUUID(),sessionCommand={orgId:ownOrg,courseId,cohortId:group,sessionId,expectedVersion:0,expectedCohortVersion:6,requestId:randomUUID(),action:'create',title:'Synthetic scheduled session',notes:'Private group agenda',startsAt:'2090-01-01T09:00:00.000Z',endsAt:'2090-01-01T10:00:00.000Z'};
  const {payload:sessionCreated}=await post('assigned author creates scheduled session','workflow/manageCohortSession',200,staffCookie,sessionCommand);assert.equal(sessionCreated.result.cohortVersion,7);
  const {payload:sessionReplayed}=await post('session retry preserves original version and audit','workflow/manageCohortSession',200,staffCookie,sessionCommand);assert.deepEqual(sessionReplayed.result,sessionCreated.result);
  await post('session UUID cannot replay changed input','workflow/manageCohortSession',409,staffCookie,{...sessionCommand,notes:'Changed'});
  await post('session rejects malformed UTC timestamp','workflow/manageCohortSession',400,staffCookie,{...sessionCommand,requestId:randomUUID(),startsAt:'2090-01-01T09:00'});
  await post('session rejects invalid calendar date','workflow/manageCohortSession',400,staffCookie,{...sessionCommand,requestId:randomUUID(),startsAt:'2090-02-30T09:00:00.000Z'});
  await post('session rejects reversed time interval','workflow/manageCohortSession',400,staffCookie,{...sessionCommand,requestId:randomUUID(),endsAt:'2090-01-01T08:00:00.000Z'});
  const timetableRead={orgId:ownOrg,courseId,cohortId:group,after:null,expectedCohortVersion:null,status:'all'};
  const {payload:studentGroups}=await post('student sees own active groups','workflow/studentCohorts',200,cookie,{orgId:ownOrg,courseId,after:null});assert.deepEqual(studentGroups.result.cohorts.map((item:{cohortId:string})=>item.cohortId),[group]);
  const {payload:studentTimeline}=await post('student reads own group agenda without roster','workflow/studentCohortTimetable',200,cookie,timetableRead);assert.equal(studentTimeline.result.sessions[0].notes,'Private group agenda');assert.equal(studentTimeline.result.members,undefined);
  await post('student timetable remains tenant isolated','workflow/studentCohortTimetable',403,cookie,{...timetableRead,orgId:otherOrg});
  await post('staff authority does not imply student association','workflow/studentCohortTimetable',403,staffCookie,timetableRead);
  await post('session mutation cannot use forged subject','workflow/manageCohortSession',400,staffCookie,{...sessionCommand,subject:learner.subject});
  await post('author reads current timetable','workflow/cohortTimetable',200,staffCookie,timetableRead);
  await post('author updates scheduled session','workflow/manageCohortSession',200,staffCookie,{...sessionCommand,action:'update',expectedVersion:1,expectedCohortVersion:7,requestId:randomUUID(),title:'Updated scheduled session'});
  await post('continuation rejects changed timetable epoch','workflow/studentCohortTimetable',409,cookie,{...timetableRead,after:sessionId,expectedCohortVersion:7});
  await post('continuation requires its original epoch','workflow/studentCohortTimetable',400,cookie,{...timetableRead,after:sessionId});
  const sessionState={...sessionCommand,title:null,notes:null,startsAt:null,endsAt:null};
  await post('author cancels scheduled session','workflow/manageCohortSession',200,staffCookie,{...sessionState,action:'cancel',expectedVersion:2,expectedCohortVersion:8,requestId:randomUUID()});
  const {payload:upcoming}=await post('upcoming excludes cancelled sessions','workflow/studentCohortTimetable',200,cookie,{...timetableRead,status:'upcoming'});assert.equal(upcoming.result.sessions.length,0);
  const {payload:cancelled}=await post('all retains visible cancellation state','workflow/studentCohortTimetable',200,cookie,timetableRead);assert.equal(cancelled.result.sessions[0].cancelled,true);
  await post('author restores scheduled session','workflow/manageCohortSession',200,staffCookie,{...sessionState,action:'restore',expectedVersion:3,expectedCohortVersion:9,requestId:randomUUID()});
  await post('learner leaves scheduled group','workflow/manageCohort',200,staffCookie,{...addedGroup,action:'remove',expectedVersion:10,requestId:randomUUID()});
  await post('removed association blocks old timetable link','workflow/studentCohortTimetable',403,cookie,timetableRead);
  assert.equal((await owner.query('SELECT count(*)::int AS n FROM venture_audit.cohort_session_events WHERE org_id=$1 AND session_id=$2',[ownOrg,sessionId])).rows[0].n,4);
  const supportTicket=randomUUID();
  const supportInput={orgId:ownOrg,workspace:'student',ticketId:supportTicket,category:'complaint',title:'Synthetic support request',details:'I need help with the published course.'};
  await post('student can submit a scoped support request','workflow/createSupportRequest',200,cookie,supportInput);
  const supportRetry=await post('same support submission is idempotent','workflow/createSupportRequest',200,cookie,supportInput);
  assert.equal(supportRetry.payload.result.replayed,true);
  const organisationSupportTicket=randomUUID();
  await post('eligible organisation member can file in the organisation workspace','workflow/createSupportRequest',200,cookie,{...supportInput,workspace:'organisation',ticketId:organisationSupportTicket});
  const organisationSupport=await post('organisation support page returns only its own request','workflow/supportRequestPage',200,cookie,{orgId:ownOrg,workspace:'organisation',after:null});
  assert.equal(organisationSupport.payload.result.requests.length,1);assert.equal(organisationSupport.payload.result.requests[0].ticketId,organisationSupportTicket);
  const studentSupport=await post('student sees only own support request','workflow/supportRequestPage',200,cookie,{orgId:ownOrg,workspace:'student',after:null});
  assert.equal(studentSupport.payload.result.requests.length,1);assert.equal(studentSupport.payload.result.requests[0].ticketId,supportTicket);
  await post('support request page is tenant scoped','workflow/supportRequestPage',403,cookie,{orgId:otherOrg,workspace:'student',after:null});
  await post('support queue requires staff MFA','workflow/adminSupportRequestPage',403,cookie,{after:null});
  await owner.query('INSERT INTO venture_data.platform_admins(person_id,active) VALUES($1,true)',[person]);
  try {
    const adminSupport=await post('MFA administrator sees support request','workflow/adminSupportRequestPage',200,staffCookie,{after:null});
    assert.equal(adminSupport.payload.result.requests.some((item:{ticketId:string})=>item.ticketId===supportTicket),true);
    const supportResponse={ticketId:supportTicket,expectedVersion:1,requestId:randomUUID(),state:'resolved',response:'The published course is available again.'};
    const responded=await post('platform admin resolves support request','workflow/respondSupportRequest',200,staffCookie,supportResponse);
    assert.equal(responded.payload.result.version,2);
    const respondedRetry=await post('admin support response retry is idempotent','workflow/respondSupportRequest',200,staffCookie,supportResponse);
    assert.equal(respondedRetry.payload.result.replayed,true);
    const learnerView=await post('requester sees in-app support response','workflow/supportRequestPage',200,cookie,{orgId:ownOrg,workspace:'student',after:null});
    assert.equal(learnerView.payload.result.requests[0].staffResponse,supportResponse.response);
    const supportNotifications=await post('requester sees a generic support-response notification','workflow/studentNotificationsPage',200,cookie,{orgId:ownOrg,after:null});
    const supportNotification=supportNotifications.payload.result.notifications.find((item:{id:string;type:string})=>item.type==='support_response'&&item.id===supportTicket);
    assert.ok(supportNotification,'own student support response notification is present');
    assert.equal(supportNotification.read,false,'support response remains unread after the earlier read watermark');
    for(const privateField of ['title','details','staffResponse','responseBy','requesterId','supportTitle']) assert.equal(privateField in supportNotification,false,`support notification omits ${privateField}`);
    const exactSupportRequest=await post('support notification opens its exact requester-scoped ticket','workflow/studentSupportRequestDetail',200,cookie,{orgId:ownOrg,ticketId:supportTicket});
    const exactRequest=exactSupportRequest.payload.result.request;
    if (!exactRequest) throw new assert.AssertionError({message:'support notification resolves its own ticket'});
    assert.equal(exactRequest.ticketId,supportTicket);
    assert.equal(exactRequest.staffResponse,supportResponse.response);
  } finally { await owner.query('DELETE FROM venture_data.platform_admins WHERE person_id=$1',[person]); }
  await post('independent reviewer signs out', 'auth/sign-out', 200, login.cookie);
  await authClient.signOut({ scope: 'local' });
  await post('workflow student session is revoked', 'auth/sign-out', 200, cookie);
}

function totp(secret: string, step: number) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  const bytes: number[] = [];
  let value = 0;
  let bits = 0;
  for (const character of secret.toUpperCase().replace(/=+$/, '')) {
    const index = alphabet.indexOf(character);
    assert.ok(index >= 0);
    value = (value << 5) | index;
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      bytes.push((value >>> bits) & 255);
    }
  }
  const input = Buffer.alloc(8);
  input.writeBigUInt64BE(BigInt(step));
  const digest = createHmac('sha1', Buffer.from(bytes)).update(input).digest();
  const offset = digest[digest.length - 1] & 15;
  return String((digest.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).padStart(6, '0');
}

async function smoke() {
  if (process.env.VENTURE_STAGING_TEST_EMAIL !== testEmail || !process.env.VENTURE_STAGING_TEST_PASSWORD) {
    throw new Error('Install the designated synthetic test user credentials in the ignored environment file');
  }
  syntheticGatewayPassword(process.env.VENTURE_DATABASE_URL ?? '');
  const owner = new Client(syntheticAdminConfig());
  owner.on('error', () => {});
  const key = process.env.VENTURE_SUPABASE_PUBLISHABLE_KEY;
  if (!key?.startsWith('sb_publishable_')) throw new Error('Expected the synthetic publishable key');
  const { auth } = createClient(syntheticAuthOrigin, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch: (input, init) => fetch(input, { ...init, signal: AbortSignal.timeout(6_000) }) },
  });
  const password = process.env.VENTURE_STAGING_TEST_PASSWORD;
  let app: ChildProcess | undefined;
  let subject: string | undefined;
  let fixtureCommitted = false;
  let factorId: string | undefined;
  let cleanupFactorsAllowed = false;
  let sdkSession = false;
  try {
    await owner.connect();
    const result = await owner.query("SELECT id FROM auth.users WHERE email=$1 AND email_confirmed_at IS NOT NULL", [testEmail]);
    assert.equal(result.rowCount, 1, 'Exactly one confirmed synthetic account is needed');
    subject = result.rows[0].id as string;
    await cleanup(owner, subject);
    await seed(owner, subject);
    fixtureCommitted = true;
    if (workflow) await seedWorkflow(owner);
    const fixtureAccess = await owner.query(
      "SELECT EXISTS(SELECT 1 FROM venture_data.people p JOIN venture_data.enrollments e USING(person_id) JOIN venture_data.organizations o USING(org_id) WHERE p.auth_subject=$1::uuid AND p.active AND p.eligible_until>statement_timestamp() AND e.org_id=$2::uuid AND e.active AND o.active AND o.approval_state='approved') AS allowed, (SELECT approval_state FROM venture_data.organizations WHERE org_id=$2::uuid) AS approval_state",
      [subject, ownOrg],
    );
    assert.equal(fixtureAccess.rows[0]?.allowed, true, 'synthetic student fixture has scoped tenant access before HTTP checks');
    assert.equal(fixtureAccess.rows[0]?.approval_state, 'approved', 'synthetic student fixture organisation is approved');
    if (process.argv.includes('--verify-cleanup-reconnect')) {
      await owner.end();
      return;
    }

    const childEnvironment = { ...process.env, VENTURE_ORIGIN: appOrigin, NEXT_TELEMETRY_DISABLED: '1' };
    for (const name of Object.keys(childEnvironment)) {
      if (name.startsWith('VENTURE_STAGING_')) delete childEnvironment[name as keyof typeof childEnvironment];
    }
    app = spawn(process.execPath, [resolve('node_modules/next/dist/bin/next'), 'start', '-H', '127.0.0.1', '-p', '54810'],
      { env: childEnvironment, stdio: ['ignore', 'ignore', 'pipe'] });
    app.stderr?.on('data', chunk => {
      for (const line of String(chunk).split(/\r?\n/)) {
        if (line.startsWith('Sign-in service failure') || line.startsWith('Workflow service failure')) console.error(line.slice(0, 300));
      }
    });
    await ready(app);

    const login = { email: testEmail, password };
    const studentPath = 'workspaces/student/' + ownOrg;
    const staffPath = 'workspaces/organisation/' + ownOrg;
    await post('student route requires authentication', studentPath, 401);
    await post('workspace discovery requires authentication', 'workspaces/list', 401, undefined, { workspace: 'student' });
    await post('admin overview requires authentication', 'workflow/adminOrganisations', 401, undefined, {});
    await post('admin organisation page requires authentication', 'workflow/adminOrganisationPage', 401, undefined, { after: null });
    await post('support intake requires authentication','workflow/createSupportRequest',401,undefined,{orgId:ownOrg,workspace:'student',ticketId:randomUUID(),category:'support',title:'Unauthenticated',details:'Denied'});
    await post('support page requires authentication','workflow/supportRequestPage',401,undefined,{orgId:ownOrg,workspace:'student',after:null});
    await post('admin support queue requires authentication','workflow/adminSupportRequestPage',401,undefined,{after:null});
    await post('Studio course page requires authentication', 'workflow/studioCoursePage', 401, undefined, { orgId: ownOrg, after: null });
    await post('organisation status history requires authentication', 'workflow/adminStatusHistory', 401, undefined, { orgId: ownOrg, beforeRequest: null });
    const directory = { orgId: ownOrg, courseId: course, prefix: '', status: 'all', after: null };
    await post('enrollment directory requires authentication', 'workflow/candidatePage', 401, undefined, directory);
    await post('quiz status requires authentication', 'workflow/quizzesV2', 401, undefined, { orgId: ownOrg });
    await post('versioned quiz start requires authentication', 'workflow/startQuizV2', 401, undefined, { orgId: ownOrg, quizId: quiz });
    const deniedStatus = { orgId: ownOrg, active: false, requestId: randomUUID(), reason: 'Synthetic test' };
    await post('organisation status change requires authentication', 'workflow/adminSetOrganisationStatus', 401, undefined, deniedStatus);
    const { cookie: studentCookie } = await post('real Supabase password sign-in reached through the built app', 'auth/sign-in', 200, undefined, login);
    if (!studentCookie?.startsWith('venture-session=')) throw new assert.AssertionError({ message: 'real Supabase sign-in returned its session cookie' });
    const signedIn = await auth.getUser(studentCookie.slice('venture-session='.length));
    assert.equal(signedIn.data.user?.id, subject, 'hosted app session belongs to the seeded synthetic student');
    const discovered = await post('student discovers only enrolled organisations', 'workspaces/list', 200, studentCookie, { workspace: 'student' });
    assert.deepEqual(discovered.payload.workspaces, [{ organisationId: ownOrg }]);
    await post('organisation discovery requires MFA', 'workspaces/list', 403, studentCookie, { workspace: 'organisation' });
    await post('workspace discovery rejects extra fields', 'workspaces/list', 400, studentCookie, { workspace: 'student', subject: ownOrg });
    await post('verified student accesses the enrolled tenant', studentPath, 200, studentCookie);
    await post('verified student is rejected in the other tenant', 'workspaces/student/' + otherOrg, 403, studentCookie);
    const own = await post('quiz options reached through the restricted hosted role', 'quiz/options', 200, studentCookie,
      { orgId: ownOrg, quizId: quiz, questionId: question });
    assert.deepEqual(own.payload.options, [{ optionId: option, label: 'Owned option' }]);
    const other = await post('the same quiz identifiers in another tenant expose no options', 'quiz/options', 200, studentCookie,
      { orgId: otherOrg, quizId: quiz, questionId: question });
    assert.deepEqual(other.payload.options, []);
    const receipt = await post('hosted quiz submission returns a receipt', 'quiz/submissions', 200, studentCookie,
      { orgId: ownOrg, attemptId: attempt, optionId: option });
    assert.deepEqual(receipt.payload, { receipt: attempt });
    const { payload } = await post('organisation membership still requires MFA', staffPath, 403, studentCookie);
    assert.equal(payload.error, 'mfa_required');
    const noMfaAdmin = await post('admin overview requires MFA', 'workflow/adminOrganisations', 403, studentCookie, {});
    assert.equal(noMfaAdmin.payload.error, 'mfa_required');
    const noMfaAdminPage = await post('admin organisation page requires MFA', 'workflow/adminOrganisationPage', 403, studentCookie, { after: null });
    assert.equal(noMfaAdminPage.payload.error, 'mfa_required');
    await post('admin support queue requires MFA','workflow/adminSupportRequestPage',403,studentCookie,{after:null});
    await post('admin support response requires MFA','workflow/respondSupportRequest',403,studentCookie,{ticketId:randomUUID(),expectedVersion:1,requestId:randomUUID(),state:'resolved',response:'Denied'});
    const noMfaStudioPage = await post('Studio course page requires MFA', 'workflow/studioCoursePage', 403, studentCookie, { orgId: ownOrg, after: null });
    assert.equal(noMfaStudioPage.payload.error, 'mfa_required');
    const deniedHistory = await post('organisation status history requires MFA', 'workflow/adminStatusHistory', 403, studentCookie, { orgId: ownOrg, beforeRequest: null });
    assert.equal(deniedHistory.payload.error, 'mfa_required');
    for(const [action,body] of [['cohortPage',{orgId:ownOrg,courseId:course,after:null,status:'all'}],['cohortMembers',{orgId:ownOrg,courseId:course,cohortId:randomUUID(),after:null}],['manageCohort',{orgId:ownOrg,courseId:course,cohortId:randomUUID(),expectedVersion:0,requestId:randomUUID(),action:'create',title:'Denied',learnerId:null}]] as const){const denied=await post(action+' requires MFA','workflow/'+action,403,studentCookie,body);assert.equal(denied.payload.error,'mfa_required');}
    for(const [action,body] of [['cohortTimetable',{orgId:ownOrg,courseId:course,cohortId:randomUUID(),after:null,expectedCohortVersion:null,status:'all'}],['manageCohortSession',{orgId:ownOrg,courseId:course,cohortId:randomUUID(),sessionId:randomUUID(),expectedVersion:0,expectedCohortVersion:1,requestId:randomUUID(),action:'create',title:'Denied session',notes:'',startsAt:'2090-01-01T09:00:00.000Z',endsAt:'2090-01-01T10:00:00.000Z'}]] as const){const denied=await post(action+' requires MFA','workflow/'+action,403,studentCookie,body);assert.equal(denied.payload.error,'mfa_required');}
    const deniedDirectory = await post('enrollment directory requires MFA', 'workflow/candidatePage', 403, studentCookie, directory);
    assert.equal(deniedDirectory.payload.error, 'mfa_required');
    const noMfaChange = await post('organisation status change requires MFA', 'workflow/adminSetOrganisationStatus', 403, studentCookie, deniedStatus);
    assert.equal(noMfaChange.payload.error, 'mfa_required');
    const noMfaCodeLab = await post('code lab publication requires MFA', 'workflow/createCodeLab', 403, studentCookie,
      { orgId: ownOrg, courseId: course, title: 'Synthetic', instructions: 'Synthetic', language: 'python', starterCode: '' });
    assert.equal(noMfaCodeLab.payload.error, 'mfa_required');
    const noMfaStarter = await post('staff starter inspection requires MFA', 'workflow/studioLabStarter', 403, studentCookie,
      { orgId: ownOrg, labId: randomUUID() });
    assert.equal(noMfaStarter.payload.error, 'mfa_required');
    const noMfaCasesCreate = await post('case-bearing lab publication requires MFA', 'workflow/createCodeLabWithCases', 403, studentCookie,
      { orgId: ownOrg, courseId: course, title: 'Synthetic', instructions: 'Synthetic', language: 'python', starterCode: '',
        cases: [{ label: 'Example', input: '', expected: '', visibility: 'sample' }] });
    assert.equal(noMfaCasesCreate.payload.error, 'mfa_required');
    const noMfaCasesRead = await post('staff case inspection requires MFA', 'workflow/studioLabCases', 403, studentCookie,
      { orgId: ownOrg, labId: randomUUID() });
    assert.equal(noMfaCasesRead.payload.error, 'mfa_required');
    if (lessonRevisionsEnabled) {
      const lessonId = randomUUID();
      for (const [action, body] of [
        ['lessonRevisionState', { orgId: ownOrg, lessonId }],
        ['lessonRevisionHistory', { orgId: ownOrg, lessonId }],
        ['lessonRevisionHistoryPage', { orgId: ownOrg, lessonId, beforeVersion: null }],
        ['saveLessonRevisionDraft', { orgId: ownOrg, lessonId, baseVersion: 1, draftVersion: 0, title: 'Synthetic', content: 'Synthetic' }],
        ['publishLessonRevision', { orgId: ownOrg, lessonId, baseVersion: 1, draftVersion: 1, requestId: randomUUID() }],
      ] as const) {
        const denied = await post(`${action} requires MFA`, `workflow/${action}`, 403, studentCookie, body);
        assert.equal(denied.payload.error, 'mfa_required');
      }
    }
    await owner.query('UPDATE venture_data.enrollments SET active=false WHERE org_id=$1 AND person_id=$2', [ownOrg, person]);
    await post('live enrolment revocation takes effect for an existing session', studentPath, 403, studentCookie);
    const revokedList = await post('workspace discovery observes enrollment revocation', 'workspaces/list', 200, studentCookie, { workspace: 'student' });
    assert.deepEqual(revokedList.payload.workspaces, []);
    await post('sign-out revokes the real Supabase session', 'auth/sign-out', 200, studentCookie);
    await post('the signed-out token can no longer reach the app', studentPath, 401, studentCookie);

    const firstSession = await auth.signInWithPassword(login);
    const secondSession = await auth.signInWithPassword(login);
    assert.ok(!firstSession.error && firstSession.data.session && !secondSession.error && secondSession.data.session,
      'Two independent synthetic sessions are required for global sign-out verification');
    assert.notEqual(firstSession.data.session.access_token, secondSession.data.session.access_token,
      'Global sign-out test sessions must be distinct');
    await post('global sign-out clears the active device', 'auth/sign-out-all', 200,
      `venture-session=${firstSession.data.session.access_token}`);
    await post('global sign-out revokes another device session', 'workspaces/list', 401,
      `venture-session=${secondSession.data.session.access_token}`, { workspace: 'student' });

    const loginResult = await auth.signInWithPassword(login);
    assert.ok(!loginResult.error && loginResult.data.user?.id === subject && loginResult.data.session, 'Synthetic MFA enrollment sign-in failed');
    sdkSession = true;
    const priorFactors = await auth.mfa.listFactors();
    assert.ok(!priorFactors.error && priorFactors.data.all.length === 0, 'Use a dedicated account without existing factors');
    cleanupFactorsAllowed = true;
    const sessionCookie = `venture-session=${loginResult.data.session.access_token}`;
    const enrolled = await post('self-service MFA setup begins through the app API', 'auth/mfa', 200, sessionCookie, { action: 'begin' });
    assert.equal(enrolled.payload.state, 'created', 'Self-service MFA setup should create a pending factor');
    const setup = enrolled.payload.setup as { factorId?: unknown; secret?: unknown } | undefined;
    assert.ok(setup && typeof setup.factorId === 'string' && typeof setup.secret === 'string', 'Self-service setup should return a factor ID and one-time secret');
    factorId = setup.factorId;
    const secret = setup.secret;
    if (Date.now() % 30_000 > 25_000) await delay(30_000 - Date.now() % 30_000 + 200);
    const enrollmentStep = Math.floor(Date.now() / 30_000);
    const verified = await post('self-service MFA verifies a TOTP code through the app API', 'auth/mfa', 200, sessionCookie,
      { action: 'verify', factorId, code: totp(secret, enrollmentStep) });
    const verifiedCookie = verified.cookie;
    if (!verifiedCookie?.startsWith('venture-session=')) throw new Error('Successful enrollment did not replace the app session cookie');
    const promoted = await auth.setSession({ access_token: verifiedCookie.slice('venture-session='.length), refresh_token: loginResult.data.session.refresh_token });
    assert.ok(!promoted.error && promoted.data.session?.user.id === subject, 'MFA-promoted session should remain bound to the same synthetic user');

    // The previous code has already been used to confirm enrollment.
    await delay(Math.max(0, (enrollmentStep + 1) * 30_000 + 350 - Date.now()));
    const { cookie: signedInStaffCookie } = await post('real TOTP sign-in completes through the built app', 'auth/sign-in', 200, undefined,
      { ...login, code: totp(secret, Math.floor(Date.now() / 30_000)) });
    assert.ok(signedInStaffCookie && signedInStaffCookie.startsWith('venture-session='));
    const staffCookie = signedInStaffCookie;
    const staffList = await post('MFA member discovers only own organisations', 'workspaces/list', 200, signedInStaffCookie, { workspace: 'organisation' });
    assert.deepEqual(staffList.payload.workspaces, [{ organisationId: ownOrg }]);
    await post('MFA and organisation membership grant access to the own tenant', staffPath, 200, signedInStaffCookie);
    await post('MFA does not grant cross-tenant organisation access', 'workspaces/organisation/' + otherOrg, 403, signedInStaffCookie);
    await post('MFA does not grant a platform admin role', 'workspaces/admin', 403, signedInStaffCookie);
    await post('admin overview rejects forged actor input', 'workflow/adminOrganisations', 400, signedInStaffCookie, { subject });
    await post('admin page rejects forged actor input', 'workflow/adminOrganisationPage', 400, signedInStaffCookie, { after: null, subject });
    await post('MFA non-admin cannot list organisations', 'workflow/adminOrganisations', 403, signedInStaffCookie, {});
    await post('MFA non-admin cannot page organisations', 'workflow/adminOrganisationPage', 403, signedInStaffCookie, { after: null });
    await post('MFA non-admin cannot change organisation status', 'workflow/adminSetOrganisationStatus', 403, signedInStaffCookie, deniedStatus);
    await owner.query("DELETE FROM venture_limits.buckets WHERE route='submit' AND subject=$1", [subject]);
    await owner.query('INSERT INTO venture_data.platform_admins(person_id,active) VALUES($1,true)', [person]);
    try {
      const adminOverview = await post('active MFA administrator sees organisation overview', 'workflow/adminOrganisations', 200, signedInStaffCookie, {});
      const adminPage = await post('active MFA administrator pages organisation overview', 'workflow/adminOrganisationPage', 200, signedInStaffCookie, { after: null });
      assert.ok(adminPage.payload.result.organisations.some((item: { organisationId: string; active: boolean }) => item.organisationId === ownOrg && item.active));
      assert.equal(Array.isArray(adminPage.payload.result.organisations), true);
      assert.equal(typeof adminPage.payload.result.nextAfter === 'string' || adminPage.payload.result.nextAfter === null, true);
      assert.ok(adminOverview.payload.result.some((item: { organisationId: string; active: boolean }) => item.organisationId === ownOrg && item.active));
      assert.ok(adminOverview.payload.result.every((item: object) => Object.keys(item).sort().join(',') === 'active,organisationId'));
      await post('organisation status rejects forged actor input', 'workflow/adminSetOrganisationStatus', 400, signedInStaffCookie, { ...deniedStatus, subject });
      const suspended = await post('administrator suspends synthetic organisation', 'workflow/adminSetOrganisationStatus', 200, signedInStaffCookie, deniedStatus);
      assert.deepEqual(suspended.payload.result, { organisationId: ownOrg, active: false, changed: true, replayed: false });
      await post('suspended organisation denies existing staff session', staffPath, 403, signedInStaffCookie);
      const suspendRetry = await post('suspension request retries idempotently', 'workflow/adminSetOrganisationStatus', 200, signedInStaffCookie, deniedStatus);
      assert.equal(suspendRetry.payload.result.replayed, true);
      await post('status request id cannot be reused with different intent', 'workflow/adminSetOrganisationStatus', 409, signedInStaffCookie, { ...deniedStatus, active: true });
      const restore = { ...deniedStatus, active: true, requestId: randomUUID(), reason: 'Synthetic restore' };
      await post('administrator reactivates synthetic organisation', 'workflow/adminSetOrganisationStatus', 200, signedInStaffCookie, restore);
      await post('reactivated organisation restores staff access', staffPath, 200, signedInStaffCookie);
      const { rows: [audit] } = await owner.query('SELECT count(*)::int AS events FROM venture_audit.organisation_status_events WHERE org_id=$1 AND actor=$2', [ownOrg, person]);
      assert.equal(audit.events, 2, 'Status changes must produce exactly two audit events');
      await owner.query('UPDATE venture_data.platform_admins SET active=false WHERE person_id=$1', [person]);
      await post('revoked administrator cannot list organisations', 'workflow/adminOrganisations', 403, signedInStaffCookie, {});
      await post('revoked administrator cannot page organisations', 'workflow/adminOrganisationPage', 403, signedInStaffCookie, { after: null });
      await post('revoked administrator cannot change organisation status', 'workflow/adminSetOrganisationStatus', 403, signedInStaffCookie, { ...restore, requestId: randomUUID() });
    } finally { await owner.query('DELETE FROM venture_data.platform_admins WHERE person_id=$1', [person]); }
    await owner.query("DELETE FROM venture_limits.buckets WHERE route='submit' AND subject=$1", [subject]);
    if (workflow) await runWorkflow(owner, staffCookie);
    await post('the MFA web session can also be revoked', 'auth/sign-out', 200, staffCookie);
  } catch (error) {
    reportSmokeFailure(error);
  } finally {
    app?.kill();
    try {
      try {
        if (subject && cleanupFactorsAllowed) {
          const factors = await auth.mfa.listFactors();
          if (factors.error) throw factors.error;
          const disposable = factors.data.all.filter(item => item.factor_type === 'totp').map(item => item.id);
          for (const id of disposable) await unenrollSmokeFactor(auth, subject, id);
        }
      } finally {
        if (sdkSession) await auth.signOut({ scope: 'local' });
      }
    } finally {
      try {
        if (fixtureCommitted && subject) {
          await cleanupWithFreshConnection(subject);
          if (process.argv.includes('--verify-cleanup-reconnect')) {
            const check = new Client(syntheticAdminConfig());
            check.on('error', () => {});
            try {
              await check.connect();
              const { rows: [state] } = await check.query('SELECT count(*)::int AS n FROM venture_data.organizations WHERE org_id IN ($1,$2)', [ownOrg, otherOrg]);
              assert.equal(state.n, 0, 'disposable organisations removed after owner disconnect');
              if (workflow) {
                const { rows: [users] } = await check.query('SELECT count(*)::int AS n FROM auth.users WHERE id IN ($1,$2)', [learner.subject, approver.subject]);
                assert.equal(users.n, 0, 'disposable users removed after owner disconnect');
              }
              console.log('ok - cleanup succeeds after the original owner connection closes');
            } finally { await check.end(); }
          }
        }
      } finally {
        await owner.end();
      }
    }
  }
}

function reportSmokeFailure(error: unknown) {
  if (error instanceof assert.AssertionError) console.error(error.message.split('\n')[0]);
  else {
    const detail=error as {name?:unknown;code?:unknown;message?:unknown;constraint?:unknown;table?:unknown;cause?:{code?:unknown}}|undefined;
    const safe=(value:unknown)=>typeof value==='string'&&/^[A-Za-z0-9_]{1,40}$/.test(value)?value:'unknown';
    const timeout=typeof detail?.message==='string'&&/timeout|timed out/i.test(detail.message);
    console.error('Synthetic smoke run failed',JSON.stringify({step:activeStep,name:safe(detail?.name),code:safe(detail?.code),constraint:safe(detail?.constraint),table:safe(detail?.table),cause:safe(detail?.cause?.code),timeout}));
  }
  process.exitCode = 1;
}

try { await smoke(); } catch (error) { reportSmokeFailure(error); }
