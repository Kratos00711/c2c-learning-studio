BEGIN;
SELECT plan(17);
\set org '9c490000-0000-4000-8000-000000000001'
\set pending_org '9c490000-0000-4000-8000-000000000002'
\set course '9c490000-0000-4000-8000-000000000011'
\set pending_course '9c490000-0000-4000-8000-000000000012'
\set author '9c490000-0000-4000-8000-000000000021'
\set subject '9c490000-0000-4000-8000-000000000031'
\set candidate '9c490000-0000-4000-8000-000000000022'
\set candidate_subject '9c490000-0000-4000-8000-000000000032'
\set ticket '9c490000-0000-4000-8000-000000000041'

INSERT INTO venture_data.organizations(org_id,active,approval_state) VALUES
 (:'org',true,'approved'),(:'pending_org',true,'pending');
INSERT INTO venture_data.people(person_id,auth_subject,active,eligible_until) VALUES
 (:'author',:'subject',true,statement_timestamp()+interval '7 days'),
 (:'candidate',:'candidate_subject',true,statement_timestamp()+interval '7 days');
INSERT INTO venture_data.org_members(org_id,person_id,active,can_author) VALUES
 (:'org',:'author',true,true),(:'pending_org',:'author',true,true),
 (:'org',:'candidate',true,false),(:'pending_org',:'candidate',true,false);
INSERT INTO venture_data.courses(org_id,course_id) VALUES (:'org',:'course'),(:'pending_org',:'pending_course');
INSERT INTO venture_data.course_staff(org_id,course_id,person_id,can_grade) VALUES
 (:'org',:'course',:'author',true),(:'pending_org',:'pending_course',:'author',true);

SELECT is((SELECT count(*)::int FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
 WHERE n.nspname='venture_cmd' AND p.oid=ANY(SELECT to_regprocedure(signature)::oid
 FROM unnest(ARRAY[
  'venture_cmd.enroll_student(uuid,uuid,uuid,uuid)',
  'venture_cmd.enrollment_candidates(uuid,uuid,uuid)',
  'venture_cmd.enrollment_candidate_page(uuid,uuid,uuid,text,text,uuid)',
  'venture_cmd.lab_review_queue(uuid,uuid,uuid)',
  'venture_cmd.review_text_lab(uuid,uuid,uuid,integer,text)',
  'venture_cmd.release_lab_grade(uuid,uuid,uuid)',
  'venture_cmd.released_lab_grades(uuid,uuid)',
  'venture_cmd.propose_lab_correction(uuid,uuid,uuid,uuid,integer,text,text)',
  'venture_cmd.approve_lab_correction(uuid,uuid,uuid,uuid)',
  'venture_cmd.lab_correction_queue(uuid,uuid,uuid)',
  'venture_cmd.reject_lab_correction(uuid,uuid,uuid,uuid,text)',
  'venture_cmd.create_code_lab_with_cases(uuid,uuid,uuid,text,text,text,text,jsonb)',
  'venture_cmd.lab_review_page(uuid,uuid,uuid,uuid)',
  'venture_cmd.lab_review_search_page(uuid,uuid,uuid,uuid,text,text)',
  'venture_cmd.lab_review_search_page_v2(uuid,uuid,uuid,uuid,text,text)',
  'venture_cmd.lab_correction_page(uuid,uuid,uuid,timestamptz,uuid)',
  'venture_cmd.review_text_lab_with_rubric(uuid,uuid,uuid,jsonb,text)',
  'venture_cmd.quiz_grade_review_page(uuid,uuid,uuid,uuid)',
  'venture_cmd.release_quiz_grade(uuid,uuid,uuid)',
  'venture_cmd.studio_quiz_catalog_v2(uuid,uuid,uuid)',
  'venture_cmd.studio_lab_catalog_v2(uuid,uuid,uuid)',
  'venture_cmd.create_support_request(uuid,uuid,text,uuid,text,text,text)',
  'venture_cmd.support_request_page(uuid,uuid,text,timestamptz,uuid)'
 ]::text[]) AS signature)
  AND position('require_approved_org' in p.prosrc)>0),23,
 'all 23 staff/enrolment/support inline tenant commands have an approval guard');
