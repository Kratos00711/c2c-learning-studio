BEGIN;
SELECT plan(24);
\set org '95300000-0000-4000-8000-000000000001'
\set other_org '95300000-0000-4000-8000-000000000002'
\set pending_org '95300000-0000-4000-8000-000000000003'
\set course '95300000-0000-4000-8000-000000000004'
\set other_course '95300000-0000-4000-8000-000000000005'
\set pending_course '95300000-0000-4000-8000-000000000006'
\set learner '95300000-0000-4000-8000-000000000011'
\set other_learner '95300000-0000-4000-8000-000000000012'
\set nonmember '95300000-0000-4000-8000-000000000013'
\set admin '95300000-0000-4000-8000-000000000014'
\set ticket '95300000-0000-4000-8000-000000000021'
\set org_ticket '95300000-0000-4000-8000-000000000022'
\set other_learner_ticket '95300000-0000-4000-8000-000000000023'
\set other_org_ticket '95300000-0000-4000-8000-000000000024'
\set missing_ticket '95300000-0000-4000-8000-000000000025'

INSERT INTO venture_data.organizations(org_id,approval_state) VALUES
 (:'org','approved'),(:'other_org','approved'),(:'pending_org','pending');
INSERT INTO venture_data.people(person_id,auth_subject,eligible_until) VALUES
 (:'learner',:'learner',clock_timestamp()+interval '1 day'),
 (:'other_learner',:'other_learner',clock_timestamp()+interval '1 day'),
 (:'nonmember',:'nonmember',clock_timestamp()+interval '1 day'),
 (:'admin',:'admin',clock_timestamp()+interval '1 day');
INSERT INTO venture_data.platform_admins(person_id,active) VALUES(:'admin',true);
INSERT INTO venture_data.courses(org_id,course_id,title) VALUES
 (:'org',:'course','Support detail course'),(:'other_org',:'other_course','Other support detail course'),
 (:'pending_org',:'pending_course','Pending support detail course');
INSERT INTO venture_data.enrollments(org_id,course_id,person_id) VALUES
 (:'org',:'course',:'learner'),(:'org',:'course',:'other_learner'),(:'other_org',:'other_course',:'learner'),
 (:'pending_org',:'pending_course',:'learner');
INSERT INTO venture_data.support_requests(ticket_id,requester_id,org_id,workspace,category,title,details,state,staff_response,response_by,version,staff_response_at) VALUES
 (:'ticket',:'learner',:'org','student','support','Private ticket title','Private ticket details','resolved','Private response',:'admin',3,clock_timestamp()),
 (:'org_ticket',:'learner',:'org','organisation','complaint','Organisation ticket title','Organisation ticket details','open','',NULL,1,NULL),
 (:'other_learner_ticket',:'other_learner',:'org','student','support','Other student ticket','Other student details','open','',NULL,1,NULL),
 (:'other_org_ticket',:'learner',:'other_org','student','support','Other organisation ticket','Other organisation details','open','',NULL,1,NULL);

