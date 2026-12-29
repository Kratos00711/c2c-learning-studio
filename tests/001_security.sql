-- Run against freshly migrated disposable database as local superuser.
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA public;
SET LOCAL search_path=public,pg_catalog;
SELECT plan(59);
INSERT INTO venture_data.people(person_id,auth_subject,eligible_until) VALUES
 ('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000101',now()+interval '1 day'),
 ('00000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000102',now()+interval '1 day'),
 ('00000000-0000-0000-0000-000000000003','00000000-0000-0000-0000-000000000103',now()-interval '1 day');
INSERT INTO venture_data.organizations(org_id) VALUES
 ('00000000-0000-0000-0000-000000000011'),
 ('00000000-0000-0000-0000-000000000012');
INSERT INTO venture_data.org_members(org_id,person_id) VALUES
 ('00000000-0000-0000-0000-000000000011','00000000-0000-0000-0000-000000000001'),
 ('00000000-0000-0000-0000-000000000012','00000000-0000-0000-0000-000000000002');
INSERT INTO venture_data.courses(org_id,course_id) VALUES
 ('00000000-0000-0000-0000-000000000011','00000000-0000-0000-0000-000000000021'),
 ('00000000-0000-0000-0000-000000000012','00000000-0000-0000-0000-000000000021'),
 ('00000000-0000-0000-0000-000000000012','00000000-0000-0000-0000-000000000022');
INSERT INTO venture_data.enrollments(org_id,course_id,person_id) VALUES
 ('00000000-0000-0000-0000-000000000011','00000000-0000-0000-0000-000000000021','00000000-0000-0000-0000-000000000001'),
 ('00000000-0000-0000-0000-000000000012','00000000-0000-0000-0000-000000000021','00000000-0000-0000-0000-000000000002'),
 ('00000000-0000-0000-0000-000000000011','00000000-0000-0000-0000-000000000021','00000000-0000-0000-0000-000000000003');
INSERT INTO venture_data.quizzes(org_id,course_id,quiz_id,published) VALUES
 ('00000000-0000-0000-0000-000000000011','00000000-0000-0000-0000-000000000021','00000000-0000-0000-0000-000000000031',true),
 ('00000000-0000-0000-0000-000000000012','00000000-0000-0000-0000-000000000021','00000000-0000-0000-0000-000000000031',true),
 ('00000000-0000-0000-0000-000000000011','00000000-0000-0000-0000-000000000021','00000000-0000-0000-0000-000000000032',false);
INSERT INTO venture_data.questions(org_id,quiz_id,question_id,prompt) VALUES
 ('00000000-0000-0000-0000-000000000011','00000000-0000-0000-0000-000000000031','00000000-0000-0000-0000-000000000041','A prompt'),
 ('00000000-0000-0000-0000-000000000012','00000000-0000-0000-0000-000000000031','00000000-0000-0000-0000-000000000041','B prompt'),
 ('00000000-0000-0000-0000-000000000011','00000000-0000-0000-0000-000000000032','00000000-0000-0000-0000-000000000041','draft');
INSERT INTO venture_data.options(org_id,quiz_id,question_id,option_id,label) VALUES
 ('00000000-0000-0000-0000-000000000011','00000000-0000-0000-0000-000000000031','00000000-0000-0000-0000-000000000041','00000000-0000-0000-0000-000000000051','Option alpha'),
 ('00000000-0000-0000-0000-000000000011','00000000-0000-0000-0000-000000000031','00000000-0000-0000-0000-000000000041','00000000-0000-0000-0000-000000000052','Option beta'),
 ('00000000-0000-0000-0000-000000000012','00000000-0000-0000-0000-000000000031','00000000-0000-0000-0000-000000000041','00000000-0000-0000-0000-000000000053','Option gamma'),
 ('00000000-0000-0000-0000-000000000011','00000000-0000-0000-0000-000000000032','00000000-0000-0000-0000-000000000041','00000000-0000-0000-0000-000000000054','draft');
INSERT INTO venture_secret.answer_keys(org_id,quiz_id,question_id,correct_option_id) VALUES
 ('00000000-0000-0000-0000-000000000011','00000000-0000-0000-0000-000000000031','00000000-0000-0000-0000-000000000041','00000000-0000-0000-0000-000000000051'),
 ('00000000-0000-0000-0000-000000000012','00000000-0000-0000-0000-000000000031','00000000-0000-0000-0000-000000000041','00000000-0000-0000-0000-000000000053');
