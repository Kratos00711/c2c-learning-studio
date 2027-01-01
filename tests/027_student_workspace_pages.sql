BEGIN;
SELECT plan(24);
INSERT INTO venture_data.organizations(org_id) VALUES('82000000-0000-4000-8000-000000000001'),('82000000-0000-4000-8000-000000000002');
INSERT INTO venture_data.people(person_id,auth_subject,eligible_until) VALUES
 ('82000000-0000-4000-8000-000000000011','82000000-0000-4000-8000-000000000021',now()+interval '1 day'),
 ('82000000-0000-4000-8000-000000000012','82000000-0000-4000-8000-000000000022',now()+interval '1 day'),
 ('82000000-0000-4000-8000-000000000013','82000000-0000-4000-8000-000000000023',now()+interval '1 day');
INSERT INTO venture_data.org_members(org_id,person_id,can_author) VALUES
 ('82000000-0000-4000-8000-000000000001','82000000-0000-4000-8000-000000000011',true),
 ('82000000-0000-4000-8000-000000000001','82000000-0000-4000-8000-000000000012',false);
INSERT INTO venture_data.courses(org_id,course_id,title) VALUES('82000000-0000-4000-8000-000000000001','82000000-0000-4000-8000-000000000031','Paged course');
INSERT INTO venture_data.course_staff(org_id,course_id,person_id) VALUES('82000000-0000-4000-8000-000000000001','82000000-0000-4000-8000-000000000031','82000000-0000-4000-8000-000000000011');
INSERT INTO venture_data.enrollments(org_id,course_id,person_id) VALUES
 ('82000000-0000-4000-8000-000000000001','82000000-0000-4000-8000-000000000031','82000000-0000-4000-8000-000000000012');
INSERT INTO venture_data.course_lessons(org_id,course_id,lesson_id,title,content)
SELECT '82000000-0000-4000-8000-000000000001','82000000-0000-4000-8000-000000000031',('82000000-0000-4001-8000-'||lpad(n::text,12,'0'))::uuid,'Lesson '||n,'Lesson body' FROM generate_series(1,27)n;
INSERT INTO venture_data.quizzes(org_id,course_id,quiz_id,published)
SELECT '82000000-0000-4000-8000-000000000001','82000000-0000-4000-8000-000000000031',('82000000-0000-4002-8000-'||lpad(n::text,12,'0'))::uuid,true FROM generate_series(1,27)n;
INSERT INTO venture_data.questions(org_id,quiz_id,question_id,prompt)
SELECT '82000000-0000-4000-8000-000000000001',('82000000-0000-4002-8000-'||lpad(n::text,12,'0'))::uuid,('82000000-0000-4003-8000-'||lpad(n::text,12,'0'))::uuid,'Prompt' FROM generate_series(1,27)n;
INSERT INTO venture_data.studio_quizzes(org_id,quiz_id,question_id,title)
SELECT '82000000-0000-4000-8000-000000000001',('82000000-0000-4002-8000-'||lpad(n::text,12,'0'))::uuid,('82000000-0000-4003-8000-'||lpad(n::text,12,'0'))::uuid,'Quiz '||n FROM generate_series(1,27)n;
INSERT INTO venture_data.text_labs(org_id,course_id,lab_id,title,instructions)
SELECT '82000000-0000-4000-8000-000000000001','82000000-0000-4000-8000-000000000031',('82000000-0000-4004-8000-'||lpad(n::text,12,'0'))::uuid,'Lab '||n,'Instructions' FROM generate_series(1,27)n;
INSERT INTO venture_data.text_lab_submissions(org_id,course_id,lab_id,person_id,content)
SELECT '82000000-0000-4000-8000-000000000001','82000000-0000-4000-8000-000000000031',('82000000-0000-4004-8000-'||lpad(n::text,12,'0'))::uuid,'82000000-0000-4000-8000-000000000012','Source' FROM generate_series(1,27)n;
INSERT INTO venture_data.lab_reviews(org_id,submission_id,reviewer,score,feedback)
SELECT s.org_id,s.submission_id,'82000000-0000-4000-8000-000000000011',80,'Feedback' FROM venture_data.text_lab_submissions s WHERE s.org_id='82000000-0000-4000-8000-000000000001';
INSERT INTO venture_data.lab_grade_releases(org_id,submission_id,released_by)
SELECT s.org_id,s.submission_id,'82000000-0000-4000-8000-000000000011' FROM venture_data.text_lab_submissions s
WHERE s.org_id='82000000-0000-4000-8000-000000000001' AND s.lab_id<>'82000000-0000-4004-8000-000000000027';

