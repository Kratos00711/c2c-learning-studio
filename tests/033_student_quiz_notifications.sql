BEGIN;
SELECT plan(25);
\set org '94000000-0000-4000-8000-000000000001'
\set other '94000000-0000-4000-8000-000000000002'
\set course '94000000-0000-4000-8000-000000000003'
\set author '94000000-0000-4000-8000-000000000011'
\set learner '94000000-0000-4000-8000-000000000012'
\set learner2 '94000000-0000-4000-8000-000000000013'
INSERT INTO venture_data.organizations(org_id) VALUES(:'org'),(:'other');
INSERT INTO venture_data.people(person_id,auth_subject,eligible_until) VALUES
 (:'author',:'author',now()+interval '1 day'),(:'learner',:'learner',now()+interval '1 day'),(:'learner2',:'learner2',now()+interval '1 day');
INSERT INTO venture_data.org_members(org_id,person_id,can_author) VALUES(:'org',:'author',true);
INSERT INTO venture_data.courses(org_id,course_id,title) VALUES(:'org',:'course','Quiz notification course');
INSERT INTO venture_data.course_staff(org_id,course_id,person_id,can_grade) VALUES(:'org',:'course',:'author',true);
INSERT INTO venture_data.enrollments(org_id,course_id,person_id) VALUES(:'org',:'course',:'learner'),(:'org',:'course',:'learner2'),(:'org',:'course',:'author');

SET LOCAL ROLE venture_gateway;
SELECT venture_cmd.create_studio_quiz(:'author',:'org',:'course','Released quiz','Prompt',ARRAY['A','B'],0) AS quiz \gset
RESET ROLE;
SELECT correct_option_id AS answer FROM venture_secret.answer_keys WHERE org_id=:'org' AND quiz_id=:'quiz' \gset
SET LOCAL ROLE venture_gateway;
SELECT venture_cmd.start_studio_quiz(:'learner',:'org',:'quiz')->>'attemptId' AS attempt \gset
SELECT venture_cmd.submit_answer(:'learner',:'org',:'attempt',:'answer');
SELECT venture_cmd.release_quiz_grade(:'author',:'org',:'attempt');

SELECT is(jsonb_array_length(venture_cmd.student_notifications_page(:'learner',:'org',NULL,NULL,NULL)->'notifications'),1,'one released quiz creates one notification');
SELECT is(venture_cmd.student_notifications_page(:'learner',:'org',NULL,NULL,NULL)->'notifications'->0->>'id',:'attempt','notification identifies the learner attempt');
SELECT is(venture_cmd.student_notifications_page(:'learner',:'org',NULL,NULL,NULL)->'notifications'->0->>'type','quiz_grade_released','released quiz notification has its own event type');
SELECT is(venture_cmd.student_notifications_page(:'learner',:'org',NULL,NULL,NULL)->'notifications'->0->>'quizTitle','Released quiz','notification shows the quiz title');
SELECT is(venture_cmd.student_notifications_page(:'learner',:'org',NULL,NULL,NULL)->'notifications'->0->>'courseTitle','Quiz notification course','notification shows the course title');
SELECT ok(NOT((venture_cmd.student_notifications_page(:'learner',:'org',NULL,NULL,NULL)->'notifications'->0)?|ARRAY['score','feedback','reason','optionId','correctOptionId','studentId']),'notification does not expose score, answers, or private reviewer data');
SELECT is(venture_cmd.student_notifications_page(:'learner',:'org',NULL,NULL,NULL)->'unreadCount','1','released quiz starts unread');
SELECT is(venture_cmd.student_notifications_page(:'learner',:'org',NULL,NULL,NULL)->'notifications'->0->>'read','false','new quiz notification is unread');
SELECT lives_ok(format('SELECT venture_cmd.student_notifications_page(%L,%L,%L,%L,%L)',:'learner',:'org',(venture_cmd.student_notifications_page(:'learner',:'org',NULL,NULL,NULL)->'notifications'->0->>'occurredAt')::timestamptz,:'attempt','quiz_grade_released'),'quiz notification cursor is accepted');
SELECT is(jsonb_array_length(venture_cmd.student_notifications_page(:'learner',:'org',(venture_cmd.student_notifications_page(:'learner',:'org',NULL,NULL,NULL)->'notifications'->0->>'occurredAt')::timestamptz,:'attempt','quiz_grade_released')->'notifications'),0,'exclusive quiz cursor does not repeat the event');
SELECT is(venture_cmd.student_notifications_page(:'learner2',:'org',NULL,NULL,NULL)->'unreadCount','0','another enrolled learner cannot see this quiz notification');
SELECT throws_ok(format('SELECT venture_cmd.student_notifications_page(%L,%L,NULL,NULL,NULL)',:'learner',:'other'),'42501',NULL,'another organisation is denied');
SELECT lives_ok(format('SELECT venture_cmd.mark_student_notifications_read(%L,%L)',:'learner',:'org'),'learner can mark quiz notification read');
SELECT is(venture_cmd.student_notifications_page(:'learner',:'org',NULL,NULL,NULL)->'unreadCount','0','read watermark covers quiz notification');
SELECT is(venture_cmd.student_notifications_page(:'learner',:'org',NULL,NULL,NULL)->'notifications'->0->>'read','true','quiz notification shows read after mark-read');
RESET ROLE;
SELECT ok(NOT has_table_privilege('venture_gateway','venture_data.quiz_grade_releases','SELECT'),'gateway has no direct quiz-release read');
SELECT ok(NOT has_table_privilege('venture_gateway','venture_data.attempts','SELECT'),'gateway has no direct attempt read');
SELECT ok(NOT has_column_privilege('venture_lab_student','venture_secret.graded_answers','score','SELECT'),'notification owner cannot read the released score');
SELECT ok(NOT has_column_privilege('venture_lab_student','venture_secret.graded_answers','option_id','SELECT'),'notification owner cannot read the submitted option');
SELECT ok(NOT has_function_privilege('authenticated','venture_cmd.student_notifications_page(uuid,uuid,timestamptz,uuid,text)','EXECUTE'),'authenticated SQL cannot call the notification function');
SELECT ok(has_function_privilege('venture_gateway','venture_cmd.student_notifications_page(uuid,uuid,timestamptz,uuid,text)','EXECUTE'),'server gateway can call the scoped notification function');
SELECT is(obj_description(to_regprocedure('venture_cmd.student_notifications_page(uuid,uuid,timestamptz,uuid,text)'),'pg_proc'),'venture synthetic student quiz grade notifications 20270101090000','function records the quiz-notification migration marker');
SELECT ok((SELECT relforcerowsecurity FROM pg_class WHERE oid='venture_data.quiz_grade_releases'::regclass),'quiz release table still forces RLS');
SELECT ok(NOT has_column_privilege('venture_lab_student','venture_data.attempts','deadline','SELECT'),'notification owner cannot read attempt timing data');
UPDATE venture_data.enrollments SET active=false WHERE org_id=:'org' AND course_id=:'course' AND person_id=:'learner';
SET LOCAL ROLE venture_gateway;
SELECT throws_ok(format('SELECT venture_cmd.student_notifications_page(%L,%L,NULL,NULL,NULL)',:'learner',:'org'),'42501',NULL,'revoked enrollment hides previous quiz notifications');
SELECT * FROM finish();
ROLLBACK;
