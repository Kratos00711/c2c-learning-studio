BEGIN;
SELECT plan(16);
\set org '61000000-0000-4000-8000-000000000001'
\set other_org '61000000-0000-4000-8000-000000000002'
\set course '61000000-0000-4000-8000-000000000003'
\set author '61000000-0000-4000-8000-000000000011'
\set subject '61000000-0000-4000-8000-000000000021'
INSERT INTO venture_data.organizations(org_id,active) VALUES (:'org',true),(:'other_org',true);
INSERT INTO venture_data.people(person_id,auth_subject,active,eligible_until)
 SELECT id,id,true,now()+interval '1 day' FROM (
  SELECT ('61000000-0000-4000-8001-'||lpad(n::text,12,'0'))::uuid AS id FROM generate_series(1,120) n
 ) ids;
INSERT INTO venture_data.people(person_id,auth_subject,active,eligible_until) VALUES (:'author',:'subject',true,now()+interval '1 day');
INSERT INTO venture_data.org_members(org_id,person_id,active,can_author) VALUES (:'org',:'author',true,true);
INSERT INTO venture_data.org_members(org_id,person_id,active,can_author)
 SELECT CASE WHEN right(person_id::text,3)='119' THEN :'other_org'::uuid ELSE :'org'::uuid END,person_id,true,false
 FROM venture_data.people WHERE person_id::text LIKE '61000000-0000-4000-8001-%';
UPDATE venture_data.people SET eligible_until=now()-interval '1 hour' WHERE person_id='61000000-0000-4000-8001-000000000118';
INSERT INTO venture_data.courses(org_id,course_id,title) VALUES (:'org',:'course','Directory pagination');
INSERT INTO venture_data.course_staff(org_id,course_id,person_id) VALUES (:'org',:'course',:'author');
INSERT INTO venture_data.enrollments(org_id,course_id,person_id,active) VALUES
 (:'org',:'course','61000000-0000-4000-8001-000000000001',true),(:'org',:'course','61000000-0000-4000-8001-000000000002',false);

SELECT ok(NOT has_function_privilege('anon','venture_cmd.enrollment_candidate_page(uuid,uuid,uuid,text,text,uuid)','EXECUTE'),'anon cannot directly query directory');
SELECT ok(NOT has_function_privilege('authenticated','venture_cmd.enrollment_candidate_page(uuid,uuid,uuid,text,text,uuid)','EXECUTE'),'authenticated browser role cannot query directory directly');
SET LOCAL ROLE venture_gateway;
SELECT is(jsonb_array_length(venture_cmd.enrollment_candidate_page(:'subject',:'org',:'course','','all',NULL)->'members'),25,'directory page is bounded');
SELECT is(venture_cmd.enrollment_candidate_page(:'subject',:'org',:'course','','all',NULL)->>'nextAfter','61000000-0000-4000-8001-000000000025','cursor is last displayed member');
SELECT is(venture_cmd.enrollment_candidate_page(:'subject',:'org',:'course','','all','61000000-0000-4000-8001-000000000025')->'members'->0->>'studentId','61000000-0000-4000-8001-000000000026','next page starts after cursor');
SELECT is(venture_cmd.enrollment_candidate_page(:'subject',:'org',:'course','','all','61000000-0000-4000-8001-000000000100')->'members'->0->>'studentId','61000000-0000-4000-8001-000000000101','members beyond old limit can be reached');
SELECT is(venture_cmd.enrollment_candidate_page(:'subject',:'org',:'course','61000000000040008001000000000120','all',NULL)->'members',
 '[{"studentId":"61000000-0000-4000-8001-000000000120","status":"available"}]'::jsonb,'exact member ID finds a record past 100 without exposing other fields');
SELECT is(jsonb_array_length(venture_cmd.enrollment_candidate_page(:'subject',:'org',:'course','6100000000004000800100000000011','all',NULL)->'members'),8,'prefix excludes expired and other-tenant members');
SELECT is(venture_cmd.enrollment_candidate_page(:'subject',:'org',:'course','','enrolled',NULL)->'members'->0->>'studentId','61000000-0000-4000-8001-000000000001','enrolled filter returns current enrollment');
SELECT is(venture_cmd.enrollment_candidate_page(:'subject',:'org',:'course','','inactive',NULL)->'members'->0->>'studentId','61000000-0000-4000-8001-000000000002','inactive enrollment stays distinct');
SELECT is(venture_cmd.enrollment_candidate_page(:'subject',:'org',:'course','','available',NULL)->'members'->0->>'studentId','61000000-0000-4000-8001-000000000003','available filter excludes both enrollment states');
SELECT is(venture_cmd.enrollment_candidate_page(:'subject',:'org',:'course','','all','61000000-0000-4000-8001-000000000120')->'nextAfter','null'::jsonb,'last page has no continuation');
SELECT throws_ok(format('SELECT venture_cmd.enrollment_candidate_page(%L,%L,%L,''%%'',''all'',NULL)',:'subject',:'org',:'course'),'22023','invalid directory filters','wildcard input is rejected');
SELECT throws_ok(format('SELECT venture_cmd.enrollment_candidate_page(%L,%L,%L,'''',''all'',NULL)','61000000-0000-4000-8001-000000000003',:'org',:'course'),'42501','not permitted','ordinary member cannot page the directory');
SELECT throws_ok(format('SELECT venture_cmd.enrollment_candidate_page(%L,%L,%L,'''',''all'',NULL)',:'subject',:'other_org',:'course'),'42501','not permitted','author cannot read a different organisation directory');
RESET ROLE;
UPDATE venture_data.org_members SET can_author=false WHERE org_id=:'org' AND person_id=:'author';
SET LOCAL ROLE venture_gateway;
SELECT throws_ok(format('SELECT venture_cmd.enrollment_candidate_page(%L,%L,%L,'''',''all'',%L)',:'subject',:'org',:'course','61000000-0000-4000-8001-000000000025'),'42501','not permitted','paging rechecks revoked author access');
RESET ROLE;
SELECT * FROM finish();
ROLLBACK;
