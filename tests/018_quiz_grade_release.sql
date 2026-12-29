BEGIN;
SELECT plan(37);
\set org '68000000-0000-4000-8000-000000000001'
\set other '68000000-0000-4000-8000-000000000002'
\set course '68000000-0000-4000-8000-000000000003'
\set author '68000000-0000-4000-8000-000000000011'
\set learner '68000000-0000-4000-8000-000000000012'
\set learner2 '68000000-0000-4000-8000-000000000013'
INSERT INTO venture_data.organizations(org_id) VALUES (:'org'),(:'other');
INSERT INTO venture_data.people(person_id,auth_subject,eligible_until) VALUES (:'author',:'author',now()+interval '1 day'),(:'learner',:'learner',now()+interval '1 day'),(:'learner2',:'learner2',now()+interval '1 day');
INSERT INTO venture_data.org_members(org_id,person_id,can_author) VALUES (:'org',:'author',true);
INSERT INTO venture_data.courses(org_id,course_id,title) VALUES (:'org',:'course','Quiz release tests');
INSERT INTO venture_data.course_staff(org_id,course_id,person_id,can_grade) VALUES (:'org',:'course',:'author',true);
INSERT INTO venture_data.enrollments(org_id,course_id,person_id) VALUES (:'org',:'course',:'learner'),(:'org',:'course',:'learner2'),(:'org',:'course',:'author');
SELECT venture_cmd.create_studio_quiz(:'author',:'org',:'course','Release quiz','Prompt',ARRAY['A','B'],0) AS quiz \gset
SELECT correct_option_id AS right_option FROM venture_secret.answer_keys WHERE org_id=:'org' AND quiz_id=:'quiz' \gset
SELECT option_id AS wrong_option FROM venture_data.options WHERE org_id=:'org' AND quiz_id=:'quiz' AND option_id<>:'right_option' \gset
SELECT venture_cmd.start_studio_quiz(:'learner',:'org',:'quiz')->>'attemptId' AS attempt \gset
SELECT venture_cmd.start_studio_quiz(:'learner2',:'org',:'quiz')->>'attemptId' AS attempt2 \gset
SELECT venture_cmd.start_studio_quiz(:'author',:'org',:'quiz')->>'attemptId' AS own_attempt \gset
SELECT venture_cmd.submit_answer(:'learner',:'org',:'attempt',:'right_option');
SELECT venture_cmd.submit_answer(:'learner2',:'org',:'attempt2',:'wrong_option');
SET LOCAL ROLE venture_gateway;
SELECT is(jsonb_array_length(venture_cmd.student_quiz_grade_page(:'learner',:'org',:'course',NULL)->'grades'),0,'submitted quiz score remains private before release');
SELECT is(jsonb_array_length(venture_cmd.quiz_grade_review_page(:'author',:'org',:'course',NULL)->'attempts'),2,'reviewer sees only submitted grades and excludes own attempt');
SELECT throws_ok(format('SELECT venture_cmd.quiz_grade_review_page(%L,%L,%L,NULL)',:'learner',:'org',:'course'),'42501','not permitted','learner cannot read staff quiz grades');
SELECT throws_ok(format('SELECT venture_cmd.quiz_grade_review_page(%L,%L,%L,NULL)',:'author',:'other',:'course'),'42501','not permitted','review queue denies another tenant');
SELECT throws_ok(format('SELECT venture_cmd.release_quiz_grade(%L,%L,%L)',:'author',:'other',:'attempt'),'42501','not permitted','release denies another tenant');
SELECT throws_ok(format('SELECT venture_cmd.release_quiz_grade(%L,%L,%L)',:'learner',:'org',:'attempt'),'42501','not permitted','student cannot release own score');
SELECT throws_ok(format('SELECT venture_cmd.release_quiz_grade(%L,%L,%L)',:'author',:'org',:'own_attempt'),'42501','not permitted','staff cannot release own quiz score');
SELECT venture_cmd.release_quiz_grade(:'author',:'org',:'attempt') AS release \gset
SELECT is(:'release'::jsonb->>'attemptId',:'attempt','release identifies exact submitted attempt');
SELECT is(venture_cmd.release_quiz_grade(:'author',:'org',:'attempt'),:'release'::jsonb,'release retry returns the original timestamp');
SELECT is((venture_cmd.student_quiz_grade_page(:'learner',:'org',:'course',NULL)->'grades'->0->>'score')::int,100,'released correct answer becomes a percentage');
SELECT is(jsonb_array_length(venture_cmd.student_quiz_grade_page(:'learner2',:'org',:'course',NULL)->'grades'),0,'another student cannot see first learner grade');
SELECT throws_ok(format('SELECT venture_cmd.student_quiz_grade_page(%L,%L,%L,%L)',:'learner2',:'org',:'course',:'attempt'),'22023','invalid cursor','student cursor cannot reference another learner result');
SELECT venture_cmd.release_quiz_grade(:'author',:'org',:'attempt2');
SELECT is((venture_cmd.student_quiz_grade_page(:'learner2',:'org',:'course',NULL)->'grades'->0->>'score')::int,0,'released incorrect answer is zero percent');
SELECT ok(NOT (venture_cmd.student_quiz_grade_page(:'learner',:'org',:'course',NULL)->'grades'->0 ?| ARRAY['optionId','correct','correctOptionId','prompt','studentId']),'student grade projection excludes answers and other learners');
RESET ROLE;
SELECT is((SELECT count(*)::int FROM venture_audit.quiz_release_events WHERE org_id=:'org' AND attempt_id=:'attempt'),1,'duplicate release produces one audit event');
SELECT ok(NOT has_column_privilege('venture_quiz_results','venture_secret.graded_answers','option_id','SELECT'),'new owner cannot read selected option IDs');
SELECT ok(NOT has_table_privilege('venture_quiz_results','venture_secret.answer_keys','SELECT'),'new owner cannot read answer keys');
SELECT ok(NOT has_table_privilege('venture_gateway','venture_data.quiz_grade_releases','SELECT'),'gateway cannot read grade tables directly');
SELECT ok(NOT has_function_privilege('anon','venture_cmd.student_quiz_grade_page(uuid,uuid,uuid,uuid)','EXECUTE'),'anonymous SQL execution denied');
SELECT ok(NOT has_function_privilege('authenticated','venture_cmd.release_quiz_grade(uuid,uuid,uuid)','EXECUTE'),'authenticated SQL release denied');
UPDATE venture_data.course_staff SET can_grade=false WHERE org_id=:'org';
SET LOCAL ROLE venture_gateway;
SELECT throws_ok(format('SELECT venture_cmd.quiz_grade_review_page(%L,%L,%L,NULL)',:'author',:'org',:'course'),'42501','not permitted','revoked grading permission denies queue');
SELECT throws_ok(format('SELECT venture_cmd.release_quiz_grade(%L,%L,%L)',:'author',:'org',:'attempt'),'42501','not permitted','idempotent retry still requires live grading permission');
RESET ROLE;
UPDATE venture_data.course_staff SET can_grade=true WHERE org_id=:'org';
UPDATE venture_data.enrollments SET active=false WHERE org_id=:'org' AND person_id=:'learner';
SET LOCAL ROLE venture_gateway;
SELECT throws_ok(format('SELECT venture_cmd.student_quiz_grade_page(%L,%L,%L,NULL)',:'learner',:'org',:'course'),'42501','not permitted','enrollment revocation hides already released score');
RESET ROLE;
UPDATE venture_data.enrollments SET active=true WHERE org_id=:'org';
SELECT venture_cmd.create_studio_quiz(:'author',:'org',:'course','Pending quiz','Prompt',ARRAY['A','B'],0) AS pending_quiz \gset
SELECT venture_cmd.start_studio_quiz(:'learner',:'org',:'pending_quiz')->>'attemptId' AS pending_attempt \gset
SET LOCAL ROLE venture_gateway;
SELECT throws_ok(format('SELECT venture_cmd.release_quiz_grade(%L,%L,%L)',:'author',:'org',:'pending_attempt'),'55000','quiz not submitted','unsubmitted attempt cannot be released');
RESET ROLE;
DO $$ DECLARE n int; q uuid; a uuid; opt uuid; BEGIN FOR n IN 1..21 LOOP
 q:=venture_cmd.create_studio_quiz('68000000-0000-4000-8000-000000000011','68000000-0000-4000-8000-000000000001','68000000-0000-4000-8000-000000000003','Paged quiz '||n,'Prompt',ARRAY['A','B'],0);
 a:=(venture_cmd.start_studio_quiz('68000000-0000-4000-8000-000000000012','68000000-0000-4000-8000-000000000001',q)->>'attemptId')::uuid;
 SELECT correct_option_id INTO opt FROM venture_secret.answer_keys WHERE org_id='68000000-0000-4000-8000-000000000001' AND quiz_id=q;
 PERFORM venture_cmd.submit_answer('68000000-0000-4000-8000-000000000012','68000000-0000-4000-8000-000000000001',a,opt);
 PERFORM venture_cmd.release_quiz_grade('68000000-0000-4000-8000-000000000011','68000000-0000-4000-8000-000000000001',a);