SELECT is((SELECT p.provolatile::text FROM pg_proc p WHERE p.oid='venture_cmd.released_lab_grades(uuid,uuid)'::regprocedure),'v',
 'SQL-language guard command is volatile so its organisation row lock is allowed');

SELECT is(has_column_privilege('venture_gateway','venture_data.organizations'::regclass,'approval_state','SELECT'),false,
 'gateway cannot read approval state directly');
SET LOCAL ROLE venture_gateway;
SELECT is(has_function_privilege('venture_gateway','venture_cmd.require_approved_org(uuid)','EXECUTE'),false,
 'gateway cannot call the internal approval guard directly');
SELECT lives_ok(format('SELECT venture_cmd.enrollment_candidates(%L,%L,%L)',:'subject',:'org',:'course'),
 'approved organisation author can read enrolment candidates');
SELECT throws_ok(format('SELECT venture_cmd.enrollment_candidates(%L,%L,%L)',:'subject',:'pending_org',:'pending_course'),
 '42501',NULL,'pending organisation blocks direct enrolment directory command');
SELECT lives_ok(format('SELECT venture_cmd.lab_review_queue(%L,%L,%L)',:'subject',:'org',:'course'),
 'approved organisation staff can read lab review queue');
SELECT throws_ok(format('SELECT venture_cmd.lab_review_queue(%L,%L,%L)',:'subject',:'pending_org',:'pending_course'),
 '42501',NULL,'pending organisation blocks direct lab review command');
SELECT throws_ok(format('SELECT venture_cmd.release_lab_grade(%L,%L,%L)',:'subject',:'pending_org','9c490000-0000-4000-8000-000000000051'),
 '42501',NULL,'pending organisation blocks direct lab grade release');
SELECT throws_ok(format('SELECT venture_cmd.release_quiz_grade(%L,%L,%L)',:'subject',:'pending_org','9c490000-0000-4000-8000-000000000052'),
 '42501',NULL,'pending organisation blocks direct quiz grade release');
SELECT throws_ok(format('SELECT venture_cmd.quiz_grade_review_page(%L,%L,%L,NULL)',:'subject',:'pending_org',:'pending_course'),
 '42501',NULL,'pending organisation blocks direct quiz review queue');
SELECT throws_ok(format('SELECT venture_cmd.studio_quiz_catalog_v2(%L,%L,%L)',:'subject',:'pending_org',:'pending_course'),
 '42501',NULL,'pending organisation blocks versioned quiz catalog');
SELECT throws_ok(format('SELECT venture_cmd.studio_lab_catalog_v2(%L,%L,%L)',:'subject',:'pending_org',:'pending_course'),
 '42501',NULL,'pending organisation blocks versioned lab catalog');
SELECT lives_ok(format('SELECT venture_cmd.create_support_request(%L,%L,%L,%L,%L,%L,%L)',
 :'subject',:'org','organisation',:'ticket','support','Access help','Please review access.'),
 'approved organisation member can create a support request');
SELECT throws_ok(format('SELECT venture_cmd.create_support_request(%L,%L,%L,%L,%L,%L,%L)',
 :'subject',:'pending_org','organisation','9c490000-0000-4000-8000-000000000042','support','Access help','Please review access.'),
 '42501',NULL,'pending organisation blocks direct support creation');
SELECT lives_ok(format('SELECT venture_cmd.support_request_page(%L,%L,%L,NULL,NULL)',:'subject',:'org','organisation'),
 'approved organisation member can read support requests');
SELECT throws_ok(format('SELECT venture_cmd.support_request_page(%L,%L,%L,NULL,NULL)',:'subject',:'pending_org','organisation'),
 '42501',NULL,'pending organisation blocks direct support history');
RESET ROLE;

SELECT * FROM finish();
ROLLBACK;