INSERT INTO venture_data.labs(org_id,course_id,lab_id) VALUES
 ('00000000-0000-0000-0000-000000000011','00000000-0000-0000-0000-000000000021','00000000-0000-0000-0000-000000000071');
INSERT INTO venture_secret.lab_test_cases(org_id,lab_id,test_id,expected) VALUES
 ('00000000-0000-0000-0000-000000000011','00000000-0000-0000-0000-000000000071','00000000-0000-0000-0000-000000000072','secret');
INSERT INTO venture_data.attempts(org_id,course_id,quiz_id,attempt_id,person_id,question_id,deadline) VALUES
 ('00000000-0000-0000-0000-000000000011','00000000-0000-0000-0000-000000000021','00000000-0000-0000-0000-000000000031','00000000-0000-0000-0000-000000000061','00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000041',now()+interval '1 day'),
 ('00000000-0000-0000-0000-000000000012','00000000-0000-0000-0000-000000000021','00000000-0000-0000-0000-000000000031','00000000-0000-0000-0000-000000000061','00000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000041',now()+interval '1 day'),
 ('00000000-0000-0000-0000-000000000011','00000000-0000-0000-0000-000000000021','00000000-0000-0000-0000-000000000031','00000000-0000-0000-0000-000000000062','00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000041',now()-interval '1 day'),
 ('00000000-0000-0000-0000-000000000011','00000000-0000-0000-0000-000000000021','00000000-0000-0000-0000-000000000031','00000000-0000-0000-0000-000000000063','00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000041',now()+interval '1 day'),
 ('00000000-0000-0000-0000-000000000011','00000000-0000-0000-0000-000000000021','00000000-0000-0000-0000-000000000031','00000000-0000-0000-0000-000000000064','00000000-0000-0000-0000-000000000003','00000000-0000-0000-0000-000000000041',now()+interval '1 day'),
 ('00000000-0000-0000-0000-000000000011','00000000-0000-0000-0000-000000000021','00000000-0000-0000-0000-000000000031','00000000-0000-0000-0000-000000000065','00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000041',now()+interval '1 day');
INSERT INTO venture_audit.submission_events(org_id,attempt_id,actor) VALUES
 ('00000000-0000-0000-0000-000000000011','00000000-0000-0000-0000-000000000063','00000000-0000-0000-0000-000000000001');
