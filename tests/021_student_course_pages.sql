BEGIN;
SELECT plan(26);
\set org '74000000-0000-4000-8000-000000000001'
\set other '74000000-0000-4000-8000-000000000002'
\set learner '74000000-0000-4000-8000-000000000011'
\set peer '74000000-0000-4000-8000-000000000012'
\set author '74000000-0000-4000-8000-000000000013'
INSERT INTO venture_data.organizations(org_id) VALUES(:'org'),(:'other');
INSERT INTO venture_data.people(person_id,auth_subject,eligible_until) VALUES(:'learner',:'learner',now()+interval '1 day'),(:'peer',:'peer',now()+interval '1 day'),(:'author',:'author',now()+interval '1 day');
INSERT INTO venture_data.courses(org_id,course_id,title) SELECT CASE WHEN n=121 THEN :'other'::uuid ELSE :'org'::uuid END,('74000000-0000-4001-8000-'||lpad(n::text,12,'0'))::uuid,'Course '||n FROM generate_series(1,123) n;
INSERT INTO venture_data.enrollments(org_id,course_id,person_id) SELECT org_id,course_id,CASE WHEN right(course_id::text,3)='123' THEN :'peer'::uuid ELSE :'learner'::uuid END FROM venture_data.courses WHERE course_id<>'74000000-0000-4001-8000-000000000122';
UPDATE venture_data.enrollments SET active=false WHERE course_id='74000000-0000-4001-8000-000000000120';
UPDATE venture_data.courses SET title='Late target course' WHERE course_id='74000000-0000-4001-8000-000000000118';
UPDATE venture_data.courses SET title='Literal %_ course' WHERE course_id='74000000-0000-4001-8000-000000000003';
UPDATE venture_data.courses SET title='Literal AA course' WHERE course_id='74000000-0000-4001-8000-000000000004';
UPDATE venture_data.courses SET title=NULL WHERE course_id='74000000-0000-4001-8000-000000000005';
UPDATE venture_data.courses SET title='Same title' WHERE course_id IN('74000000-0000-4001-8000-000000000006','74000000-0000-4001-8000-000000000007');
INSERT INTO venture_data.org_members(org_id,person_id,can_author) VALUES(:'org',:'author',true);
INSERT INTO venture_data.course_staff(org_id,course_id,person_id) VALUES(:'org','74000000-0000-4001-8000-000000000001',:'author');
SELECT venture_cmd.create_lesson(:'author',:'org','74000000-0000-4001-8000-000000000001','Lesson one','Content') AS lesson \gset
SELECT venture_cmd.complete_lesson_revision(:'learner',:'org',:'lesson',1);
SET LOCAL ROLE venture_gateway;
SELECT venture_cmd.student_course_progress_page(:'learner',:'org',NULL,'') AS first \gset
SELECT is(jsonb_array_length(:'first'::jsonb->'courses'),25,'first course page is bounded to 25');
SELECT is(:'first'::jsonb->>'nextAfter','74000000-0000-4001-8000-000000000025','cursor is last included course ID');
SELECT is((:'first'::jsonb->'courses'->0->>'lessonCount')::int,1,'page includes course lesson count');
SELECT is((:'first'::jsonb->'courses'->0->>'completedCount')::int,1,'page includes self-marked progress');
DO $$ DECLARE cursor uuid; page jsonb; total int:=0; pages int:=0; last_size int; BEGIN LOOP
 page:=venture_cmd.student_course_progress_page('74000000-0000-4000-8000-000000000011','74000000-0000-4000-8000-000000000001',cursor,'');
 last_size:=jsonb_array_length(page->'courses');total:=total+last_size;pages:=pages+1;cursor:=(page->>'nextAfter')::uuid;
 IF pages>10 THEN RAISE EXCEPTION 'pagination did not terminate'; END IF;EXIT WHEN cursor IS NULL;
 END LOOP;PERFORM set_config('test.course_total',total::text,true);PERFORM set_config('test.course_pages',pages::text,true);PERFORM set_config('test.course_last',last_size::text,true);END $$;