SET LOCAL ROLE venture_gateway;
SELECT is(venture_cmd.student_support_request_detail(:'learner',:'org',:'ticket')->'request'->>'ticketId',:'ticket','enrolled requester opens exact own student ticket');
SELECT is(venture_cmd.student_support_request_detail(:'learner',:'org',:'ticket')->'request'->>'category','support','detail retains request category');
SELECT is(venture_cmd.student_support_request_detail(:'learner',:'org',:'ticket')->'request'->>'title','Private ticket title','detail returns the exact own ticket title');
SELECT is(venture_cmd.student_support_request_detail(:'learner',:'org',:'ticket')->'request'->>'details','Private ticket details','detail returns the exact own ticket body');
SELECT is(venture_cmd.student_support_request_detail(:'learner',:'org',:'ticket')->'request'->>'state','resolved','detail returns current state');
SELECT is(venture_cmd.student_support_request_detail(:'learner',:'org',:'ticket')->'request'->>'staffResponse','Private response','detail returns current response only to its requester');
SELECT is(venture_cmd.student_support_request_detail(:'learner',:'org',:'ticket')->'request'->>'version','3','detail returns current optimistic version');
SELECT ok(venture_cmd.student_support_request_detail(:'learner',:'org',:'ticket')->'request'->>'createdAt' IS NOT NULL AND venture_cmd.student_support_request_detail(:'learner',:'org',:'ticket')->'request'->>'updatedAt' IS NOT NULL,'detail returns both request timestamps');
SELECT is((SELECT count(*) FROM jsonb_object_keys(venture_cmd.student_support_request_detail(:'learner',:'org',:'ticket')->'request')),9::bigint,'detail exposes only the established support request fields');
SELECT is(venture_cmd.student_support_request_detail(:'learner',:'org',:'missing_ticket')->'request','null'::jsonb,'unknown ticket id is not distinguishable from an inaccessible ticket');
SELECT is(venture_cmd.student_support_request_detail(:'learner',:'org',:'other_learner_ticket')->'request','null'::jsonb,'another enrolled learner ticket remains private');
SELECT is(venture_cmd.student_support_request_detail(:'learner',:'org',:'org_ticket')->'request','null'::jsonb,'organisation-workspace ticket cannot be opened through the student command');
SELECT is(venture_cmd.student_support_request_detail(:'learner',:'org',:'other_org_ticket')->'request','null'::jsonb,'ticket in another tenant is not returned');
SELECT throws_ok(format('SELECT venture_cmd.student_support_request_detail(%L,%L,%L)',:'admin',:'org',:'ticket'),'42501',NULL,'platform-admin role does not grant student ticket ownership');
SELECT throws_ok(format('SELECT venture_cmd.student_support_request_detail(NULL,%L,%L)',:'org',:'ticket'),'22023',NULL,'null command arguments are rejected');
SELECT throws_ok(format('SELECT venture_cmd.student_support_request_detail(%L,%L,%L)',:'nonmember',:'org',:'ticket'),'42501',NULL,'non-enrolled actor cannot resolve ticket details');
SELECT throws_ok(format('SELECT venture_cmd.student_support_request_detail(%L,%L,%L)',:'learner',:'pending_org',:'ticket'),'42501',NULL,'pending organisation is denied');
SELECT ok(has_function_privilege('venture_gateway','venture_cmd.student_support_request_detail(uuid,uuid,uuid)','EXECUTE'),'restricted server gateway can call the fixed detail function');
SELECT ok(NOT has_function_privilege('anon','venture_cmd.student_support_request_detail(uuid,uuid,uuid)','EXECUTE'),'anonymous SQL role cannot call the detail function');
SELECT ok(NOT has_function_privilege('authenticated','venture_cmd.student_support_request_detail(uuid,uuid,uuid)','EXECUTE'),'browser SQL role cannot call the detail function');
SELECT ok(NOT has_table_privilege('venture_gateway',(SELECT relation.oid FROM pg_catalog.pg_class relation JOIN pg_catalog.pg_namespace namespace ON namespace.oid=relation.relnamespace WHERE namespace.nspname='venture_data' AND relation.relname='support_requests'),'SELECT'),'gateway cannot bypass the scoped detail function with direct reads');
RESET ROLE;

UPDATE venture_data.enrollments SET active=false WHERE org_id=:'org' AND course_id=:'course' AND person_id=:'learner';
SET LOCAL ROLE venture_gateway;
SELECT throws_ok(format('SELECT venture_cmd.student_support_request_detail(%L,%L,%L)',:'learner',:'org',:'ticket'),'42501',NULL,'revoked enrollment denies ticket detail');
RESET ROLE;
UPDATE venture_data.enrollments SET active=true WHERE org_id=:'org' AND course_id=:'course' AND person_id=:'learner';
UPDATE venture_data.organizations SET active=false WHERE org_id=:'org';
SET LOCAL ROLE venture_gateway;
SELECT throws_ok(format('SELECT venture_cmd.student_support_request_detail(%L,%L,%L)',:'learner',:'org',:'ticket'),'42501',NULL,'suspended tenant denies ticket detail');
RESET ROLE;
SELECT is(obj_description(to_regprocedure('venture_cmd.student_support_request_detail(uuid,uuid,uuid)'),'pg_proc'),'venture synthetic scoped student support request detail 20270114000000','detail function records the migration marker');
SELECT * FROM finish();
ROLLBACK;
