BEGIN;
SELECT plan(51);
\set org '69000000-0000-4000-8000-000000000001'
\set other '69000000-0000-4000-8000-000000000002'
\set course '69000000-0000-4000-8000-000000000003'
\set author '69000000-0000-4000-8000-000000000011'
\set learner '69000000-0000-4000-8000-000000000012'
\set reviewer '69000000-0000-4000-8000-000000000013'
\set learner2 '69000000-0000-4000-8000-000000000014'
INSERT INTO venture_data.organizations(org_id) VALUES (:'org'),(:'other');
INSERT INTO venture_data.people(person_id,auth_subject,eligible_until) VALUES (:'author',:'author',now()+interval '1 day'),(:'learner',:'learner',now()+interval '1 day'),(:'reviewer',:'reviewer',now()+interval '1 day'),(:'learner2',:'learner2',now()+interval '1 day');
INSERT INTO venture_data.org_members(org_id,person_id,can_author) VALUES (:'org',:'author',true),(:'org',:'reviewer',true);
INSERT INTO venture_data.courses(org_id,course_id,title) VALUES (:'org',:'course','Private completion tests');
INSERT INTO venture_data.course_staff(org_id,course_id,person_id,can_grade) VALUES (:'org',:'course',:'author',true),(:'org',:'course',:'reviewer',true);
INSERT INTO venture_data.enrollments(org_id,course_id,person_id) VALUES (:'org',:'course',:'learner'),(:'org',:'course',:'learner2');
SELECT venture_cmd.create_studio_quiz(:'author',:'org',:'course','Required quiz','Prompt',ARRAY['A','B'],0) AS quiz \gset
SELECT venture_cmd.create_text_lab(:'author',:'org',:'course','Required lab','Instructions') AS lab \gset
SELECT jsonb_build_object('quizzes',jsonb_build_array(jsonb_build_object('assessmentId',:'quiz','minimumScore',100)),'labs',jsonb_build_array(jsonb_build_object('assessmentId',:'lab','minimumScore',60))) AS rules \gset
SELECT venture_cmd.publish_completion_policy(:'author',:'org',:'course',0,gen_random_uuid(),:'rules');
SET LOCAL ROLE venture_gateway;
SELECT is(venture_cmd.completion_status(:'learner',:'org',:'course',1)->'evaluation'->>'eligible','false','missing results do not satisfy completion');
SELECT is(venture_cmd.completion_status(:'learner',:'org',:'course',1)->'evaluation'->'quizzes'->0->>'status','not_submitted','missing exact quiz edition is identified');
SELECT is(venture_cmd.completion_status(:'learner',:'org',:'course',1)->'evaluation'->'labs'->0->>'status','not_submitted','missing exact lab edition is identified');
SELECT throws_ok(format('SELECT venture_cmd.issue_completion_record(%L,%L,%L,1)',:'learner',:'org',:'course'),'P6322','requirements not satisfied','missing results cannot issue a record');
SELECT throws_ok(format('SELECT venture_cmd.completion_status(%L,%L,%L,1)',:'learner',:'other',:'course'),'42501','not permitted','evaluation rejects another tenant');
SELECT throws_ok(format('SELECT venture_cmd.completion_status(%L,%L,%L,1)',:'author',:'org',:'course'),'42501','not permitted','staff cannot impersonate an enrolled learner');
RESET ROLE;
SELECT venture_cmd.save_quiz_revision_draft(:'author',:'org',:'quiz',0,'New edition','Changed prompt',ARRAY['A','B'],0);
SELECT venture_cmd.publish_quiz_revision(:'author',:'org',:'quiz',1,gen_random_uuid())->>'quizId' AS other_edition \gset
SELECT venture_cmd.start_studio_quiz(:'learner',:'org',:'other_edition')->>'attemptId' AS other_attempt \gset
SELECT correct_option_id AS other_option FROM venture_secret.answer_keys WHERE org_id=:'org' AND quiz_id=:'other_edition' \gset
SELECT venture_cmd.submit_answer(:'learner',:'org',:'other_attempt',:'other_option');
SELECT venture_cmd.release_quiz_grade(:'author',:'org',:'other_attempt');
SELECT is(venture_cmd.completion_status(:'learner',:'org',:'course',1)->'evaluation'->'quizzes'->0->>'status','not_submitted','released newer edition cannot satisfy pinned original quiz');
SELECT venture_cmd.start_studio_quiz(:'learner',:'org',:'quiz')->>'attemptId' AS attempt \gset
SELECT correct_option_id AS right_option FROM venture_secret.answer_keys WHERE org_id=:'org' AND quiz_id=:'quiz' \gset
SELECT venture_cmd.submit_answer(:'learner',:'org',:'attempt',:'right_option');
SELECT venture_cmd.submit_text_lab(:'learner',:'org',:'lab','Learner source') AS submission \gset
SELECT venture_cmd.review_text_lab(:'author',:'org',:'submission',80,'Private until release');
SET LOCAL ROLE venture_gateway;
SELECT venture_cmd.completion_status(:'learner',:'org',:'course',1) AS unreleased \gset
SELECT is(:'unreleased'::jsonb->'evaluation'->'quizzes'->0->>'status','awaiting_release','submitted but unreleased quiz stays pending');
SELECT is(:'unreleased'::jsonb->'evaluation'->'quizzes'->0->'score','null'::jsonb,'unreleased correct quiz score is not revealed');
SELECT is(:'unreleased'::jsonb->'evaluation'->'quizzes'->0->'evidenceId','null'::jsonb,'unreleased quiz grade evidence is not revealed');
SELECT is(:'unreleased'::jsonb->'evaluation'->'labs'->0->'score','null'::jsonb,'unreleased lab review score is not revealed');
SELECT throws_ok(format('SELECT venture_cmd.issue_completion_record(%L,%L,%L,1)',:'learner',:'org',:'course'),'P6322','requirements not satisfied','unreleased results cannot issue a record');
SELECT venture_cmd.release_quiz_grade(:'author',:'org',:'attempt');
SELECT venture_cmd.release_lab_grade(:'author',:'org',:'submission');
SELECT is(venture_cmd.completion_status(:'learner',:'org',:'course',1)->'evaluation'->>'eligible','true','released scores satisfy exact rules');
SELECT venture_cmd.issue_completion_record(:'learner',:'org',:'course',1) AS issued \gset
SELECT ok(:'issued'::jsonb->'record'->>'recordId' IS NOT NULL,'successful issuance returns a private record ID');
SELECT is(:'issued'::jsonb->'record'->'evidence'->'labs'->0->>'score','80','issued record snapshots released lab score');
SELECT is(:'issued'::jsonb->'record'->'evidence'->'quizzes'->0->>'evidenceId',:'attempt','record snapshots exact quiz grade evidence');
SELECT is(venture_cmd.issue_completion_record(:'learner',:'org',:'course',1)->'record',:'issued'::jsonb->'record','natural-key retry returns original immutable record');
SELECT is(venture_cmd.completion_record(:'learner2',:'org',:'course',1),NULL::jsonb,'another enrolled learner cannot read this record');
SELECT is(jsonb_array_length(venture_cmd.completion_record_history(:'learner2',:'org',:'course',NULL)->'records'),0,'record history is private to authenticated learner');
SELECT throws_ok(format('SELECT venture_cmd.completion_record(%L,%L,%L,1)',:'learner',:'other',:'course'),'42501','not permitted','historical record is tenant isolated');
SELECT gen_random_uuid() AS pending_correction \gset
SELECT venture_cmd.propose_lab_correction(:'author',:'org',:'submission',:'pending_correction',40,'Lower','Synthetic pending');
SELECT is(venture_cmd.completion_record(:'learner',:'org',:'course',1)->'evaluation'->>'eligible','true','pending correction does not change released satisfaction');
SELECT venture_cmd.reject_lab_correction(:'reviewer',:'org',:'submission',:'pending_correction','Synthetic rejection');
SELECT is(venture_cmd.completion_record(:'learner',:'org',:'course',1)->'evaluation'->>'eligible','true','rejected correction does not change satisfaction');
SELECT gen_random_uuid() AS approved_correction \gset
SELECT venture_cmd.propose_lab_correction(:'author',:'org',:'submission',:'approved_correction',40,'Lower','Synthetic approved');
SELECT venture_cmd.approve_lab_correction(:'reviewer',:'org',:'submission',:'approved_correction');
SELECT venture_cmd.completion_record(:'learner',:'org',:'course',1) AS corrected \gset
SELECT is(:'corrected'::jsonb->'evaluation'->>'eligible','false','approved downward correction invalidates current satisfaction');
SELECT is(:'corrected'::jsonb->'evaluation'->'labs'->0->>'correctionId',:'approved_correction','current evaluation identifies approved correction evidence');
SELECT is(:'corrected'::jsonb->'record',:'issued'::jsonb->'record','downward correction never rewrites issuance evidence');
SELECT is(venture_cmd.issue_completion_record(:'learner',:'org',:'course',1)->'record',:'issued'::jsonb->'record','retry after correction does not issue a replacement record');
SELECT gen_random_uuid() AS restored_correction \gset
SELECT venture_cmd.propose_lab_correction(:'author',:'org',:'submission',:'restored_correction',90,'Higher','Synthetic restored');
SELECT venture_cmd.approve_lab_correction(:'reviewer',:'org',:'submission',:'restored_correction');
SELECT is(venture_cmd.completion_record(:'learner',:'org',:'course',1)->'evaluation'->>'eligible','true','later approved upward correction restores live satisfaction');
SELECT venture_cmd.publish_completion_policy(:'author',:'org',:'course',1,gen_random_uuid(),jsonb_set(:'rules'::jsonb,'{labs,0,minimumScore}','95'));
SELECT throws_ok(format('SELECT venture_cmd.completion_status(%L,%L,%L,1)',:'learner',:'org',:'course'),'P6321','completion policy changed','evaluation refuses silently changed criteria');
SELECT is(venture_cmd.completion_status(:'learner',:'org',:'course',2)->'evaluation'->>'eligible','false','new threshold is evaluated explicitly');
SELECT is(venture_cmd.completion_record(:'learner',:'org',:'course',1)->>'isCurrentPolicy','false','old record is marked as an older policy');
SELECT throws_ok(format('SELECT venture_cmd.issue_completion_record(%L,%L,%L,1)',:'learner2',:'org',:'course'),'P6321','completion policy changed','new record cannot be issued against superseded rules');
SELECT is(venture_cmd.issue_completion_record(:'learner',:'org',:'course',1)->'record',:'issued'::jsonb->'record','already-issued old policy retries remain idempotent');
SELECT jsonb_build_object('quizzes','[]'::jsonb,'labs',jsonb_build_array(jsonb_build_object('assessmentId',:'lab','minimumScore',10))) AS lab_rules \gset
SELECT venture_cmd.publish_completion_policy(:'author',:'org',:'course',2,gen_random_uuid(),:'lab_rules');
SELECT venture_cmd.issue_completion_record(:'learner',:'org',:'course',3) AS third \gset
SELECT is((:'third'::jsonb->'record'->>'policyVersion')::int,3,'lab-only explicit policy can issue without lesson self-marking');
SELECT is(jsonb_array_length(venture_cmd.completion_record_history(:'learner',:'org',:'course',NULL)->'records'),2,'history retains distinct issued policy versions');
RESET ROLE;
SELECT set_config('test.completion_lab_rules',:'lab_rules',true);
DO $$ DECLARE n int; BEGIN FOR n IN 4..25 LOOP
 PERFORM venture_cmd.publish_completion_policy('69000000-0000-4000-8000-000000000011','69000000-0000-4000-8000-000000000001','69000000-0000-4000-8000-000000000003',n-1,gen_random_uuid(),current_setting('test.completion_lab_rules')::jsonb);
 PERFORM venture_cmd.issue_completion_record('69000000-0000-4000-8000-000000000012','69000000-0000-4000-8000-000000000001','69000000-0000-4000-8000-000000000003',n);
