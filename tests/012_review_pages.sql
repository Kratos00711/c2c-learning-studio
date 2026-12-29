BEGIN;
SELECT plan(18);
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
SELECT ok(NOT has_function_privilege('anon','venture_cmd.lab_review_page(uuid,uuid,uuid,uuid)','EXECUTE'),'anonymous clients cannot invoke paged reviews');
SELECT ok(has_function_privilege('venture_gateway','venture_cmd.lab_review_page(uuid,uuid,uuid,uuid)','EXECUTE'),'gateway can invoke paged reviews');
SET LOCAL ROLE venture_gateway;
SELECT is(jsonb_array_length(venture_cmd.lab_review_page(:'author',:'org',:'course',NULL)->'submissions'),20,'page is bounded at 20');
SELECT is(venture_cmd.lab_review_page(:'author',:'org',:'course',NULL)->'submissions'->0->>'submissionId','62000000-0000-4000-8001-000000000001','equal timestamps order by unique submission ID and exclude own work');
SELECT is(venture_cmd.lab_review_page(:'author',:'org',:'course',NULL)->>'nextAfter','62000000-0000-4000-8001-000000000020','cursor is the last displayed submission');
SELECT is(venture_cmd.lab_review_page(:'author',:'org',:'course','62000000-0000-4000-8001-000000000020')->'submissions'->0->>'submissionId','62000000-0000-4000-8001-000000000021','next page has no overlap despite microsecond timestamps');
SELECT is(venture_cmd.lab_review_page(:'author',:'org',:'course','62000000-0000-4000-8001-000000000100')->'submissions'->0->>'submissionId','62000000-0000-4000-8001-000000000101','submissions beyond the old 100 limit are reachable');
SELECT is(jsonb_array_length(venture_cmd.lab_review_page(:'author',:'org',:'course','62000000-0000-4000-8001-000000000100')->'submissions'),18,'expired learners and inactive enrollments are excluded');
SELECT is(venture_cmd.lab_review_page(:'author',:'org',:'course','62000000-0000-4000-8001-000000000100')->'nextAfter','null'::jsonb,'last page has no continuation');
SELECT throws_ok(format('SELECT venture_cmd.lab_review_page(%L,%L,%L,%L)',:'author',:'org',:'course','62000000-0000-4000-8000-000000000041'),'22023','invalid review cursor','cursor from another tenant with identical course ID is rejected');
SELECT throws_ok(format('SELECT venture_cmd.lab_review_page(%L,%L,%L,NULL)',:'author',:'other_org',:'course'),'42501','not permitted','different organisation is denied');
SELECT throws_ok(format('SELECT venture_cmd.lab_review_page(%L,%L,%L,NULL)','62000000-0000-4000-8001-000000000001',:'org',:'course'),'42501','not permitted','learner cannot page staff submissions');
SELECT is(jsonb_array_length(venture_cmd.lab_review_queue(:'author',:'org',:'course')),100,'legacy queue remains compatible');
RESET ROLE;
UPDATE venture_data.organizations SET active=false WHERE org_id=:'org';
SET LOCAL ROLE venture_gateway;
SELECT throws_ok(format('SELECT venture_cmd.lab_review_page(%L,%L,%L,NULL)',:'author',:'org',:'course'),'42501','not permitted','suspended organisation cannot page reviews');
RESET ROLE;
UPDATE venture_data.organizations SET active=true WHERE org_id=:'org';
UPDATE venture_data.org_members SET active=false WHERE org_id=:'org';
SET LOCAL ROLE venture_gateway;
SELECT throws_ok(format('SELECT venture_cmd.lab_review_page(%L,%L,%L,NULL)',:'author',:'org',:'course'),'42501','not permitted','revoked membership is rechecked');
RESET ROLE;
UPDATE venture_data.org_members SET active=true WHERE org_id=:'org';
UPDATE venture_data.course_staff SET can_grade=false WHERE org_id=:'org';
SET LOCAL ROLE venture_gateway;
SELECT throws_ok(format('SELECT venture_cmd.lab_review_page(%L,%L,%L,%L)',:'author',:'org',:'course','62000000-0000-4000-8001-000000000020'),'42501','not permitted','next page rechecks revoked grading permission');
RESET ROLE;
SELECT ok(NOT has_function_privilege('authenticated','venture_cmd.lab_review_page(uuid,uuid,uuid,uuid)','EXECUTE'),'authenticated browser roles cannot bypass gateway');
SELECT ok(NOT has_table_privilege('venture_gateway','venture_data.text_lab_submissions','SELECT'),'gateway still cannot read submission tables directly');
SELECT * FROM finish();
ROLLBACK;
