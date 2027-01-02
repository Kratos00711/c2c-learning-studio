BEGIN;
SELECT plan(22);
\set org '65000000-0000-4000-8000-000000000001'
\set other_org '65000000-0000-4000-8000-000000000002'
\set course '65000000-0000-4000-8000-000000000003'
\set author '65000000-0000-4000-8000-000000000011'
\set learner '65000000-0000-4000-8000-000000000012'
\set other_learner '65000000-0000-4000-8000-000000000013'
\set other_subject '65000000-0000-4000-8000-000000000023'
\set request '65000000-0000-4000-8000-000000000061'
INSERT INTO venture_data.organizations(org_id) VALUES(:'org'),(:'other_org');
INSERT INTO venture_data.people(person_id,auth_subject,eligible_until) VALUES
 (:'author',:'author',now()+interval '1 day'),(:'learner',:'learner',now()+interval '1 day'),
 (:'other_learner',:'other_subject',now()+interval '1 day');
INSERT INTO venture_data.org_members(org_id,person_id,can_author) VALUES(:'org',:'author',true);
INSERT INTO venture_data.courses(org_id,course_id,title) VALUES(:'org',:'course','Quiz family policy');
INSERT INTO venture_data.course_staff(org_id,course_id,person_id) VALUES(:'org',:'course',:'author');
INSERT INTO venture_data.enrollments(org_id,course_id,person_id) VALUES(:'org',:'course',:'learner'),(:'org',:'course',:'other_learner');
INSERT INTO venture_data.quizzes VALUES(:'org',:'course','65000000-0000-4000-8000-000000000031',true);
INSERT INTO venture_data.questions VALUES(:'org','65000000-0000-4000-8000-000000000031','65000000-0000-4000-8000-000000000041','Original question');
INSERT INTO venture_data.options VALUES
 (:'org','65000000-0000-4000-8000-000000000031','65000000-0000-4000-8000-000000000041','65000000-0000-4000-8000-000000000051','A'),
 (:'org','65000000-0000-4000-8000-000000000031','65000000-0000-4000-8000-000000000041','65000000-0000-4000-8000-000000000052','B');