SELECT throws_ok('INSERT INTO venture_data.course_staff(org_id,course_id,person_id) VALUES(''00000000-0000-0000-0000-000000000011'',''00000000-0000-0000-0000-000000000021'',''00000000-0000-0000-0000-000000000002'')','23503',NULL,'staff cannot borrow another tenant membership');
SELECT throws_ok('INSERT INTO venture_data.quizzes(org_id,course_id,quiz_id) VALUES(''00000000-0000-0000-0000-000000000011'',''00000000-0000-0000-0000-000000000022'',''00000000-0000-0000-0000-000000000033'')','23503',NULL,'quiz cannot reference another tenant course');
SELECT throws_ok('INSERT INTO venture_data.quizzes(org_id,course_id,quiz_id) VALUES(''00000000-0000-0000-0000-000000000011'',NULL,''00000000-0000-0000-0000-000000000033'')','23502',NULL,'null parent cannot bypass composite FK');
SELECT throws_ok('INSERT INTO venture_secret.answer_keys(org_id,quiz_id,question_id,correct_option_id) VALUES(''00000000-0000-0000-0000-000000000011'',''00000000-0000-0000-0000-000000000032'',''00000000-0000-0000-0000-000000000041'',''00000000-0000-0000-0000-000000000053'')','23503',NULL,'answer cannot point to another tenant option');
SELECT throws_ok('INSERT INTO venture_secret.lab_test_cases(org_id,lab_id,test_id,expected) VALUES(''00000000-0000-0000-0000-000000000012'',''00000000-0000-0000-0000-000000000071'',''00000000-0000-0000-0000-000000000073'',''x'')','23503',NULL,'hidden test cannot attach to another tenant lab');
SELECT throws_ok('INSERT INTO venture_data.attempts(org_id,course_id,quiz_id,attempt_id,person_id,question_id,deadline) VALUES(''00000000-0000-0000-0000-000000000011'',''00000000-0000-0000-0000-000000000021'',''00000000-0000-0000-0000-000000000031'',''00000000-0000-0000-0000-000000000066'',''00000000-0000-0000-0000-000000000002'',''00000000-0000-0000-0000-000000000041'',now())','23503',NULL,'attempt requires enrollment in same tenant');
SELECT throws_ok('INSERT INTO venture_data.attempts(org_id,course_id,quiz_id,attempt_id,person_id,question_id,deadline) VALUES(''00000000-0000-0000-0000-000000000011'',''00000000-0000-0000-0000-000000000021'',''00000000-0000-0000-0000-000000000031'',''00000000-0000-0000-0000-000000000066'',NULL,''00000000-0000-0000-0000-000000000041'',now())','23502',NULL,'null student cannot bypass FK');
SELECT ok(NOT has_function_privilege('anon','venture_cmd.read_options(uuid,uuid,uuid,uuid)','EXECUTE'),'anon lacks explicit read_options execute');
SELECT ok(NOT has_function_privilege('anon','venture_cmd.submit_answer(uuid,uuid,uuid,uuid)','EXECUTE'),'anon lacks explicit submit_answer execute');
SELECT ok(NOT has_function_privilege('authenticated','venture_cmd.read_options(uuid,uuid,uuid,uuid)','EXECUTE'),'authenticated lacks explicit read_options execute');
SELECT ok(NOT has_function_privilege('authenticated','venture_cmd.submit_answer(uuid,uuid,uuid,uuid)','EXECUTE'),'authenticated lacks explicit submit_answer execute');
SELECT ok(NOT has_function_privilege('venture_worker','venture_cmd.read_options(uuid,uuid,uuid,uuid)','EXECUTE'),'venture_worker lacks explicit read_options execute');
SELECT ok(NOT has_function_privilege('venture_worker','venture_cmd.submit_answer(uuid,uuid,uuid,uuid)','EXECUTE'),'venture_worker lacks explicit submit_answer execute');
SELECT ok(has_function_privilege('venture_gateway','venture_cmd.submit_answer(uuid,uuid,uuid,uuid)','EXECUTE'),'gateway has only intended command grant');
SELECT ok(NOT has_schema_privilege('venture_grader','venture_cmd','CREATE'),'grader cannot create new commands');
SELECT ok(NOT pg_has_role('venture_gateway','venture_grader','MEMBER'),'gateway cannot assume grader owner');
SELECT ok(NOT pg_has_role('venture_gateway','venture_reader','MEMBER'),'gateway cannot assume reader owner');
SELECT ok(NOT has_schema_privilege('venture_gateway','venture_secret','USAGE'),'gateway cannot access secret schema');
SELECT ok(NOT has_schema_privilege('venture_gateway','venture_cmd','CREATE'),'gateway cannot create commands');
SELECT ok(NOT has_table_privilege('venture_reader','venture_secret.answer_keys','SELECT'),'reader owner cannot read answer keys');
SELECT ok(NOT has_table_privilege('venture_grader','venture_secret.lab_test_cases','SELECT'),'grader owner cannot read hidden lab tests');
SELECT ok(NOT has_table_privilege('venture_grader','venture_audit.submission_events','UPDATE') AND NOT has_table_privilege('venture_grader','venture_audit.submission_events','DELETE') AND NOT has_table_privilege('venture_grader','venture_audit.submission_events','TRUNCATE'),'grader audit access is append-only');
SET LOCAL ROLE anon;
SELECT throws_ok('SELECT * FROM venture_cmd.read_options(''00000000-0000-0000-0000-000000000101'',''00000000-0000-0000-0000-000000000011'',''00000000-0000-0000-0000-000000000031'',''00000000-0000-0000-0000-000000000041'')','42501',NULL,'anon cannot call read command');
SELECT throws_ok('SELECT venture_cmd.submit_answer(''00000000-0000-0000-0000-000000000101'',''00000000-0000-0000-0000-000000000011'',''00000000-0000-0000-0000-000000000061'',''00000000-0000-0000-0000-000000000051'')','42501',NULL,'anon cannot call grading command');
SELECT throws_ok('SELECT * FROM venture_secret.answer_keys','42501',NULL,'anon cannot read answer keys');
RESET ROLE;
SET LOCAL ROLE authenticated;
SELECT throws_ok('SELECT * FROM venture_cmd.read_options(''00000000-0000-0000-0000-000000000101'',''00000000-0000-0000-0000-000000000011'',''00000000-0000-0000-0000-000000000031'',''00000000-0000-0000-0000-000000000041'')','42501',NULL,'authenticated cannot call read command');
SELECT throws_ok('SELECT venture_cmd.submit_answer(''00000000-0000-0000-0000-000000000101'',''00000000-0000-0000-0000-000000000011'',''00000000-0000-0000-0000-000000000061'',''00000000-0000-0000-0000-000000000051'')','42501',NULL,'authenticated cannot call grading command');
SELECT throws_ok('SELECT * FROM venture_secret.answer_keys','42501',NULL,'authenticated cannot read answer keys');
RESET ROLE;
SET LOCAL ROLE venture_worker;
SELECT throws_ok('SELECT * FROM venture_cmd.read_options(''00000000-0000-0000-0000-000000000101'',''00000000-0000-0000-0000-000000000011'',''00000000-0000-0000-0000-000000000031'',''00000000-0000-0000-0000-000000000041'')','42501',NULL,'venture_worker cannot call read command');
SELECT throws_ok('SELECT venture_cmd.submit_answer(''00000000-0000-0000-0000-000000000101'',''00000000-0000-0000-0000-000000000011'',''00000000-0000-0000-0000-000000000061'',''00000000-0000-0000-0000-000000000051'')','42501',NULL,'venture_worker cannot call grading command');
SELECT throws_ok('SELECT * FROM venture_secret.answer_keys','42501',NULL,'venture_worker cannot read answer keys');
RESET ROLE;
SET LOCAL ROLE venture_gateway;
SELECT throws_ok('SELECT * FROM venture_secret.answer_keys','42501',NULL,'gateway cannot read keys');
SELECT throws_ok('SELECT * FROM venture_secret.lab_test_cases','42501',NULL,'gateway cannot read hidden tests');
SELECT throws_ok('SELECT * FROM venture_data.options','42501',NULL,'gateway cannot bypass option projection');
SELECT throws_ok('UPDATE venture_data.attempts SET submitted_at=now()','42501',NULL,'gateway cannot bypass grading command');
SELECT throws_ok('DELETE FROM venture_audit.submission_events','42501',NULL,'gateway cannot delete audit history');
SELECT is((SELECT count(*) FROM venture_cmd.read_options('00000000-0000-0000-0000-000000000101','00000000-0000-0000-0000-000000000011','00000000-0000-0000-0000-000000000031','00000000-0000-0000-0000-000000000041')),2::bigint,'enrolled user sees own options');
SELECT is((SELECT count(*) FROM venture_cmd.read_options('00000000-0000-0000-0000-000000000101','00000000-0000-0000-0000-000000000012','00000000-0000-0000-0000-000000000031','00000000-0000-0000-0000-000000000041')),0::bigint,'same quiz IDs in other tenant are isolated');
SELECT is((SELECT count(*) FROM venture_cmd.read_options('00000000-0000-0000-0000-000000000102','00000000-0000-0000-0000-000000000011','00000000-0000-0000-0000-000000000031','00000000-0000-0000-0000-000000000041')),0::bigint,'other student cannot see tenant A options');
SELECT is((SELECT count(*) FROM venture_cmd.read_options('00000000-0000-0000-0000-000000000103','00000000-0000-0000-0000-000000000011','00000000-0000-0000-0000-000000000031','00000000-0000-0000-0000-000000000041')),0::bigint,'expired student cannot see options');
SELECT is((SELECT count(*) FROM venture_cmd.read_options('00000000-0000-0000-0000-000000000101','00000000-0000-0000-0000-000000000011','00000000-0000-0000-0000-000000000032','00000000-0000-0000-0000-000000000041')),0::bigint,'unpublished version hidden');
SELECT is((SELECT array_agg(k ORDER BY k) FROM venture_cmd.read_options('00000000-0000-0000-0000-000000000101','00000000-0000-0000-0000-000000000011','00000000-0000-0000-0000-000000000031','00000000-0000-0000-0000-000000000041') x CROSS JOIN LATERAL jsonb_object_keys(to_jsonb(x)) AS keys(k) WHERE x.option_id='00000000-0000-0000-0000-000000000051'),ARRAY['label','option_id']::text[],'projection returns only label and option_id');
SELECT throws_ok('SELECT venture_cmd.submit_answer(''00000000-0000-0000-0000-000000000101'',''00000000-0000-0000-0000-000000000012'',''00000000-0000-0000-0000-000000000061'',''00000000-0000-0000-0000-000000000053'')','42501',NULL,'cannot submit to other tenant with same attempt ID');
SELECT throws_ok('SELECT venture_cmd.submit_answer(''00000000-0000-0000-0000-000000000102'',''00000000-0000-0000-0000-000000000011'',''00000000-0000-0000-0000-000000000061'',''00000000-0000-0000-0000-000000000051'')','42501',NULL,'other student cannot submit victim attempt');
SELECT throws_ok('SELECT venture_cmd.submit_answer(''00000000-0000-0000-0000-000000000103'',''00000000-0000-0000-0000-000000000011'',''00000000-0000-0000-0000-000000000064'',''00000000-0000-0000-0000-000000000051'')','42501',NULL,'expired student cannot submit');
SELECT throws_ok('SELECT venture_cmd.submit_answer(''00000000-0000-0000-0000-000000000101'',''00000000-0000-0000-0000-000000000011'',''00000000-0000-0000-0000-000000000062'',''00000000-0000-0000-0000-000000000051'')','55000',NULL,'deadline enforced in database');
SELECT throws_ok('SELECT venture_cmd.submit_answer(''00000000-0000-0000-0000-000000000101'',''00000000-0000-0000-0000-000000000011'',''00000000-0000-0000-0000-000000000061'',''00000000-0000-0000-0000-000000000053'')','22023',NULL,'option from other tenant rejected');
SELECT throws_ok('SELECT venture_cmd.submit_answer(''00000000-0000-0000-0000-000000000101'',''00000000-0000-0000-0000-000000000011'',''00000000-0000-0000-0000-000000000061'',NULL)','22023',NULL,'null option rejected');
SELECT is(venture_cmd.submit_answer('00000000-0000-0000-0000-000000000101','00000000-0000-0000-0000-000000000011','00000000-0000-0000-0000-000000000061','00000000-0000-0000-0000-000000000051'),'00000000-0000-0000-0000-000000000061'::uuid,'valid answer returns only receipt');
SELECT is(venture_cmd.submit_answer('00000000-0000-0000-0000-000000000101','00000000-0000-0000-0000-000000000011','00000000-0000-0000-0000-000000000061','00000000-0000-0000-0000-000000000051'),'00000000-0000-0000-0000-000000000061'::uuid,'identical retry is idempotent');
SELECT throws_ok('SELECT venture_cmd.submit_answer(''00000000-0000-0000-0000-000000000101'',''00000000-0000-0000-0000-000000000011'',''00000000-0000-0000-0000-000000000061'',''00000000-0000-0000-0000-000000000052'')','55000',NULL,'changed retry rejected');
SELECT is(venture_cmd.submit_answer('00000000-0000-0000-0000-000000000101','00000000-0000-0000-0000-000000000011','00000000-0000-0000-0000-000000000065','00000000-0000-0000-0000-000000000052'),'00000000-0000-0000-0000-000000000065'::uuid,'wrong answer has same receipt shape');
SELECT throws_ok('SELECT venture_cmd.submit_answer(''00000000-0000-0000-0000-000000000101'',''00000000-0000-0000-0000-000000000011'',''00000000-0000-0000-0000-000000000063'',''00000000-0000-0000-0000-000000000051'')','23505',NULL,'injected audit collision aborts grading transaction');
RESET ROLE;
SELECT is((SELECT score FROM venture_secret.graded_answers WHERE org_id='00000000-0000-0000-0000-000000000011' AND attempt_id='00000000-0000-0000-0000-000000000061'),1::smallint,'stored grade computed from private key');
SELECT is((SELECT score FROM venture_secret.graded_answers WHERE org_id='00000000-0000-0000-0000-000000000011' AND attempt_id='00000000-0000-0000-0000-000000000065'),0::smallint,'stored grade computed from private key');
SELECT is((SELECT count(*) FROM venture_audit.submission_events WHERE org_id='00000000-0000-0000-0000-000000000011' AND attempt_id='00000000-0000-0000-0000-000000000061'),1::bigint,'retry does not duplicate audit event');
SELECT is((SELECT count(*) FROM venture_secret.graded_answers WHERE org_id='00000000-0000-0000-0000-000000000011' AND attempt_id='00000000-0000-0000-0000-000000000063'),0::bigint,'failed audit leaves no grade');
SELECT ok((SELECT submitted_at IS NULL FROM venture_data.attempts WHERE org_id='00000000-0000-0000-0000-000000000011' AND attempt_id='00000000-0000-0000-0000-000000000063'),'failed audit leaves attempt open');
SELECT is((SELECT count(*) FROM venture_secret.graded_answers WHERE org_id='00000000-0000-0000-0000-000000000012'),0::bigint,'no tenant B grade created');
SELECT * FROM finish();
ROLLBACK;