END LOOP; END $$;
SET LOCAL ROLE venture_gateway;
SELECT is(jsonb_array_length(venture_cmd.completion_record_history(:'learner',:'org',:'course',NULL)->'records'),20,'record history page is bounded');
SELECT is((venture_cmd.completion_record_history(:'learner',:'org',:'course',NULL)->>'nextBeforeVersion')::int,6,'record history returns stable exclusive cursor');
SELECT is(jsonb_array_length(venture_cmd.completion_record_history(:'learner',:'org',:'course',6)->'records'),4,'history reaches remaining records across unissued version gap');
SELECT throws_ok(format('SELECT venture_cmd.completion_record_history(%L,%L,%L,0)',:'learner',:'org',:'course'),'22023','invalid cursor','invalid history cursor rejected');
RESET ROLE;
UPDATE venture_data.enrollments SET active=false WHERE org_id=:'org' AND person_id=:'learner';
SET LOCAL ROLE venture_gateway;
SELECT throws_ok(format('SELECT venture_cmd.completion_record(%L,%L,%L,1)',:'learner',:'org',:'course'),'42501','not permitted','revoked enrollment hides previously issued record');
RESET ROLE;
UPDATE venture_data.enrollments SET active=true WHERE org_id=:'org';
SELECT ok(NOT has_function_privilege('anon','venture_cmd.completion_status(uuid,uuid,uuid,int)','EXECUTE'),'anonymous SQL evaluation denied');
SELECT ok(NOT has_function_privilege('authenticated','venture_cmd.issue_completion_record(uuid,uuid,uuid,int)','EXECUTE'),'authenticated SQL issuance denied');
SELECT ok(NOT has_function_privilege('venture_gateway','venture_cmd.evaluate_completion_evidence(uuid,uuid,uuid,int)','EXECUTE'),'internal evaluator cannot be called by gateway');
SELECT ok(NOT has_table_privilege('venture_gateway','venture_data.course_completion_records','SELECT'),'gateway cannot read private records directly');
SELECT ok(NOT has_column_privilege('venture_completion','venture_secret.graded_answers','option_id','SELECT'),'record owner cannot read chosen quiz options');
SELECT ok(NOT has_table_privilege('venture_completion','venture_secret.answer_keys','SELECT'),'record owner cannot read answer keys');
SELECT ok(NOT has_column_privilege('venture_completion','venture_data.text_lab_submissions','content','SELECT'),'record owner cannot read learner source');
SELECT ok(NOT has_table_privilege('venture_completion','venture_data.course_completion_records','UPDATE'),'record owner cannot overwrite issuance');
SELECT venture_cmd.publish_completion_policy(:'author',:'org',:'course',25,gen_random_uuid(),:'lab_rules');
CREATE FUNCTION pg_temp.fail_completion_issue_audit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'synthetic completion audit failure' USING ERRCODE='23514'; END $$;
CREATE TRIGGER synthetic_completion_audit_failure BEFORE INSERT ON venture_audit.completion_issue_events FOR EACH ROW EXECUTE FUNCTION pg_temp.fail_completion_issue_audit();
SET LOCAL ROLE venture_gateway;
SELECT throws_ok(format('SELECT venture_cmd.issue_completion_record(%L,%L,%L,26)',:'learner',:'org',:'course'),'23514','synthetic completion audit failure','audit failure aborts completion issuance');
RESET ROLE;
DROP TRIGGER synthetic_completion_audit_failure ON venture_audit.completion_issue_events;
SELECT is((SELECT count(*)::int FROM venture_data.course_completion_records WHERE org_id=:'org' AND policy_version=26),0,'failed audit leaves no completion record');
SELECT is((SELECT count(*)::int FROM venture_data.course_completion_records WHERE org_id=:'org'),24,'exactly one record per satisfied learner/policy');
SELECT is((SELECT count(*)::int FROM venture_audit.completion_issue_events WHERE org_id=:'org'),24,'one audit event per issuance');
SELECT * FROM finish();
ROLLBACK;