END LOOP; END $$;
SET LOCAL ROLE venture_gateway;
SELECT venture_cmd.quiz_grade_review_page(:'author',:'org',:'course',NULL) AS queue \gset
SELECT is(jsonb_array_length(:'queue'::jsonb->'attempts'),20,'review page is bounded to twenty attempts');
SELECT is(jsonb_array_length(venture_cmd.quiz_grade_review_page(:'author',:'org',:'course',(:'queue'::jsonb->>'nextAfter')::uuid)->'attempts'),3,'review second page reaches all remaining attempts');
SELECT venture_cmd.student_quiz_grade_page(:'learner',:'org',:'course',NULL) AS grades \gset
SELECT is(jsonb_array_length(:'grades'::jsonb->'grades'),20,'student released-grade page is bounded');
SELECT is(jsonb_array_length(venture_cmd.student_quiz_grade_page(:'learner',:'org',:'course',(:'grades'::jsonb->>'nextAfter')::uuid)->'grades'),2,'student second page reaches remaining own grades');
SELECT throws_ok(format('SELECT venture_cmd.quiz_grade_review_page(%L,%L,%L,%L)',:'author',:'org',:'course',gen_random_uuid()),'22023','invalid cursor','review cursor must resolve inside course');
RESET ROLE;
SELECT ok(NOT has_table_privilege('venture_quiz_results','venture_data.quiz_grade_releases','UPDATE'),'release owner cannot modify released grades');
SELECT ok(NOT has_table_privilege('venture_quiz_results','venture_secret.graded_answers','UPDATE'),'release owner cannot change stored quiz scores');
SELECT ok(NOT (SELECT rolcanlogin OR rolbypassrls OR rolsuper FROM pg_roles WHERE rolname='venture_quiz_results'),'release owner is non-login and cannot bypass RLS');
SELECT ok((SELECT relforcerowsecurity FROM pg_class WHERE oid='venture_data.quiz_grade_releases'::regclass),'release table forces RLS');
SELECT ok((SELECT relforcerowsecurity FROM pg_class WHERE oid='venture_audit.quiz_release_events'::regclass),'audit table forces RLS');
SELECT correct_option_id AS pending_option FROM venture_secret.answer_keys WHERE org_id=:'org' AND quiz_id=:'pending_quiz' \gset
SELECT venture_cmd.submit_answer(:'learner',:'org',:'pending_attempt',:'pending_option');
CREATE FUNCTION pg_temp.fail_quiz_release_audit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'synthetic audit failure' USING ERRCODE='23514'; END $$;
CREATE TRIGGER synthetic_quiz_release_audit_failure BEFORE INSERT ON venture_audit.quiz_release_events FOR EACH ROW EXECUTE FUNCTION pg_temp.fail_quiz_release_audit();
SET LOCAL ROLE venture_gateway;
SELECT throws_ok(format('SELECT venture_cmd.release_quiz_grade(%L,%L,%L)',:'author',:'org',:'pending_attempt'),'23514','synthetic audit failure','audit failure aborts grade release');
RESET ROLE;
DROP TRIGGER synthetic_quiz_release_audit_failure ON venture_audit.quiz_release_events;
SELECT is((SELECT count(*)::int FROM venture_data.quiz_grade_releases WHERE org_id=:'org' AND attempt_id=:'pending_attempt'),0,'failed audit leaves no released score');
SELECT is((SELECT count(*)::int FROM venture_data.quiz_grade_releases WHERE org_id=:'org'),23,'all released rows retained exactly once');
SELECT * FROM finish();
ROLLBACK;