SET LOCAL ROLE venture_gateway;
SELECT is(jsonb_array_length(venture_cmd.student_dashboard_lesson_page('82000000-0000-4000-8000-000000000022','82000000-0000-4000-8000-000000000001',NULL,NULL)->'lessons'),25,'dashboard lesson first page is bounded');
SELECT is(venture_cmd.student_dashboard_lesson_page('82000000-0000-4000-8000-000000000022','82000000-0000-4000-8000-000000000001',NULL,NULL)->'nextAfter','{"courseId":"82000000-0000-4000-8000-000000000031","lessonId":"82000000-0000-4001-8000-000000000025"}'::jsonb,'lesson cursor carries course and lesson keys');
SELECT is(jsonb_array_length(venture_cmd.student_dashboard_lesson_page('82000000-0000-4000-8000-000000000022','82000000-0000-4000-8000-000000000001','82000000-0000-4000-8000-000000000031','82000000-0000-4001-8000-000000000025')->'lessons'),2,'dashboard lesson continuation reaches final pair');
SELECT is(jsonb_array_length(venture_cmd.student_quiz_page('82000000-0000-4000-8000-000000000022','82000000-0000-4000-8000-000000000001',NULL)->'quizzes'),25,'quiz page is bounded');
SELECT is(venture_cmd.student_quiz_page('82000000-0000-4000-8000-000000000022','82000000-0000-4000-8000-000000000001',NULL)->>'nextAfter','82000000-0000-4002-8000-000000000025','quiz cursor is last visible id');
SELECT is(jsonb_array_length(venture_cmd.student_quiz_page('82000000-0000-4000-8000-000000000022','82000000-0000-4000-8000-000000000001','82000000-0000-4002-8000-000000000025')->'quizzes'),2,'quiz continuation returns two remaining items');
SELECT is(venture_cmd.student_quiz_page('82000000-0000-4000-8000-000000000022','82000000-0000-4000-8000-000000000001',NULL)->'quizzes'->0->>'status','not_started','quiz status uses server-side attempt state');
SELECT ok(NOT((venture_cmd.student_quiz_page('82000000-0000-4000-8000-000000000022','82000000-0000-4000-8000-000000000001',NULL)->'quizzes'->0)?|ARRAY['answer','correctIndex','score','optionId']),'quiz pages never expose answers or unreleased scores');
SELECT is(venture_cmd.student_quiz_page('82000000-0000-4000-8000-000000000022','82000000-0000-4000-8000-000000000001','82000000-0000-4002-8000-000000000027')->>'nextAfter',NULL::text,'final quiz page has no cursor');
SELECT is(jsonb_array_length(venture_cmd.student_lab_page('82000000-0000-4000-8000-000000000022','82000000-0000-4000-8000-000000000001',NULL)->'labs'),25,'lab page is bounded');
SELECT is(venture_cmd.student_lab_page('82000000-0000-4000-8000-000000000022','82000000-0000-4000-8000-000000000001',NULL)->>'nextAfter','82000000-0000-4004-8000-000000000025','lab cursor is last visible id');
SELECT is(jsonb_array_length(venture_cmd.student_lab_page('82000000-0000-4000-8000-000000000022','82000000-0000-4000-8000-000000000001','82000000-0000-4004-8000-000000000025')->'labs'),2,'lab continuation returns remaining items');
SELECT is(venture_cmd.student_lab_page('82000000-0000-4000-8000-000000000022','82000000-0000-4000-8000-000000000001','82000000-0000-4004-8000-000000000001')->'labs'->0->>'submitted','true','lab page returns current submission state');
SELECT is(jsonb_array_length(venture_cmd.student_lab_grade_page('82000000-0000-4000-8000-000000000022','82000000-0000-4000-8000-000000000001',NULL)->'grades'),25,'released lab grade page is bounded');
SELECT is(venture_cmd.student_lab_grade_page('82000000-0000-4000-8000-000000000022','82000000-0000-4000-8000-000000000001',NULL)->>'nextAfter','82000000-0000-4004-8000-000000000025','released grade cursor is last visible id');
SELECT is(jsonb_array_length(venture_cmd.student_lab_grade_page('82000000-0000-4000-8000-000000000022','82000000-0000-4000-8000-000000000001','82000000-0000-4004-8000-000000000025')->'grades'),1,'final release page excludes unreleased work');
SELECT is(venture_cmd.student_lab_grade_page('82000000-0000-4000-8000-000000000022','82000000-0000-4000-8000-000000000001','82000000-0000-4004-8000-000000000026')->>'nextAfter',NULL::text,'last released grade page has no cursor');
SELECT is(venture_cmd.student_lab_grade_page('82000000-0000-4000-8000-000000000012','82000000-0000-4000-8000-000000000001',NULL)->'grades','[]'::jsonb,'another learner cannot see this students grades');
SELECT is(venture_cmd.student_lab_page('82000000-0000-4000-8000-000000000022','82000000-0000-4000-8000-000000000002',NULL)->'labs','[]'::jsonb,'lab page is tenant isolated');
SELECT throws_ok($$SELECT venture_cmd.student_dashboard_lesson_page('82000000-0000-4000-8000-000000000022','82000000-0000-4000-8000-000000000001',NULL,'82000000-0000-4001-8000-000000000001')$$,'22023',NULL,'lesson cursor keys must be supplied together');
SELECT is(has_function_privilege('anon','venture_cmd.student_quiz_page(uuid,uuid,uuid)','EXECUTE'),false,'anon cannot call quiz pages directly');
SELECT is(has_function_privilege('authenticated','venture_cmd.student_lab_page(uuid,uuid,uuid)','EXECUTE'),false,'authenticated role cannot call lab pages directly');
SELECT is(has_function_privilege('venture_gateway','venture_cmd.student_lab_grade_page(uuid,uuid,uuid)','EXECUTE'),true,'gateway can call restricted released grade page');
SELECT is(has_table_privilege('venture_gateway',(SELECT c.oid FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='venture_data' AND c.relname='text_labs'),'SELECT'),false,'gateway cannot read raw lab rows');
RESET ROLE;
SELECT * FROM finish();
ROLLBACK;
