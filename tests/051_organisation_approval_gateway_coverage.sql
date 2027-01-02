BEGIN;
SELECT plan(4);

-- Shared authorization helpers themselves must fail closed on organisation approval.
WITH required(signature) AS (VALUES
 ('venture_cmd.studio_author(uuid,uuid)'),
 ('venture_cmd.lock_student_lab(uuid,uuid,uuid)'),
 ('venture_cmd.lock_lesson_revision_author(uuid,uuid,uuid)'),
 ('venture_cmd.lock_quiz_revision_author(uuid,uuid,uuid)'),
 ('venture_cmd.lock_lab_revision_author(uuid,uuid,uuid)'),
 ('venture_cmd.lock_completion_author(uuid,uuid,uuid)'),
 ('venture_cmd.lock_completion_student(uuid,uuid,uuid)'),
 ('venture_cmd.lock_completion_staff(uuid,uuid,uuid,uuid)'),
 ('venture_cmd.lock_cohort_author(uuid,uuid,uuid,uuid)'),
 ('venture_cmd.lock_cohort_student(uuid,uuid,uuid,uuid)'),
 ('venture_cmd.lock_completion_assignment_author(uuid,uuid,uuid,uuid)'),
 ('venture_cmd.lock_cohort_invitee(uuid,uuid,uuid,uuid)'),
 ('venture_cmd.lock_student_lab_history(uuid,uuid)')
)
SELECT is((SELECT count(*) FROM required r
 LEFT JOIN pg_proc p ON p.oid=to_regprocedure(r.signature)
 WHERE p.oid IS NULL OR p.prosrc NOT ILIKE '%require_approved_org%'),0::bigint,
 'all shared author, workspace, lifecycle and history guards enforce organisation approval');
SELECT ok((SELECT p.prosrc ILIKE '%approval_state%'
 FROM pg_proc p WHERE p.oid='venture_cmd.has_workspace_access(uuid,text,uuid)'::regprocedure),
 'workspace handshake directly checks organisation approval state');
SELECT is((SELECT count(*) FROM pg_proc p WHERE p.oid=ANY(ARRAY[
 'venture_cmd.has_workspace_access(uuid,text,uuid)'::regprocedure,
 'venture_cmd.list_workspaces(uuid,text)'::regprocedure,
 'venture_cmd.list_workspaces_page(uuid,text,uuid)'::regprocedure
 ]) AND p.prosrc ILIKE '%approval_state%'),3::bigint,
 'all three workspace discovery functions check organisation approval state');

-- New gateway-executable tenant functions must include a direct approval check
-- or call one of the approved shared guards. Only explicitly named admin and
-- rate-budget functions are exempt so administrators retain visibility.
SELECT diag(coalesce((SELECT string_agg(p.oid::regprocedure::text, ', ' ORDER BY p.proname)
 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
 WHERE n.nspname='venture_cmd'
   AND has_function_privilege('venture_gateway',p.oid,'EXECUTE')
   AND p.proname NOT IN (
     'take_budget',
     'admin_organisations','admin_set_organisation_status','admin_status_history',
     'admin_organisation_page','admin_support_request_page','admin_person_access_page',
     'admin_revoke_person_access','admin_renew_person_eligibility',
     'admin_set_organisation_approval','admin_organisation_approval_history_page',
     'respond_support_request',
     'has_workspace_access','list_workspaces','list_workspaces_page'
   )
   AND NOT (p.prosrc ILIKE ANY (ARRAY[
     '%require_approved_org%', '%studio_author%',
     '%lock_student_lab%', '%lock_lesson_revision_author%', '%lock_quiz_revision_author%',
     '%lock_lab_revision_author%', '%lock_completion_author%', '%lock_completion_student%',
     '%lock_completion_staff%', '%lock_cohort_author%', '%lock_cohort_student%',
     '%lock_completion_assignment_author%', '%lock_cohort_invitee%',
     '%lock_student_lab_history%'
   ]))), 'none'));
SELECT is((SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
 WHERE n.nspname='venture_cmd'
   AND has_function_privilege('venture_gateway',p.oid,'EXECUTE')
   AND p.proname NOT IN (
     'take_budget',
     'admin_organisations','admin_set_organisation_status','admin_status_history',
     'admin_organisation_page','admin_support_request_page','admin_person_access_page',
     'admin_revoke_person_access','admin_renew_person_eligibility',
     'admin_set_organisation_approval','admin_organisation_approval_history_page',
     'respond_support_request',
     'has_workspace_access','list_workspaces','list_workspaces_page'
   )
   AND NOT (p.prosrc ILIKE ANY (ARRAY[
     '%require_approved_org%', '%studio_author%',
     '%lock_student_lab%', '%lock_lesson_revision_author%', '%lock_quiz_revision_author%',
     '%lock_lab_revision_author%', '%lock_completion_author%', '%lock_completion_student%',
     '%lock_completion_staff%', '%lock_cohort_author%', '%lock_cohort_student%',
     '%lock_completion_assignment_author%', '%lock_cohort_invitee%',
     '%lock_student_lab_history%'
   ]))),0::bigint,
 'every gateway-executable tenant command has a direct or shared approval gate; admin and rate-budget exemptions are explicit');

SELECT * FROM finish();
ROLLBACK;
