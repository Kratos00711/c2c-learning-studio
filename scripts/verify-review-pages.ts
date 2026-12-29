import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { Client } from 'pg';
import { syntheticAdminConfig } from './synthetic-config.ts';

// All fixtures and changes are rolled back; accepts only the pinned synthetic project.
const db = new Client(syntheticAdminConfig());
const org = randomUUID(), otherOrg = randomUUID(), course = randomUUID(), lab = randomUUID(), actor = randomUUID();
const learners = Array.from({ length: 121 }, () => randomUUID()).sort();
type Page = { submissions: { submissionId: string; content: string }[]; nextAfter: string | null };
try {
  await db.connect();
  await db.query('BEGIN');
  await db.query("SET LOCAL statement_timeout='5s'; SET LOCAL lock_timeout='2s'");
  // Membership exists only inside this rolled-back synthetic test transaction.
  await db.query('GRANT venture_gateway TO CURRENT_USER WITH INHERIT FALSE, SET TRUE');
  await db.query('INSERT INTO venture_data.organizations(org_id) VALUES ($1),($2)', [org, otherOrg]);
  await db.query('INSERT INTO venture_data.people(person_id,auth_subject,eligible_until) SELECT id,id,now()+interval \'1 day\' FROM unnest($1::uuid[]) id', [[actor, ...learners]]);
  await db.query('INSERT INTO venture_data.org_members(org_id,person_id) VALUES ($1,$2)', [org, actor]);
  await db.query("INSERT INTO venture_data.courses(org_id,course_id,title) VALUES ($1,$2,'Synthetic review pagination')", [org, course]);
  await db.query('INSERT INTO venture_data.course_staff(org_id,course_id,person_id,can_grade) VALUES ($1,$2,$3,true)', [org, course, actor]);
  await db.query('INSERT INTO venture_data.enrollments(org_id,course_id,person_id) SELECT $1,$2,id FROM unnest($3::uuid[]) id', [org, course, learners]);
  await db.query("INSERT INTO venture_data.text_labs(org_id,course_id,lab_id,title,instructions) VALUES ($1,$2,$3,'Synthetic paged lab','Submit source')", [org, course, lab]);
  await db.query("INSERT INTO venture_data.text_lab_submissions(org_id,course_id,lab_id,person_id,submission_id,content,submitted_at) SELECT $1,$2,$3,id,id,'Synthetic pagination source','2026-01-01T00:00:00.123456Z'::timestamptz FROM unnest($4::uuid[]) id", [org, course, lab, learners]);
  await db.query('SET LOCAL ROLE venture_gateway');
  const seen: string[] = [];
  let cursor: string | null = null;
  let pages = 0;
  do {
    const response = await db.query<{ result: Page }>('SELECT venture_cmd.lab_review_page($1,$2,$3,$4) AS result', [actor, org, course, cursor]);
    const result: Page = response.rows[0].result;
    assert.ok(result.submissions.length <= 20);
    seen.push(...result.submissions.map(row => row.submissionId));
    cursor = result.nextAfter;
    if (cursor) assert.equal(cursor, result.submissions.at(-1)?.submissionId);
    assert.ok(++pages <= 7, 'Pagination must terminate');
  } while (cursor);
  assert.deepEqual(seen, learners);
  assert.equal(pages, 7);
  console.log('PASS: restricted gateway fetched all 121 submissions over 7 chronological pages; no gaps or duplicates');
  const searched = await db.query<{ result: Page }>('SELECT venture_cmd.lab_review_search_page($1,$2,$3,NULL,$4,$5) AS result', [actor, org, course, 'needs_review', learners[120]]);
  assert.deepEqual(searched.rows[0].result.submissions.map(row => row.submissionId), [learners[120]]);
  assert.equal(searched.rows[0].result.nextAfter, null);
  const literal = await db.query<{ result: Page }>('SELECT venture_cmd.lab_review_search_page($1,$2,$3,NULL,$4,$5) AS result', [actor, org, course, 'all', '%']);
  assert.deepEqual(literal.rows[0].result.submissions, []);
  console.log('PASS: server search reaches the 121st learner directly and treats wildcard characters literally');
  await db.query('SAVEPOINT denial');
  await assert.rejects(db.query('SELECT venture_cmd.lab_review_page($1,$2,$3,NULL)', [actor, otherOrg, course]), { code: '42501' });
  await db.query('ROLLBACK TO SAVEPOINT denial');
  console.log('PASS: cross-organisation page denied');
  await db.query('RESET ROLE');
  await db.query('UPDATE venture_data.course_staff SET can_grade=false WHERE org_id=$1', [org]);
  await db.query('SET LOCAL ROLE venture_gateway');
  await db.query('SAVEPOINT revoked');
  await assert.rejects(db.query('SELECT venture_cmd.lab_review_page($1,$2,$3,$4)', [actor, org, course, learners[19]]), { code: '42501' });
  await db.query('ROLLBACK TO SAVEPOINT revoked');
  console.log('PASS: continuation after grading revocation denied');
} finally {
  try { await db.query('ROLLBACK'); } finally { await db.end(); }
  console.log('Synthetic pagination transaction rolled back; connection closed');
}
