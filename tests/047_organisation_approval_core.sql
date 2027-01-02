BEGIN;
SELECT plan(18);
\set approved_org '9c100000-0000-4000-8000-000000000001'
\set pending_org '9c100000-0000-4000-8000-000000000002'
\set rejected_org '9c100000-0000-4000-8000-000000000003'
\set suspended_org '9c100000-0000-4000-8000-000000000004'
\set default_org '9c100000-0000-4000-8000-000000000005'
\set person '9c100000-0000-4000-8000-000000000011'
\set subject '9c100000-0000-4000-8000-000000000021'
\set course '9c100000-0000-4000-8000-000000000031'

INSERT INTO venture_data.organizations(org_id,active,approval_state) VALUES
 (:'approved_org',true,'approved'),(:'pending_org',true,'pending'),(:'rejected_org',true,'rejected'),(:'suspended_org',false,'approved');
INSERT INTO venture_data.organizations(org_id,active) VALUES(:'default_org',true);
SELECT is((SELECT approval_state FROM venture_data.organizations WHERE org_id=:'default_org'),'pending','new organisations default to pending until an operator decision');
SELECT is((SELECT approval_state FROM venture_data.organizations WHERE org_id='d6680000-0000-4000-8000-000000000001'),'approved','organisations that existed before the migration are grandfathered as approved');
INSERT INTO venture_data.people(person_id,auth_subject,active,eligible_until)
 VALUES(:'person',:'subject',true,statement_timestamp()+interval '7 days');
INSERT INTO venture_data.courses(org_id,course_id) VALUES
 (:'approved_org',:'course'),(:'pending_org','9c100000-0000-4000-8000-000000000032'),
 (:'rejected_org','9c100000-0000-4000-8000-000000000033'),
 (:'suspended_org','9c100000-0000-4000-8000-000000000034');
INSERT INTO venture_data.enrollments(org_id,course_id,person_id,active) VALUES
 (:'approved_org',:'course',:'person',true),
 (:'pending_org','9c100000-0000-4000-8000-000000000032',:'person',true),
 (:'rejected_org','9c100000-0000-4000-8000-000000000033',:'person',true),
 (:'suspended_org','9c100000-0000-4000-8000-000000000034',:'person',true);

SELECT is((SELECT approval_state FROM venture_data.organizations WHERE org_id=:'approved_org'),'approved','an explicitly approved organisation keeps its approval state');
SELECT is((SELECT count(*)::integer FROM pg_proc WHERE oid IN (
 'venture_cmd.lock_student_lab(uuid,uuid,uuid)'::regprocedure,
 'venture_cmd.lock_lesson_revision_author(uuid,uuid,uuid)'::regprocedure,
 'venture_cmd.lock_quiz_revision_author(uuid,uuid,uuid)'::regprocedure,
 'venture_cmd.lock_lab_revision_author(uuid,uuid,uuid)'::regprocedure,
 'venture_cmd.lock_completion_author(uuid,uuid,uuid)'::regprocedure,
 'venture_cmd.lock_completion_student(uuid,uuid,uuid)'::regprocedure,
 'venture_cmd.lock_completion_staff(uuid,uuid,uuid,uuid)'::regprocedure,
 'venture_cmd.lock_cohort_author(uuid,uuid,uuid,uuid)'::regprocedure,
 'venture_cmd.lock_cohort_student(uuid,uuid,uuid,uuid)'::regprocedure,
 'venture_cmd.lock_completion_assignment_author(uuid,uuid,uuid,uuid)'::regprocedure,
 'venture_cmd.lock_cohort_invitee(uuid,uuid,uuid,uuid)'::regprocedure,
 'venture_cmd.lock_student_lab_history(uuid,uuid)'::regprocedure)
 AND prosrc LIKE '%venture_cmd.require_approved_org(p_org)%'),12,'all 12 gateway-used lifecycle lock helpers enforce approval');
SELECT ok((SELECT prosrc LIKE '%venture_cmd.require_approved_org(p_org)%' FROM pg_proc WHERE oid='venture_cmd.studio_author(uuid,uuid)'::regprocedure),'shared author helper enforces approval');
SELECT is((SELECT count(*)::integer FROM pg_proc WHERE oid IN (
 'venture_cmd.has_workspace_access(uuid,text,uuid)'::regprocedure,
 'venture_cmd.list_workspaces(uuid,text)'::regprocedure,
 'venture_cmd.list_workspaces_page(uuid,text,uuid)'::regprocedure)
 AND prosrc LIKE '%approval_state%'),3,'workspace handshake and both discovery pages check approval');
SET LOCAL ROLE venture_author;
SELECT is(venture_cmd.require_approved_org(:'approved_org'),true,'internal approval guard allows approved organisation');
SELECT throws_ok(format('SELECT venture_cmd.require_approved_org(%L)',:'pending_org'),'42501',NULL,'internal approval guard denies pending organisation');
SELECT throws_ok(format('SELECT venture_cmd.require_approved_org(%L)',:'rejected_org'),'42501',NULL,'internal approval guard denies rejected organisation');
SELECT throws_ok('SELECT venture_cmd.require_approved_org(''9c100000-0000-4000-8000-000000000099'')','42501',NULL,'internal approval guard denies missing organisation');
RESET ROLE;
SELECT is(has_column_privilege('venture_gateway','venture_data.organizations'::regclass,'approval_state','SELECT'),false,'gateway cannot read approval state directly');

SET LOCAL ROLE venture_gateway;
SELECT is(venture_cmd.has_workspace_access(:'subject','student',:'approved_org'),true,'approved active organisation allows workspace entry');
SELECT is(venture_cmd.has_workspace_access(:'subject','student',:'pending_org'),false,'pending organisation denies workspace entry');
SELECT is(venture_cmd.has_workspace_access(:'subject','student',:'rejected_org'),false,'rejected organisation denies workspace entry');
SELECT is(venture_cmd.has_workspace_access(:'subject','student',:'suspended_org'),false,'approval and suspension remain separate workspace gates');
SELECT is(jsonb_array_length(venture_cmd.list_workspaces(:'subject','student')),1,'workspace list excludes pending, rejected and suspended organisations');
SELECT is(jsonb_array_length(venture_cmd.list_workspaces_page(:'subject','student',NULL)->'workspaces'),1,'paged workspace list excludes pending, rejected and suspended organisations');
SELECT is(has_function_privilege('venture_gateway','venture_cmd.require_approved_org(uuid)','EXECUTE'),false,'gateway cannot call the internal approval helper directly');
RESET ROLE;

SELECT * FROM finish();
ROLLBACK;
