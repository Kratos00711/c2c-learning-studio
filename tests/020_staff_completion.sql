BEGIN;
SELECT plan(35);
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
SELECT jsonb_build_object('quizzes','[]'::jsonb,'labs',jsonb_build_array(jsonb_build_object('assessmentId',:'lab','minimumScore',60))) AS rules \gset
SELECT venture_cmd.publish_completion_policy(:'author',:'org',:'course',0,gen_random_uuid(),:'rules');
SET LOCAL ROLE venture_gateway;
SELECT is(jsonb_array_length(venture_cmd.staff_completion_learners(:'author',:'org',:'course',NULL,'','all')->'learners'),2,'grader sees active enrolled learners');
SELECT is(venture_cmd.staff_completion_status(:'author',:'org',:'course',:'learner',1)->'evaluation'->>'eligible','false','staff can check unmet rules without issuing');
SELECT is(venture_cmd.staff_completion_record(:'author',:'org',:'course',:'learner',1),NULL::jsonb,'missing issue remains null');
SELECT throws_ok(format('SELECT venture_cmd.staff_completion_learners(%L,%L,%L,NULL,%L,%L)',:'learner',:'org',:'course','','all'),'42501','not permitted','learner cannot list peers');
SELECT throws_ok(format('SELECT venture_cmd.staff_completion_learners(%L,%L,%L,NULL,%L,%L)',:'author',:'other',:'course','','all'),'42501','not permitted','other tenant denied');
SELECT throws_ok(format('SELECT venture_cmd.staff_completion_status(%L,%L,%L,%L,1)',:'author',:'org',:'course',:'author'),'42501','not permitted','staff cannot use staff endpoint for self');
SELECT throws_ok(format('SELECT venture_cmd.staff_completion_status(%L,%L,%L,%L,2)',:'author',:'org',:'course',:'learner'),'P6321','completion policy changed','staff status binds exact policy');
SELECT throws_ok(format('SELECT venture_cmd.staff_completion_learners(%L,%L,%L,NULL,%L,%L)',:'author',:'org',:'course','xyz','all'),'22023','invalid completion filter','malformed prefix rejected');
SELECT throws_ok(format('SELECT venture_cmd.staff_completion_learners(%L,%L,%L,NULL,%L,%L)',:'author',:'org',:'course','','bad'),'22023','invalid completion filter','unknown filter rejected');
RESET ROLE;
SELECT venture_cmd.submit_text_lab(:'learner',:'org',:'lab','Source') AS submission \gset
SELECT venture_cmd.review_text_lab(:'author',:'org',:'submission',80,'Reviewed');
SET LOCAL ROLE venture_gateway;
SELECT is(venture_cmd.staff_completion_status(:'author',:'org',:'course',:'learner',1)->'evaluation'->'labs'->0->'score','null'::jsonb,'insights retains unreleased evidence projection');
SELECT venture_cmd.release_lab_grade(:'author',:'org',:'submission');
SELECT venture_cmd.issue_completion_record(:'learner',:'org',:'course',1) AS issued \gset
SELECT is(venture_cmd.staff_completion_record(:'author',:'org',:'course',:'learner',1)->'record',:'issued'::jsonb->'record','assigned grader sees immutable issue evidence');
SELECT is(jsonb_array_length(venture_cmd.staff_completion_history(:'author',:'org',:'course',:'learner',NULL)->'records'),1,'history belongs to selected learner');
SELECT is(jsonb_array_length(venture_cmd.staff_completion_history(:'author',:'org',:'course',:'learner2',NULL)->'records'),0,'peer history not mixed');
SELECT is(jsonb_array_length(venture_cmd.staff_completion_learners(:'author',:'org',:'course',NULL,'','current')->'learners'),1,'current-record filter applies before paging');
SELECT is(jsonb_array_length(venture_cmd.staff_completion_learners(:'author',:'org',:'course',NULL,'','none')->'learners'),1,'no-record filter separates unissued learners');
SELECT venture_cmd.publish_completion_policy(:'author',:'org',:'course',1,gen_random_uuid(),:'rules');
SELECT is(jsonb_array_length(venture_cmd.staff_completion_learners(:'author',:'org',:'course',NULL,'','older')->'learners'),1,'new policy marks old issues separately');
SELECT is(venture_cmd.staff_completion_record(:'author',:'org',:'course',:'learner',1)->>'isCurrentPolicy','false','historical record does not imply current policy');
RESET ROLE;
INSERT INTO venture_data.people(person_id,auth_subject,eligible_until) SELECT ('72000000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,gen_random_uuid(),now()+interval '1 day' FROM generate_series(1,30) n;
INSERT INTO venture_data.enrollments(org_id,course_id,person_id) SELECT :'org',:'course',person_id FROM venture_data.people WHERE person_id::text LIKE '72000000-%';
SET LOCAL ROLE venture_gateway;
SELECT venture_cmd.staff_completion_learners(:'author',:'org',:'course',NULL,'','all') AS roster \gset
SELECT is(jsonb_array_length(:'roster'::jsonb->'learners'),25,'roster bounds pages to 25');
SELECT is(jsonb_array_length(venture_cmd.staff_completion_learners(:'author',:'org',:'course',(:'roster'::jsonb->>'nextAfter')::uuid,'','all')->'learners'),7,'exclusive cursor reaches final seven learners');
SELECT is(jsonb_array_length(venture_cmd.staff_completion_learners(:'author',:'org',:'course',NULL,'72000000','all')->'learners'),25,'prefix search is server-side across roster');
SELECT is(jsonb_array_length(venture_cmd.staff_completion_learners(:'author',:'org',:'course',NULL,replace(:'learner','-',''),'all')->'learners'),1,'full UUID prefix identifies exact learner');
RESET ROLE;
UPDATE venture_data.course_staff SET can_grade=false WHERE org_id=:'org' AND person_id=:'author';
SET LOCAL ROLE venture_gateway;
SELECT throws_ok(format('SELECT venture_cmd.staff_completion_record(%L,%L,%L,%L,1)',:'author',:'org',:'course',:'learner'),'42501','not permitted','author membership alone cannot read records');
RESET ROLE;
UPDATE venture_data.course_staff SET can_grade=true WHERE org_id=:'org';
UPDATE venture_data.enrollments SET active=false WHERE org_id=:'org' AND person_id=:'learner';
SET LOCAL ROLE venture_gateway;
SELECT throws_ok(format('SELECT venture_cmd.staff_completion_record(%L,%L,%L,%L,1)',:'author',:'org',:'course',:'learner'),'42501','not permitted','revoked enrollment blocks staff detail');
SELECT throws_ok(format('SELECT venture_cmd.staff_completion_history(%L,%L,%L,%L,NULL)',:'author',:'org',:'course',:'learner'),'42501','not permitted','revoked enrollment blocks staff history');
RESET ROLE;
UPDATE venture_data.enrollments SET active=true WHERE org_id=:'org';
UPDATE venture_data.org_members SET active=false WHERE org_id=:'org' AND person_id=:'author';
SET LOCAL ROLE venture_gateway;
SELECT throws_ok(format('SELECT venture_cmd.staff_completion_learners(%L,%L,%L,NULL,%L,%L)',:'author',:'org',:'course','','all'),'42501','not permitted','revoked membership blocks roster');
RESET ROLE;
SELECT ok(NOT has_function_privilege('anon','venture_cmd.staff_completion_status(uuid,uuid,uuid,uuid,int)','EXECUTE'),'anonymous SQL read denied');
SELECT ok(NOT has_function_privilege('authenticated','venture_cmd.staff_completion_record(uuid,uuid,uuid,uuid,int)','EXECUTE'),'authenticated direct SQL read denied');
SELECT ok(NOT has_function_privilege('venture_gateway','venture_cmd.lock_completion_staff(uuid,uuid,uuid,uuid)','EXECUTE'),'internal helper not callable by gateway');
SELECT ok(NOT has_table_privilege('venture_gateway','venture_data.course_completion_records','SELECT'),'gateway still has no direct record access');
SELECT ok(NOT has_table_privilege('venture_completion','venture_data.course_completion_records','UPDATE'),'insights owner cannot modify records');
SELECT is((SELECT count(*)::int FROM venture_data.course_completion_records WHERE org_id=:'org'),1,'staff reads never issue another record');
SELECT is((SELECT count(*)::int FROM venture_audit.completion_issue_events WHERE org_id=:'org'),1,'staff reads do not mutate issue audit');
UPDATE venture_data.org_members SET active=true WHERE org_id=:'org';
SELECT set_config('test.staff_completion_rules',:'rules',true);
DO $$ DECLARE n int; BEGIN FOR n IN 3..23 LOOP
 PERFORM venture_cmd.publish_completion_policy('69000000-0000-4000-8000-000000000011','69000000-0000-4000-8000-000000000001','69000000-0000-4000-8000-000000000003',n-1,gen_random_uuid(),current_setting('test.staff_completion_rules')::jsonb);
 PERFORM venture_cmd.issue_completion_record('69000000-0000-4000-8000-000000000012','69000000-0000-4000-8000-000000000001','69000000-0000-4000-8000-000000000003',n);
END LOOP; END $$;
SET LOCAL ROLE venture_gateway;
SELECT is(jsonb_array_length(venture_cmd.staff_completion_history(:'author',:'org',:'course',:'learner',NULL)->'records'),20,'staff history bounds pages to twenty');
SELECT is((venture_cmd.staff_completion_history(:'author',:'org',:'course',:'learner',NULL)->>'nextBeforeVersion')::int,4,'staff history returns exclusive last included version');
SELECT is(jsonb_array_length(venture_cmd.staff_completion_history(:'author',:'org',:'course',:'learner',4)->'records'),2,'staff history reaches remaining issues across version gaps');
RESET ROLE;
SELECT * FROM finish();
ROLLBACK;
