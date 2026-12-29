// One-time cleanup of the identified interrupted v6.0 synthetic regression.
// Hard-coded fixture IDs and strict preconditions prevent broad cleanup.
import assert from 'node:assert/strict';
import { Client } from 'pg';
import { syntheticAdminConfig } from './synthetic-config.ts';

const orgs = ['b3f84df1-8b34-4f70-9cc6-bbe1e815cd07', '773c169a-38d4-41c3-a407-d9e031bba838'];
const users = ['02477f79-3fd4-44b6-accc-047e142e0fbf', '3120a85d-2683-482e-b77f-2d71a0e1945f'];
const people = ['ce4a39dc-7c94-4bd1-8430-5724df15433b', '79bc86b4-c54a-44e0-8bb2-4c7b3b4a8a86', 'c55140f2-0ab5-44d8-9612-888171461451'];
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
    'venture_audit.lesson_events', 'venture_audit.lesson_publication_events', 'venture_data.lesson_progress', 'venture_data.course_lessons',
    'venture_audit.lab_correction_events', 'venture_data.lab_correction_rejections', 'venture_data.lab_correction_approvals', 'venture_data.lab_corrections',
    'venture_audit.lab_review_events', 'venture_data.lab_grade_releases', 'venture_data.lab_reviews', 'venture_audit.text_lab_events',
    'venture_data.text_lab_submissions', 'venture_data.text_labs', 'venture_audit.onboarding_events', 'venture_audit.enrollment_events',
    'venture_audit.submission_events', 'venture_secret.graded_answers', 'venture_data.attempts', 'venture_data.studio_quizzes',
    'venture_data.course_staff', 'venture_secret.answer_keys', 'venture_data.options', 'venture_data.questions', 'venture_data.quizzes',
    'venture_data.enrollments', 'venture_data.org_members', 'venture_data.courses', 'venture_data.organizations',
  ]) await client.query(`DELETE FROM ${table} WHERE org_id=ANY($1::uuid[])`, [orgs]);
  await client.query('DELETE FROM venture_limits.buckets WHERE subject IN (SELECT auth_subject FROM venture_data.people WHERE person_id=ANY($1::uuid[]))', [people]);
  assert.equal((await client.query('DELETE FROM venture_data.people WHERE person_id=ANY($1::uuid[])', [people])).rowCount, 3);
  assert.equal((await client.query('DELETE FROM auth.users WHERE id=ANY($1::uuid[])', [users])).rowCount, 2);
  await client.query('COMMIT');
  console.log('Removed the identified interrupted synthetic regression fixtures.');
} catch (error) {
  await client.query('ROLLBACK').catch(() => {});
  console.error('Cleanup rolled back:', (error as Error).message);
  process.exitCode = 1;
} finally {
  await client.end().catch(() => {});
}
