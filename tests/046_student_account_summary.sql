BEGIN;
SELECT plan(16);
\set org '9c000000-0000-4000-8000-000000000001'
\set other_org '9c000000-0000-4000-8000-000000000002'
\set inactive_org '9c000000-0000-4000-8000-000000000003'
\set learner '9c000000-0000-4000-8000-000000000011'
\set learner_subject '9c000000-0000-4000-8000-000000000021'
\set other '9c000000-0000-4000-8000-000000000012'
\set other_subject '9c000000-0000-4000-8000-000000000022'
\set expired '9c000000-0000-4000-8000-000000000013'
\set expired_subject '9c000000-0000-4000-8000-000000000023'
\set disabled '9c000000-0000-4000-8000-000000000014'
\set disabled_subject '9c000000-0000-4000-8000-000000000024'
\set course '9c000000-0000-4000-8000-000000000031'
\set other_course '9c000000-0000-4000-8000-000000000032'

INSERT INTO venture_data.organizations(org_id,active) VALUES(:'org',true),(:'other_org',true),(:'inactive_org',false);
INSERT INTO venture_data.people(person_id,auth_subject,active,eligible_until) VALUES
 (:'learner',:'learner_subject',true,now()+interval '7 days'),
 (:'other',:'other_subject',true,now()+interval '7 days'),
 (:'expired',:'expired_subject',true,now()-interval '1 day'),
 (:'disabled',:'disabled_subject',false,now()+interval '7 days');
INSERT INTO venture_data.courses(org_id,course_id) VALUES(:'org',:'course'),(:'other_org',:'other_course');
INSERT INTO venture_data.enrollments(org_id,course_id,person_id,active) VALUES
 (:'org',:'course',:'learner',true),(:'org',:'course',:'expired',true),(:'org',:'course',:'disabled',true),
 (:'other_org',:'other_course',:'other',true);

SELECT is(has_table_privilege('venture_gateway','venture_data.people','SELECT'),false,'gateway has no direct people table access');
SELECT is(has_table_privilege('venture_gateway','venture_data.enrollments','SELECT'),false,'gateway has no direct enrollment table access');
SELECT is(has_table_privilege('venture_gateway','venture_data.organizations','SELECT'),false,'gateway has no direct organisation table access');
SET LOCAL ROLE venture_gateway;
SELECT is(venture_cmd.student_account_summary(:'learner_subject',:'org')->>'active','true','own account active status is returned');
SELECT is(venture_cmd.student_account_summary(:'learner_subject',:'org')->>'eligible','true','current eligibility is returned');
SELECT is(venture_cmd.student_account_summary(:'learner_subject',:'org')->>'activeEnrollment','true','active enrollment status is returned');
SELECT is((venture_cmd.student_account_summary(:'learner_subject',:'org')->>'eligibleUntil')::timestamptz > statement_timestamp(),true,'eligibility expiry is returned');
SELECT is(venture_cmd.student_account_summary(:'expired_subject',:'org')->>'eligible','false','expired eligibility is disclosed as inactive');
SELECT is(venture_cmd.student_account_summary(:'disabled_subject',:'org')->>'active','false','disabled account status is disclosed to its owner');
SELECT throws_ok(format('SELECT venture_cmd.student_account_summary(%L,%L)',:'other_subject',:'org'),'42501',NULL,'another learner cannot inspect this organisation');
SELECT throws_ok(format('SELECT venture_cmd.student_account_summary(%L,%L)',:'learner_subject',:'other_org'),'42501',NULL,'learner cannot inspect an unrelated organisation');
SELECT throws_ok(format('SELECT venture_cmd.student_account_summary(%L,%L)',:'learner_subject',:'inactive_org'),'42501',NULL,'inactive organisation status is not exposed');
SELECT throws_ok(format('SELECT venture_cmd.student_account_summary(%L,%L)','9c000000-0000-4000-8000-000000000099',:'org'),'42501',NULL,'unknown authenticated subject is denied');
SELECT is(has_function_privilege('venture_gateway','venture_cmd.student_account_summary(uuid,uuid)','EXECUTE'),true,'gateway can execute the fixed account summary command');
SELECT is(has_function_privilege('anon','venture_cmd.student_account_summary(uuid,uuid)','EXECUTE'),false,'anonymous cannot execute account summary');
SELECT is(has_function_privilege('authenticated','venture_cmd.student_account_summary(uuid,uuid)','EXECUTE'),false,'browser role cannot execute account summary directly');
RESET ROLE;
SELECT * FROM finish();
ROLLBACK;
