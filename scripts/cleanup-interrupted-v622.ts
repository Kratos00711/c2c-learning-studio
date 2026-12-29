// One-time cleanup of the identified interrupted v6.22 synthetic regression.
// Hard-coded fixture IDs and strict preconditions prevent broad cleanup.
import assert from 'node:assert/strict';
import { Client } from 'pg';
import { syntheticAdminConfig } from './synthetic-config.ts';

const orgs = ['20005ca9-39db-4122-922e-458591021542', '390e94c4-7058-4d6e-a2ba-27b38e950ef7'];
const users = ['e1c0183c-209f-4dfc-84a6-2824f19d84c7', 'e971c997-cd45-4eda-8b97-1d1c493e4c3e'];
const people = ['4702e589-c5eb-4e0d-9dfd-083ff183d954', '398ee24b-06dc-4fa8-9eb7-4ef2f0d63ffb', 'fc4a2729-f428-4846-b3c9-92ebf8330ffd'];
const client = new Client(syntheticAdminConfig());
try {
  await client.connect();
  await client.query('BEGIN');
  const auth = await client.query(`SELECT id FROM auth.users WHERE id=ANY($1::uuid[]) AND email ~ '^workflow-[0-9a-f-]{36}@example\\.test$' FOR UPDATE`, [users]);
  assert.equal(auth.rowCount, 2, 'Expected two exact workflow accounts');
  const members = await client.query('SELECT org_id,person_id FROM venture_data.org_members WHERE org_id=ANY($1::uuid[]) OR person_id=ANY($2::uuid[]) FOR UPDATE', [orgs, people]);
  assert.equal(members.rowCount, 3, 'Unexpected membership; cleanup aborted');
  assert.ok(members.rows.every(row => row.org_id === orgs[0] && people.includes(row.person_id)), 'Unexpected membership; cleanup aborted');
  const identities = await client.query(`SELECT p.person_id FROM venture_data.people p JOIN auth.users u ON u.id=p.auth_subject WHERE p.person_id=ANY($1::uuid[]) AND (u.id=ANY($2::uuid[]) OR u.email='v42-student@example.test') FOR UPDATE OF p`, [people, users]);
  assert.equal(identities.rowCount, 3, 'Unexpected fixture identity; cleanup aborted');
  for (const table of [
    'venture_audit.organisation_status_events', 'venture_audit.lesson_revision_progress_events', 'venture_data.lesson_revision_progress', 'venture_audit.lesson_revision_events', 'venture_data.lesson_revision_drafts', 'venture_data.lesson_published_revisions', 'venture_audit.lesson_events', 'venture_audit.lesson_publication_events', 'venture_data.lesson_progress', 'venture_data.course_lessons',
    'venture_audit.lab_correction_events', 'venture_data.lab_correction_rejections', 'venture_data.lab_correction_approvals', 'venture_data.lab_corrections',
    'venture_audit.lab_review_events', 'venture_data.lab_grade_releases', 'venture_data.lab_reviews', 'venture_audit.text_lab_events',
    'venture_data.text_lab_submissions', 'venture_data.lab_drafts', 'venture_data.lab_test_cases', 'venture_data.lab_starters', 'venture_data.text_labs', 'venture_audit.onboarding_events', 'venture_audit.enrollment_events',
    'venture_audit.submission_events', 'venture_secret.graded_answers', 'venture_data.attempts', 'venture_data.studio_quizzes',
    'venture_data.course_staff', 'venture_secret.answer_keys', 'venture_data.options', 'venture_data.questions', 'venture_data.quizzes',
    'venture_data.enrollments', 'venture_data.org_members', 'venture_data.courses', 'venture_data.organizations',
  ]) await client.query(`DELETE FROM ${table} WHERE org_id=ANY($1::uuid[])`, [orgs]);
  await client.query('DELETE FROM venture_limits.buckets WHERE subject IN (SELECT auth_subject FROM venture_data.people WHERE person_id=ANY($1::uuid[]))', [people]);
  assert.equal((await client.query('DELETE FROM venture_data.people WHERE person_id=ANY($1::uuid[])', [people])).rowCount, 3);
  assert.equal((await client.query('DELETE FROM auth.users WHERE id=ANY($1::uuid[])', [users])).rowCount, 2);
  const factor = await client.query("DELETE FROM auth.mfa_factors f USING auth.users u WHERE f.user_id=u.id AND u.email='v42-student@example.test' AND f.id='7b9e776c-36da-4cae-b1d9-fbfff056ca22' AND f.friendly_name='Venture disposable smoke test'");
  assert.equal(factor.rowCount,1,'Exact disposable factor required');
  await client.query("DELETE FROM auth.sessions s USING auth.users u WHERE s.user_id=u.id AND u.email='v42-student@example.test'");
  await client.query('COMMIT');
  console.log('Removed the identified interrupted synthetic regression fixtures.');
} catch (error) {
  await client.query('ROLLBACK').catch(() => {});
  console.error('Cleanup rolled back:', (error as Error).message);
  process.exitCode = 1;
} finally {
  await client.end().catch(() => {});
}
