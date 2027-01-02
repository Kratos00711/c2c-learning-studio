BEGIN;
SELECT plan(9);
INSERT INTO venture_data.organizations(org_id) VALUES('93000000-0000-4000-8000-000000000001'),('93000000-0000-4000-8000-000000000002');
INSERT INTO venture_data.people(person_id,auth_subject,eligible_until) VALUES
 ('93000000-0000-4000-8000-000000000011','93000000-0000-4000-8000-000000000021',clock_timestamp()+interval '1 day'),
 ('93000000-0000-4000-8000-000000000012','93000000-0000-4000-8000-000000000022',clock_timestamp()+interval '1 day');
INSERT INTO venture_data.courses(org_id,course_id,title) VALUES('93000000-0000-4000-8000-000000000001','93000000-0000-4000-8000-000000000031','Continue course');
INSERT INTO venture_data.enrollments(org_id,course_id,person_id) VALUES('93000000-0000-4000-8000-000000000001','93000000-0000-4000-8000-000000000031','93000000-0000-4000-8000-000000000011');
INSERT INTO venture_data.course_lessons(org_id,course_id,lesson_id,title,content)
 SELECT '93000000-0000-4000-8000-000000000001','93000000-0000-4000-8000-000000000031',('93000000-0000-4001-8000-'||lpad(n::text,12,'0'))::uuid,'Continue lesson '||n,'Synthetic lesson body'
 FROM generate_series(1,27) n;
INSERT INTO venture_data.lesson_progress(org_id,course_id,lesson_id,person_id)
 SELECT '93000000-0000-4000-8000-000000000001','93000000-0000-4000-8000-000000000031',('93000000-0000-4001-8000-'||lpad(n::text,12,'0'))::uuid,'93000000-0000-4000-8000-000000000011'
 FROM generate_series(1,25) n;

SELECT ok(has_function_privilege('venture_gateway','venture_cmd.student_dashboard_lesson_page(uuid,uuid,uuid,uuid)','EXECUTE'),'restricted gateway can execute paged dashboard read');
SELECT ok(NOT has_function_privilege('anon','venture_cmd.student_dashboard_lesson_page(uuid,uuid,uuid,uuid)','EXECUTE'),'anonymous role cannot execute paged dashboard read');
SET LOCAL ROLE venture_gateway;
SELECT is(jsonb_array_length(venture_cmd.student_dashboard_lesson_page('93000000-0000-4000-8000-000000000021','93000000-0000-4000-8000-000000000001',NULL,NULL)->'lessons'),25,'dashboard lesson items remain bounded to the first page');
SELECT is((SELECT count(*) FROM jsonb_array_elements(venture_cmd.student_dashboard_lesson_page('93000000-0000-4000-8000-000000000021','93000000-0000-4000-8000-000000000001',NULL,NULL)->'lessons') item WHERE item->>'completed'='true'),25::bigint,'the whole first dashboard page can be complete');
SELECT is(venture_cmd.student_dashboard_lesson_page('93000000-0000-4000-8000-000000000021','93000000-0000-4000-8000-000000000001',NULL,NULL)->'nextUnfinished'->>'lessonId','93000000-0000-4001-8000-000000000026','continue target skips completed first page');
SELECT is(venture_cmd.student_dashboard_lesson_page('93000000-0000-4000-8000-000000000021','93000000-0000-4000-8000-000000000001',NULL,NULL)->'nextUnfinished'->>'courseId','93000000-0000-4000-8000-000000000031','continue target carries its enrolled course');
SELECT is(jsonb_array_length(venture_cmd.student_dashboard_lesson_page('93000000-0000-4000-8000-000000000021','93000000-0000-4000-8000-000000000001','93000000-0000-4000-8000-000000000031','93000000-0000-4001-8000-000000000025')->'lessons'),2,'lesson continuation remains cursor scoped');
SELECT is(venture_cmd.student_dashboard_lesson_page('93000000-0000-4000-8000-000000000022','93000000-0000-4000-8000-000000000001',NULL,NULL)->'nextUnfinished','null'::jsonb,'another learner receives no continue target');
RESET ROLE;
INSERT INTO venture_data.lesson_progress(org_id,course_id,lesson_id,person_id)
 SELECT '93000000-0000-4000-8000-000000000001','93000000-0000-4000-8000-000000000031',('93000000-0000-4001-8000-'||lpad(n::text,12,'0'))::uuid,'93000000-0000-4000-8000-000000000011'
 FROM generate_series(26,27) n;
SET LOCAL ROLE venture_gateway;
SELECT is(venture_cmd.student_dashboard_lesson_page('93000000-0000-4000-8000-000000000021','93000000-0000-4000-8000-000000000001',NULL,NULL)->'nextUnfinished','null'::jsonb,'continue target is null when all lessons are self-marked complete');
RESET ROLE;
SELECT * FROM finish();
ROLLBACK;
