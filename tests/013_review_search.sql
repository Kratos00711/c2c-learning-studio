BEGIN;
SELECT plan(16);
\set org '62000000-0000-4000-8000-000000000001'
\set other_org '62000000-0000-4000-8000-000000000002'
\set course '62000000-0000-4000-8000-000000000003'
\set author '62000000-0000-4000-8000-000000000011'
\set lab '62000000-0000-4000-8000-000000000031'
INSERT INTO venture_data.organizations(org_id) VALUES (:'org'),(:'other_org');
INSERT INTO venture_data.courses(org_id,course_id,title) VALUES (:'org',:'course','Paged reviews');
INSERT INTO venture_data.people(person_id,auth_subject,eligible_until)
 SELECT id,id,now()+interval '1 day' FROM (
 SELECT ('62000000-0000-4000-8001-'||lpad(n::text,12,'0'))::uuid id FROM generate_series(1,120) n
 UNION ALL SELECT :'author'::uuid) ids;
INSERT INTO venture_data.org_members(org_id,person_id) VALUES (:'org',:'author');
INSERT INTO venture_data.course_staff(org_id,course_id,person_id,can_grade) VALUES (:'org',:'course',:'author',true);
INSERT INTO venture_data.enrollments(org_id,course_id,person_id)
 SELECT :'org',:'course',person_id FROM venture_data.people WHERE person_id::text LIKE '62000000-%';
INSERT INTO venture_data.text_labs(org_id,course_id,lab_id,title,instructions) VALUES (:'org',:'course',:'lab','Paged lab','Submit text');
INSERT INTO venture_data.text_lab_submissions(org_id,course_id,lab_id,person_id,submission_id,content,submitted_at)
 SELECT :'org',:'course',:'lab',person_id,person_id,'Synthetic source','2026-01-01T00:00:00.123456Z'
 FROM venture_data.enrollments WHERE org_id=:'org';
UPDATE venture_data.people SET eligible_until=now()-interval '1 day' WHERE person_id='62000000-0000-4000-8001-000000000119';
UPDATE venture_data.enrollments SET active=false WHERE person_id='62000000-0000-4000-8001-000000000120';
-- Identical course/lab identifiers in another tenant must not affect order or cursors.
INSERT INTO venture_data.courses(org_id,course_id,title) VALUES (:'other_org',:'course','Other tenant');
INSERT INTO venture_data.text_labs(org_id,course_id,lab_id,title,instructions) VALUES (:'other_org',:'course',:'lab','Private other lab','Private instructions');
INSERT INTO venture_data.enrollments(org_id,course_id,person_id) VALUES (:'other_org',:'course','62000000-0000-4000-8001-000000000001');
INSERT INTO venture_data.text_lab_submissions(org_id,course_id,lab_id,person_id,submission_id,content,submitted_at)
 VALUES (:'other_org',:'course',:'lab','62000000-0000-4000-8001-000000000001','62000000-0000-4000-8000-000000000041','Other tenant private source','2025-01-01');
INSERT INTO venture_data.lab_reviews(org_id,submission_id,reviewer,score,feedback) VALUES
 (:'org','62000000-0000-4000-8001-000000000001',:'author',80,'Held feedback'),
 (:'org','62000000-0000-4000-8001-000000000002',:'author',90,'Released feedback');
INSERT INTO venture_data.lab_grade_releases(org_id,submission_id,released_by) VALUES (:'org','62000000-0000-4000-8001-000000000002',:'author');
SELECT ok(NOT has_function_privilege('authenticated','venture_cmd.lab_review_search_page(uuid,uuid,uuid,uuid,text,text)','EXECUTE'),'browser roles cannot bypass gateway for search');
SET LOCAL ROLE venture_gateway;
SELECT is(venture_cmd.lab_review_search_page(:'author',:'org',:'course',NULL,'awaiting_release','')->'submissions'->0->>'submissionId','62000000-0000-4000-8001-000000000001','awaiting release includes only saved unreleased reviews');
SELECT is(jsonb_array_length(venture_cmd.lab_review_search_page(:'author',:'org',:'course',NULL,'awaiting_release','')->'submissions'),1,'awaiting release count is scoped');
SELECT is(venture_cmd.lab_review_search_page(:'author',:'org',:'course',NULL,'released','')->'submissions'->0->>'submissionId','62000000-0000-4000-8001-000000000002','released status includes only released reviews');
SELECT is(venture_cmd.lab_review_search_page(:'author',:'org',:'course',NULL,'needs_review','')->'submissions'->0->>'submissionId','62000000-0000-4000-8001-000000000003','needs review excludes saved and released reviews');
SELECT is(jsonb_array_length(venture_cmd.lab_review_search_page(:'author',:'org',:'course',NULL,'all','  PAGED LAB  ')->'submissions'),20,'lab title search is case insensitive and trimmed');
SELECT is(venture_cmd.lab_review_search_page(:'author',:'org',:'course',NULL,'all','62000000-0000-4000-8001-000000000101')->'submissions'->0->>'submissionId','62000000-0000-4000-8001-000000000101','search finds a learner beyond the first 100');
SELECT is(venture_cmd.lab_review_search_page(:'author',:'org',:'course',NULL,'all','%')->'submissions','[]'::jsonb,'percent is a literal search character');
SELECT is(venture_cmd.lab_review_search_page(:'author',:'org',:'course',NULL,'all','Other tenant')->'submissions','[]'::jsonb,'search never returns another tenant matching title');
SELECT is(venture_cmd.lab_review_search_page(:'author',:'org',:'course',NULL,'all','missing')->'nextAfter','null'::jsonb,'empty search has no continuation');
SELECT is(venture_cmd.lab_review_search_page(:'author',:'org',:'course','62000000-0000-4000-8001-000000000022','needs_review','Paged')->'submissions'->0->>'submissionId','62000000-0000-4000-8001-000000000023','filtered continuation uses chronological cursor');
SELECT throws_ok(format('SELECT venture_cmd.lab_review_search_page(%L,%L,%L,NULL,''invalid'','''')',:'author',:'org',:'course'),'22023','invalid review filters','invalid status is rejected');
SELECT throws_ok(format('SELECT venture_cmd.lab_review_search_page(%L,%L,%L,NULL,''all'',%L)',:'author',:'org',:'course',repeat('x',121)),'22023','invalid review filters','overlong search is rejected');
SELECT throws_ok(format('SELECT venture_cmd.lab_review_search_page(%L,%L,%L,NULL,''all'','''')',:'author',:'other_org',:'course'),'42501','not permitted','foreign organisation search is denied');
RESET ROLE;
UPDATE venture_data.course_staff SET can_grade=false WHERE org_id=:'org';
SET LOCAL ROLE venture_gateway;
SELECT throws_ok(format('SELECT venture_cmd.lab_review_search_page(%L,%L,%L,NULL,''all'','''')',:'author',:'org',:'course'),'42501','not permitted','search rechecks grading revocation');
RESET ROLE;
SELECT ok(NOT has_table_privilege('venture_gateway','venture_data.lab_reviews','SELECT'),'gateway has no direct review-table access');
SELECT * FROM finish();
ROLLBACK;