SELECT is(current_setting('test.course_total')::int,119,'all active own courses beyond 100 are reachable');
SELECT is(current_setting('test.course_pages')::int,5,'five pages reach the complete catalog');
SELECT is(current_setting('test.course_last')::int,19,'last page has remaining nineteen courses');
SELECT is(jsonb_array_length(venture_cmd.student_course_progress_page(:'learner',:'org',NULL,'Late target')->'courses'),1,'server search finds a course beyond first 100');
SELECT is(jsonb_array_length(venture_cmd.student_course_progress_page(:'learner',:'org',NULL,'%_')->'courses'),1,'search treats SQL wildcard characters literally');
SELECT is(jsonb_array_length(venture_cmd.student_course_progress_page(:'learner',:'org',NULL,'sAmE tItLe')->'courses'),2,'case-insensitive duplicate titles retain distinct IDs');
SELECT is(jsonb_array_length(venture_cmd.student_course_progress_page(:'learner',:'org',NULL,'Untitled course')->'courses'),1,'untitled course fallback is searchable');
SELECT is(jsonb_array_length(venture_cmd.student_course_progress_page(:'learner',:'org',NULL,'74000000-0000-4001-8000-000000000118')->'courses'),1,'course UUID is searchable');
SELECT is(jsonb_array_length(venture_cmd.student_course_progress_page(:'learner',:'org',NULL,'000000000120')->'courses'),0,'inactive enrollment is excluded');
SELECT is(jsonb_array_length(venture_cmd.student_course_progress_page(:'learner',:'org',NULL,'000000000122')->'courses'),0,'unenrolled course is excluded');
SELECT is(jsonb_array_length(venture_cmd.student_course_progress_page(:'learner',:'org',NULL,'000000000123')->'courses'),0,'peer-only course is excluded');
SELECT is(jsonb_array_length(venture_cmd.student_course_progress_page(:'learner',:'org',NULL,'No match')->'courses'),0,'empty search has no result rows');
SELECT throws_ok(format('SELECT venture_cmd.student_course_progress_page(%L,%L,NULL,%L)',:'author',:'org',''),'42501','not permitted','staff membership alone does not enroll an actor');
SELECT throws_ok(format('SELECT venture_cmd.student_course_progress_page(%L,%L,NULL,%L)',gen_random_uuid(),:'org',''),'42501','not permitted','unknown subject denied');
SELECT throws_ok(format('SELECT venture_cmd.student_course_progress_page(%L,%L,NULL,%L)',:'learner',gen_random_uuid(),''),'42501','not permitted','unrelated tenant denied');
SELECT throws_ok(format('SELECT venture_cmd.student_course_progress_page(%L,%L,NULL,%L)',:'learner',:'org',repeat('x',121)),'22023','invalid course search','overlong search rejected');
SELECT is(jsonb_array_length(venture_cmd.student_course_progress_v2(:'learner',:'org')),100,'legacy course-progress contract retains its bound');
RESET ROLE;
SELECT ok(NOT has_function_privilege('anon','venture_cmd.student_course_progress_page(uuid,uuid,uuid,text)','EXECUTE'),'anonymous direct SQL denied');
SELECT ok(NOT has_function_privilege('authenticated','venture_cmd.student_course_progress_page(uuid,uuid,uuid,text)','EXECUTE'),'authenticated direct SQL denied');
SELECT ok(NOT has_table_privilege('venture_gateway','venture_data.enrollments','SELECT'),'gateway direct enrollment access remains denied');
UPDATE venture_data.people SET active=false WHERE person_id=:'learner';
SET LOCAL ROLE venture_gateway;
SELECT throws_ok(format('SELECT venture_cmd.student_course_progress_page(%L,%L,NULL,%L)',:'learner',:'org',''),'42501','not permitted','inactive identity denied');
RESET ROLE;
UPDATE venture_data.people SET active=true,eligible_until=now()-interval '1 day' WHERE person_id=:'learner';
SET LOCAL ROLE venture_gateway;
SELECT throws_ok(format('SELECT venture_cmd.student_course_progress_page(%L,%L,NULL,%L)',:'learner',:'org',''),'42501','not permitted','expired identity denied');
RESET ROLE;
SELECT * FROM finish();
ROLLBACK;