INSERT INTO venture_secret.answer_keys VALUES(:'org','65000000-0000-4000-8000-000000000031','65000000-0000-4000-8000-000000000041','65000000-0000-4000-8000-000000000051');
INSERT INTO venture_data.studio_quizzes VALUES(:'org','65000000-0000-4000-8000-000000000031','65000000-0000-4000-8000-000000000041','Original quiz');
SELECT ok(NOT has_table_privilege('venture_gateway','venture_data.quiz_attempt_policies','SELECT'),'gateway has no direct access to family policies');
SELECT ok(NOT has_function_privilege('anon','venture_cmd.save_quiz_attempt_policy(uuid,uuid,uuid,int)','EXECUTE'),'anonymous clients cannot set quiz policies');
SET LOCAL ROLE venture_gateway;
SELECT is(venture_cmd.quiz_attempt_policy_state(:'author',:'org','65000000-0000-4000-8000-000000000031')->'maxAttempts','null'::jsonb,'unset policy preserves one-per-edition behavior');
SELECT throws_ok(format('SELECT venture_cmd.quiz_attempt_policy_state(%L,%L,%L)',:'learner',:'org','65000000-0000-4000-8000-000000000031'),'42501','not permitted','learner cannot read staff policy controls');
SELECT throws_ok(format('SELECT venture_cmd.save_quiz_attempt_policy(%L,%L,%L,21)',:'author',:'org','65000000-0000-4000-8000-000000000031'),'22023','invalid quiz attempt limit','policy maximum is bounded');
SELECT is(venture_cmd.save_quiz_attempt_policy(:'author',:'org','65000000-0000-4000-8000-000000000031',1)->>'maxAttempts','1','author sets family-wide one attempt');
SELECT is((venture_cmd.quiz_attempt_policy_state(:'author',:'org','65000000-0000-4000-8000-000000000031')->>'maxAttempts')::int,1,'policy state reads the configured cap');
SELECT venture_cmd.start_studio_quiz(:'learner',:'org','65000000-0000-4000-8000-000000000031')->>'attemptId' AS root_attempt \gset
SELECT is(venture_cmd.start_studio_quiz(:'learner',:'org','65000000-0000-4000-8000-000000000031')->>'attemptId',:'root_attempt','same edition retry returns existing attempt at cap');
SELECT venture_cmd.save_quiz_revision_draft(:'author',:'org','65000000-0000-4000-8000-000000000031',0,'Edition two','Updated prompt',ARRAY['New A','New B'],1) AS draft_version \gset
SELECT venture_cmd.publish_quiz_revision(:'author',:'org','65000000-0000-4000-8000-000000000031',:'draft_version'::int,:'request') AS publication \gset
SELECT throws_ok(format('SELECT venture_cmd.start_studio_quiz(%L,%L,%L)',:'learner',:'org',(:'publication'::jsonb->>'quizId')),'P6401','quiz family attempt limit reached','another edition cannot exceed the family cap');
RESET ROLE;
SELECT is((SELECT count(*)::int FROM venture_data.attempts WHERE org_id=:'org' AND person_id=:'learner' AND workflow_attempt),1,'blocked start creates no second attempt');
SET LOCAL ROLE venture_gateway;
SELECT is((venture_cmd.student_quiz_page(:'learner',:'org',NULL)->'quizzes'->0->>'maxAttempts')::int,1,'learner page exposes the configured cap');
SELECT is((venture_cmd.student_quiz_page(:'learner',:'org',NULL)->'quizzes'->0->>'attemptsUsed')::int,1,'learner page counts family attempts');
SELECT is((venture_cmd.student_quiz_page(:'learner',:'org',NULL)->'quizzes'->0->>'attemptsRemaining')::int,0,'learner page reports exhausted quota');
SELECT is(venture_cmd.save_quiz_attempt_policy(:'author',:'org','65000000-0000-4000-8000-000000000031',NULL)->'maxAttempts','null'::jsonb,'author can restore legacy policy');
SELECT ok((venture_cmd.start_studio_quiz(:'learner',:'org',(:'publication'::jsonb->>'quizId')::uuid)->>'attemptId') IS NOT NULL,'legacy mode allows one attempt in another edition');
SELECT ok((venture_cmd.student_quiz_page(:'learner',:'org',NULL)->'quizzes'->0->>'maxAttempts') IS NULL,'legacy student metadata has no family cap');
SELECT throws_ok(format('SELECT venture_cmd.quiz_attempt_policy_state(%L,%L,%L)',:'author',:'other_org','65000000-0000-4000-8000-000000000031'),'42501','not permitted','policy state is tenant isolated');
SELECT throws_ok(format('SELECT venture_cmd.save_quiz_attempt_policy(%L,%L,%L,2)',:'learner',:'org','65000000-0000-4000-8000-000000000031'),'42501','not permitted','non-author cannot change policy');
SELECT is(venture_cmd.save_quiz_attempt_policy(:'author',:'org','65000000-0000-4000-8000-000000000031',2)->>'maxAttempts','2','author can set a larger finite family cap');
SELECT ok((venture_cmd.start_studio_quiz(:'other_subject',:'org','65000000-0000-4000-8000-000000000031')->>'attemptId') IS NOT NULL,'another learner has an independent family quota');
SELECT ok((venture_cmd.start_studio_quiz(:'other_subject',:'org',(:'publication'::jsonb->>'quizId')::uuid)->>'attemptId') IS NOT NULL,'cap two permits attempts in two editions');
SELECT is((SELECT max((item->>'attemptsUsed')::int) FROM jsonb_array_elements(venture_cmd.student_quiz_page(:'other_subject',:'org',NULL)->'quizzes') item),2,'student page sums attempts over all editions');
RESET ROLE;
SELECT * FROM finish();
ROLLBACK;
