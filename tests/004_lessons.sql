BEGIN;
SELECT plan(85);
INSERT INTO venture_data.organizations(org_id,active) VALUES('56000000-0000-4000-8000-000000000001',true);
INSERT INTO venture_data.people(person_id,auth_subject,active,eligible_until) VALUES
 ('56000000-0000-4000-8000-000000000002','56000000-0000-4000-8000-000000000003',true,now()+interval '1 day'),
 ('56000000-0000-4000-8000-000000000004','56000000-0000-4000-8000-000000000005',true,now()+interval '1 day');
INSERT INTO venture_data.org_members(org_id,person_id,active,can_author) VALUES
 ('56000000-0000-4000-8000-000000000001','56000000-0000-4000-8000-000000000002',true,true);
INSERT INTO venture_data.courses(org_id,course_id,title) VALUES
 ('56000000-0000-4000-8000-000000000001','56000000-0000-4000-8000-000000000006','Synthetic course');
INSERT INTO venture_data.course_staff(org_id,course_id,person_id) VALUES
 ('56000000-0000-4000-8000-000000000001','56000000-0000-4000-8000-000000000006','56000000-0000-4000-8000-000000000002');
SET LOCAL ROLE venture_gateway;
SELECT is(venture_cmd.list_workspaces('56000000-0000-4000-8000-000000000003','organisation'),jsonb_build_array(jsonb_build_object('organisationId','56000000-0000-4000-8000-000000000001')),'member discovers own organisation');
SELECT is(venture_cmd.list_workspaces('56000000-0000-4000-8000-000000000005','organisation'),'[]'::jsonb,'unrelated user discovers no membership');
SELECT venture_cmd.create_lesson('56000000-0000-4000-8000-000000000003','56000000-0000-4000-8000-000000000001','56000000-0000-4000-8000-000000000006','Lesson','Synthetic content') AS lesson_id \gset
SELECT venture_cmd.create_studio_quiz('56000000-0000-4000-8000-000000000003','56000000-0000-4000-8000-000000000001','56000000-0000-4000-8000-000000000006','Quiz','Question',ARRAY['A','B'],0) AS quiz_id \gset
SELECT venture_cmd.create_text_lab('56000000-0000-4000-8000-000000000003','56000000-0000-4000-8000-000000000001','56000000-0000-4000-8000-000000000006','Lab','Instructions') AS lab_id \gset
SELECT is(venture_cmd.studio_quiz_catalog('56000000-0000-4000-8000-000000000003','56000000-0000-4000-8000-000000000001','56000000-0000-4000-8000-000000000006'),jsonb_build_array(jsonb_build_object('quizId',:'quiz_id'::uuid,'title','Quiz','published',true)),'assigned author sees quiz metadata only');
SELECT is(venture_cmd.studio_lab_catalog('56000000-0000-4000-8000-000000000003','56000000-0000-4000-8000-000000000001','56000000-0000-4000-8000-000000000006'),jsonb_build_array(jsonb_build_object('labId',:'lab_id'::uuid,'title','Lab','instructions','Instructions')),'assigned author sees lab instructions');
SELECT is(venture_cmd.studio_quiz_catalog('56000000-0000-4000-8000-000000000005','56000000-0000-4000-8000-000000000001','56000000-0000-4000-8000-000000000006'),'[]'::jsonb,'student cannot read studio quizzes');
SELECT is(venture_cmd.studio_lab_catalog('56000000-0000-4000-8000-000000000005','56000000-0000-4000-8000-000000000001','56000000-0000-4000-8000-000000000006'),'[]'::jsonb,'student cannot read studio labs');
SELECT is(venture_cmd.studio_quiz_catalog('56000000-0000-4000-8000-000000000003','56000000-0000-4000-8000-000000000099','56000000-0000-4000-8000-000000000006'),'[]'::jsonb,'studio quiz tenant isolation');
SELECT is(venture_cmd.studio_lab_catalog('56000000-0000-4000-8000-000000000003','56000000-0000-4000-8000-000000000099','56000000-0000-4000-8000-000000000006'),'[]'::jsonb,'studio lab tenant isolation');
SELECT is(venture_cmd.studio_lessons('56000000-0000-4000-8000-000000000003','56000000-0000-4000-8000-000000000001','56000000-0000-4000-8000-000000000006'),jsonb_build_array(jsonb_build_object('lessonId',:'lesson_id'::uuid,'title','Lesson','content','Synthetic content')),'assigned author sees only intended lesson fields');
SELECT is(venture_cmd.studio_lessons('56000000-0000-4000-8000-000000000005','56000000-0000-4000-8000-000000000001','56000000-0000-4000-8000-000000000006'),'[]'::jsonb,'student cannot read studio lessons');
SELECT is(venture_cmd.studio_lessons('56000000-0000-4000-8000-000000000003','56000000-0000-4000-8000-000000000099','56000000-0000-4000-8000-000000000006'),'[]'::jsonb,'studio lesson tenant isolation');
SELECT is(venture_cmd.enrolled_lessons('56000000-0000-4000-8000-000000000005','56000000-0000-4000-8000-000000000001'),'[]'::jsonb,'unenrolled student sees no lesson');
SELECT is(venture_cmd.student_course_progress('56000000-0000-4000-8000-000000000005','56000000-0000-4000-8000-000000000001'),'[]'::jsonb,'unenrolled student sees no course progress');
SELECT throws_ok(format('SELECT venture_cmd.complete_lesson(%L,%L,%L)', '56000000-0000-4000-8000-000000000005','56000000-0000-4000-8000-000000000001',:'lesson_id'),'42501','not permitted','unenrolled completion denied');
SELECT throws_ok(format('SELECT venture_cmd.create_lesson(%L,%L,%L,%L,%L)', '56000000-0000-4000-8000-000000000005','56000000-0000-4000-8000-000000000001','56000000-0000-4000-8000-000000000006','bad','bad'),'42501','not permitted','student cannot publish');
SELECT throws_ok('UPDATE venture_data.course_lessons SET title=''changed''','42501',NULL,'gateway cannot mutate published lessons directly');
RESET ROLE;
UPDATE venture_data.org_members SET can_author=false WHERE org_id='56000000-0000-4000-8000-000000000001' AND person_id='56000000-0000-4000-8000-000000000002';
SET LOCAL ROLE venture_gateway;
SELECT is(venture_cmd.studio_lessons('56000000-0000-4000-8000-000000000003','56000000-0000-4000-8000-000000000001','56000000-0000-4000-8000-000000000006'),'[]'::jsonb,'revoked author permission hides lessons');
SELECT is(venture_cmd.studio_quiz_catalog('56000000-0000-4000-8000-000000000003','56000000-0000-4000-8000-000000000001','56000000-0000-4000-8000-000000000006'),'[]'::jsonb,'revoked author permission hides quizzes');
SELECT is(venture_cmd.studio_lab_catalog('56000000-0000-4000-8000-000000000003','56000000-0000-4000-8000-000000000001','56000000-0000-4000-8000-000000000006'),'[]'::jsonb,'revoked author permission hides labs');
RESET ROLE;
UPDATE venture_data.org_members SET can_author=true WHERE org_id='56000000-0000-4000-8000-000000000001' AND person_id='56000000-0000-4000-8000-000000000002';
INSERT INTO venture_data.enrollments(org_id,course_id,person_id,active) VALUES
 ('56000000-0000-4000-8000-000000000001','56000000-0000-4000-8000-000000000006','56000000-0000-4000-8000-000000000004',true),
 ('56000000-0000-4000-8000-000000000001','56000000-0000-4000-8000-000000000006','56000000-0000-4000-8000-000000000002',true);
SET LOCAL ROLE venture_gateway;
SELECT venture_cmd.create_text_lab('56000000-0000-4000-8000-000000000003','56000000-0000-4000-8000-000000000001','56000000-0000-4000-8000-000000000006','Legacy lab','Instructions') AS legacy_lab_id \gset
SELECT is(venture_cmd.student_lab_submission('56000000-0000-4000-8000-000000000005','56000000-0000-4000-8000-000000000001',:'lab_id'),NULL::jsonb,'no receipt before submission');
SELECT is((venture_cmd.student_lab_draft('56000000-0000-4000-8000-000000000005','56000000-0000-4000-8000-000000000001',:'lab_id')->>'version')::int,0,'new draft starts at version zero');
SELECT is(venture_cmd.student_lab_draft('56000000-0000-4000-8000-000000000005','56000000-0000-4000-8000-000000000001',:'lab_id')->>'content',NULL::text,'new draft has no content');
SELECT is((venture_cmd.save_lab_draft('56000000-0000-4000-8000-000000000005','56000000-0000-4000-8000-000000000001',:'lab_id','draft one',0)->>'version')::int,1,'student saves a draft');
SELECT throws_ok(format('SELECT venture_cmd.submit_text_lab(%L,%L,%L,%L)','56000000-0000-4000-8000-000000000005','56000000-0000-4000-8000-000000000001',:'lab_id','legacy stale'),'55000','draft conflict','legacy submission cannot bypass a saved draft');
SELECT is((venture_cmd.save_lab_draft('56000000-0000-4000-8000-000000000005','56000000-0000-4000-8000-000000000001',:'lab_id','draft one',0)->>'version')::int,1,'same save retry is idempotent');
SELECT throws_ok(format('SELECT venture_cmd.save_lab_draft(%L,%L,%L,%L,0)','56000000-0000-4000-8000-000000000005','56000000-0000-4000-8000-000000000001',:'lab_id','different'),'55000','draft conflict','stale draft cannot overwrite');
SELECT is(venture_cmd.student_lab_draft('56000000-0000-4000-8000-000000000003','56000000-0000-4000-8000-000000000001',:'lab_id')->>'content',NULL::text,'another enrolled student cannot read draft');
SELECT is(venture_cmd.student_lab_draft('56000000-0000-4000-8000-000000000005','56000000-0000-4000-8000-000000000099',:'lab_id'),NULL::jsonb,'other tenant cannot read draft');
SELECT is((venture_cmd.discard_lab_draft('56000000-0000-4000-8000-000000000005','56000000-0000-4000-8000-000000000001',:'lab_id',1)->>'version')::int,2,'discard advances draft version');
SELECT is((venture_cmd.discard_lab_draft('56000000-0000-4000-8000-000000000005','56000000-0000-4000-8000-000000000001',:'lab_id',1)->>'version')::int,2,'discard retry is idempotent');
SELECT throws_ok(format('SELECT venture_cmd.save_lab_draft(%L,%L,%L,%L,0)','56000000-0000-4000-8000-000000000005','56000000-0000-4000-8000-000000000001',:'lab_id','stale'),'55000','draft conflict','discard prevents stale version reuse');
SELECT is((venture_cmd.save_lab_draft('56000000-0000-4000-8000-000000000005','56000000-0000-4000-8000-000000000001',:'lab_id','draft two',2)->>'version')::int,3,'new save uses current discarded version');
SELECT throws_ok(format('SELECT venture_cmd.submit_versioned_text_lab(%L,%L,%L,%L,2)','56000000-0000-4000-8000-000000000005','56000000-0000-4000-8000-000000000001',:'lab_id','hello code'),'55000','draft conflict','stale draft version cannot submit');
SELECT venture_cmd.submit_versioned_text_lab('56000000-0000-4000-8000-000000000005','56000000-0000-4000-8000-000000000001',:'lab_id','hello code',3) AS submission_id \gset
SELECT is(venture_cmd.submit_versioned_text_lab('56000000-0000-4000-8000-000000000005','56000000-0000-4000-8000-000000000001',:'lab_id','hello code',3),:'submission_id'::uuid,'versioned submission retry returns same receipt');
SELECT throws_ok(format('SELECT venture_cmd.submit_versioned_text_lab(%L,%L,%L,%L,3)','56000000-0000-4000-8000-000000000005','56000000-0000-4000-8000-000000000001',:'lab_id','different'),'55000','draft conflict','changed final submission rejected');
SELECT is(venture_cmd.student_lab_draft('56000000-0000-4000-8000-000000000005','56000000-0000-4000-8000-000000000001',:'lab_id'),NULL::jsonb,'submitted lab no longer exposes draft');
SELECT throws_ok(format('SELECT venture_cmd.save_lab_draft(%L,%L,%L,%L,3)','56000000-0000-4000-8000-000000000005','56000000-0000-4000-8000-000000000001',:'lab_id','late'),'55000','draft conflict','draft cannot be saved after submission');
RESET ROLE;
SELECT is((SELECT content FROM venture_data.lab_drafts WHERE org_id='56000000-0000-4000-8000-000000000001' AND lab_id=:'lab_id' AND person_id='56000000-0000-4000-8000-000000000004'),NULL::text,'final submission clears saved draft content');
SET LOCAL ROLE venture_gateway;
SELECT is(venture_cmd.student_lab_submission('56000000-0000-4000-8000-000000000005','56000000-0000-4000-8000-000000000001',:'lab_id')->>'content','hello code','student reads own submission');
SELECT is(venture_cmd.student_lab_submission('56000000-0000-4000-8000-000000000005','56000000-0000-4000-8000-000000000001',:'lab_id')->>'submissionId',:'submission_id','student reads own receipt');
SELECT is(venture_cmd.student_lab_submission('56000000-0000-4000-8000-000000000003','56000000-0000-4000-8000-000000000001',:'lab_id'),NULL::jsonb,'another enrolled subject cannot read submission');
SELECT is(venture_cmd.student_lab_submission('56000000-0000-4000-8000-000000000005','56000000-0000-4000-8000-000000000099',:'lab_id'),NULL::jsonb,'other tenant cannot read submission');
SELECT venture_cmd.submit_text_lab('56000000-0000-4000-8000-000000000005','56000000-0000-4000-8000-000000000001',:'legacy_lab_id','legacy code') AS legacy_submission_id \gset
SELECT is(venture_cmd.submit_text_lab('56000000-0000-4000-8000-000000000005','56000000-0000-4000-8000-000000000001',:'legacy_lab_id','legacy code'),:'legacy_submission_id'::uuid,'legacy submission without draft remains idempotent');
RESET ROLE;
UPDATE venture_data.enrollments SET active=false WHERE org_id='56000000-0000-4000-8000-000000000001' AND person_id='56000000-0000-4000-8000-000000000004';
SET LOCAL ROLE venture_gateway;
SELECT is(venture_cmd.student_lab_submission('56000000-0000-4000-8000-000000000005','56000000-0000-4000-8000-000000000001',:'lab_id'),NULL::jsonb,'revoked enrollment hides submission');
SELECT is(venture_cmd.student_lab_draft('56000000-0000-4000-8000-000000000005','56000000-0000-4000-8000-000000000001',:'lab_id'),NULL::jsonb,'revoked enrollment hides draft');
RESET ROLE;
UPDATE venture_data.enrollments SET active=true WHERE org_id='56000000-0000-4000-8000-000000000001' AND person_id='56000000-0000-4000-8000-000000000004';
SET LOCAL ROLE venture_gateway;
SELECT is(venture_cmd.list_workspaces('56000000-0000-4000-8000-000000000005','student'),jsonb_build_array(jsonb_build_object('organisationId','56000000-0000-4000-8000-000000000001')),'learner discovers own enrolment');
SELECT is(venture_cmd.list_workspaces('56000000-0000-4000-8000-000000000005','admin'),'[]'::jsonb,'unknown workspace gives no disclosure');
SELECT is(jsonb_array_length(venture_cmd.enrolled_lessons('56000000-0000-4000-8000-000000000005','56000000-0000-4000-8000-000000000001')),1,'enrolled student sees lesson');
SELECT is((venture_cmd.student_course_progress('56000000-0000-4000-8000-000000000005','56000000-0000-4000-8000-000000000001')->0->>'lessonCount')::int,1,'progress counts lessons');
SELECT is((venture_cmd.student_course_progress('56000000-0000-4000-8000-000000000005','56000000-0000-4000-8000-000000000001')->0->>'completedCount')::int,0,'progress starts incomplete');
SELECT is(venture_cmd.complete_lesson('56000000-0000-4000-8000-000000000005','56000000-0000-4000-8000-000000000001',:'lesson_id'),'completed','enrolled student completes');
SELECT is(venture_cmd.complete_lesson('56000000-0000-4000-8000-000000000005','56000000-0000-4000-8000-000000000001',:'lesson_id'),'completed','completion retry is idempotent');
SELECT is((venture_cmd.enrolled_lessons('56000000-0000-4000-8000-000000000005','56000000-0000-4000-8000-000000000001')->0->>'completed')::boolean,true,'completion visible to student');
SELECT is((venture_cmd.student_course_progress('56000000-0000-4000-8000-000000000005','56000000-0000-4000-8000-000000000001')->0->>'completedCount')::int,1,'progress counts completed lessons');
RESET ROLE;
SELECT is((SELECT count(*)::int FROM venture_audit.lesson_events WHERE org_id='56000000-0000-4000-8000-000000000001'),1,'one completion audit event');
SELECT is((SELECT count(*)::int FROM venture_audit.lesson_publication_events WHERE org_id='56000000-0000-4000-8000-000000000001'),1,'one publication audit event');
INSERT INTO venture_data.courses(org_id,course_id,title) VALUES
 ('56000000-0000-4000-8000-000000000001','56000000-0000-4000-8000-000000000010','Synthetic course'),
 ('56000000-0000-4000-8000-000000000001','56000000-0000-4000-8000-000000000013','Not enrolled');
INSERT INTO venture_data.enrollments(org_id,course_id,person_id,active) VALUES
 ('56000000-0000-4000-8000-000000000001','56000000-0000-4000-8000-000000000010','56000000-0000-4000-8000-000000000004',true);
INSERT INTO venture_data.course_lessons(org_id,course_id,lesson_id,title,content,created_at) VALUES
 ('56000000-0000-4000-8000-000000000001','56000000-0000-4000-8000-000000000010','56000000-0000-4000-8000-000000000012','Second','Later','2020-01-02 UTC'),
 ('56000000-0000-4000-8000-000000000001','56000000-0000-4000-8000-000000000010','56000000-0000-4000-8000-000000000011','First','Earlier','2020-01-01 UTC');
SET LOCAL ROLE venture_gateway;
SELECT is(venture_cmd.student_course_lessons('56000000-0000-4000-8000-000000000005','56000000-0000-4000-8000-000000000001','56000000-0000-4000-8000-000000000006'),jsonb_build_array(jsonb_build_object('lessonId',:'lesson_id'::uuid,'title','Lesson','content','Synthetic content','completed',true)),'course outline includes only selected course and progress');
SELECT is(venture_cmd.student_course_lessons('56000000-0000-4000-8000-000000000005','56000000-0000-4000-8000-000000000001','56000000-0000-4000-8000-000000000010'),jsonb_build_array(jsonb_build_object('lessonId','56000000-0000-4000-8000-000000000011'::uuid,'title','First','content','Earlier','completed',false),jsonb_build_object('lessonId','56000000-0000-4000-8000-000000000012'::uuid,'title','Second','content','Later','completed',false)),'same-title courses remain separate and lessons follow publication order');
SELECT is(venture_cmd.student_course_lessons('56000000-0000-4000-8000-000000000003','56000000-0000-4000-8000-000000000001','56000000-0000-4000-8000-000000000010'),'[]'::jsonb,'another student without enrollment sees no outline');
SELECT is(venture_cmd.student_course_lessons('56000000-0000-4000-8000-000000000005','56000000-0000-4000-8000-000000000099','56000000-0000-4000-8000-000000000010'),'[]'::jsonb,'course outline is tenant isolated');
SELECT is(venture_cmd.student_course_lessons('56000000-0000-4000-8000-000000000005','56000000-0000-4000-8000-000000000001','56000000-0000-4000-8000-000000000013'),'[]'::jsonb,'unenrolled course exposes no outline');
RESET ROLE;
UPDATE venture_data.enrollments SET active=false WHERE org_id='56000000-0000-4000-8000-000000000001' AND course_id='56000000-0000-4000-8000-000000000010' AND person_id='56000000-0000-4000-8000-000000000004';
SET LOCAL ROLE venture_gateway;
SELECT is(venture_cmd.student_course_lessons('56000000-0000-4000-8000-000000000005','56000000-0000-4000-8000-000000000001','56000000-0000-4000-8000-000000000010'),'[]'::jsonb,'revoked enrollment hides course outline');
RESET ROLE;
UPDATE venture_data.enrollments SET active=true WHERE org_id='56000000-0000-4000-8000-000000000001' AND course_id='56000000-0000-4000-8000-000000000010' AND person_id='56000000-0000-4000-8000-000000000004';
UPDATE venture_data.organizations SET active=false WHERE org_id='56000000-0000-4000-8000-000000000001';
SET LOCAL ROLE venture_gateway;
SELECT is(venture_cmd.student_course_lessons('56000000-0000-4000-8000-000000000005','56000000-0000-4000-8000-000000000001','56000000-0000-4000-8000-000000000010'),'[]'::jsonb,'suspended organisation hides course outline');
RESET ROLE;
UPDATE venture_data.organizations SET active=true WHERE org_id='56000000-0000-4000-8000-000000000001';
UPDATE venture_data.people SET eligible_until=now()-interval '1 second' WHERE person_id='56000000-0000-4000-8000-000000000004';
SET LOCAL ROLE venture_gateway;
SELECT is(venture_cmd.student_course_lessons('56000000-0000-4000-8000-000000000005','56000000-0000-4000-8000-000000000001','56000000-0000-4000-8000-000000000010'),'[]'::jsonb,'expired eligibility hides course outline');
RESET ROLE;
SELECT ok(NOT has_function_privilege('anon','venture_cmd.student_course_lessons(uuid,uuid,uuid)','EXECUTE'),'anonymous callers cannot read course outlines');
SELECT ok(NOT has_function_privilege('authenticated','venture_cmd.student_course_lessons(uuid,uuid,uuid)','EXECUTE'),'authenticated clients cannot bypass the gateway');
SELECT ok(has_function_privilege('venture_gateway','venture_cmd.student_course_lessons(uuid,uuid,uuid)','EXECUTE'),'gateway can request scoped course outlines');
SELECT ok(NOT has_function_privilege('anon','venture_cmd.list_workspaces(uuid,text)','EXECUTE'),'anonymous callers cannot list workspaces');
SELECT ok(NOT has_function_privilege('anon','venture_cmd.studio_lessons(uuid,uuid,uuid)','EXECUTE'),'anonymous callers cannot list studio lessons');
SELECT ok(NOT has_function_privilege('anon','venture_cmd.studio_quiz_catalog(uuid,uuid,uuid)','EXECUTE') AND NOT has_function_privilege('anon','venture_cmd.studio_lab_catalog(uuid,uuid,uuid)','EXECUTE'),'anonymous callers cannot list assessments');
SELECT ok(NOT has_function_privilege('anon','venture_cmd.student_lab_submission(uuid,uuid,uuid)','EXECUTE'),'anonymous callers cannot read lab submissions');
SELECT ok(NOT has_function_privilege('anon','venture_cmd.save_lab_draft(uuid,uuid,uuid,text,integer)','EXECUTE'),'anonymous callers cannot save drafts');
SELECT ok(NOT has_function_privilege('anon','venture_cmd.submit_versioned_text_lab(uuid,uuid,uuid,text,integer)','EXECUTE'),'anonymous callers cannot submit versioned labs');
SELECT ok(NOT has_table_privilege('venture_gateway','venture_data.lab_drafts','SELECT'),'gateway cannot read draft table directly');
SELECT ok(NOT has_function_privilege('venture_gateway','venture_cmd.finish_locked_text_lab(uuid,uuid,uuid,uuid,text)','EXECUTE'),'gateway cannot call locked submission helper directly');
SELECT ok(NOT has_table_privilege('venture_author','venture_secret.answer_keys','SELECT'),'author cannot read private answer keys');
UPDATE venture_data.people SET eligible_until=now()+interval '1 day' WHERE person_id='56000000-0000-4000-8000-000000000004';
INSERT INTO venture_data.organizations(org_id,active) VALUES('56000000-0000-4000-8000-000000000099',false);
INSERT INTO venture_data.platform_admins(person_id,active) VALUES('56000000-0000-4000-8000-000000000002',true);
SELECT ok(NOT has_function_privilege('anon','venture_cmd.admin_organisations(uuid)','EXECUTE'),'anonymous callers cannot list platform organisations');
SELECT ok(NOT has_function_privilege('authenticated','venture_cmd.admin_organisations(uuid)','EXECUTE'),'authenticated clients cannot bypass admin gateway');
SELECT ok(has_function_privilege('venture_gateway','venture_cmd.admin_organisations(uuid)','EXECUTE'),'gateway can request admin organisation overview');
SET LOCAL ROLE venture_gateway;
SELECT is(venture_cmd.admin_organisations('56000000-0000-4000-8000-000000000003'),jsonb_build_array(jsonb_build_object('organisationId','56000000-0000-4000-8000-000000000001'::uuid,'active',true),jsonb_build_object('organisationId','56000000-0000-4000-8000-000000000099'::uuid,'active',false)),'active platform admin sees scoped organisation metadata');
SELECT throws_ok('SELECT venture_cmd.admin_organisations(''56000000-0000-4000-8000-000000000005'')','42501','not permitted','non-admin cannot list platform organisations');
RESET ROLE;
UPDATE venture_data.platform_admins SET active=false WHERE person_id='56000000-0000-4000-8000-000000000002';
SET LOCAL ROLE venture_gateway;
SELECT throws_ok('SELECT venture_cmd.admin_organisations(''56000000-0000-4000-8000-000000000003'')','42501','not permitted','admin revocation hides organisation overview');
RESET ROLE;
UPDATE venture_data.platform_admins SET active=true WHERE person_id='56000000-0000-4000-8000-000000000002';
UPDATE venture_data.people SET eligible_until=now()-interval '1 second' WHERE person_id='56000000-0000-4000-8000-000000000002';
SET LOCAL ROLE venture_gateway;
SELECT throws_ok('SELECT venture_cmd.admin_organisations(''56000000-0000-4000-8000-000000000003'')','42501','not permitted','expired administrator cannot list organisations');
RESET ROLE;
UPDATE venture_data.people SET eligible_until=now()+interval '1 day',active=false WHERE person_id='56000000-0000-4000-8000-000000000002';
SET LOCAL ROLE venture_gateway;
SELECT throws_ok('SELECT venture_cmd.admin_organisations(''56000000-0000-4000-8000-000000000003'')','42501','not permitted','inactive administrator cannot list organisations');
RESET ROLE;
SELECT ok(NOT has_table_privilege('venture_gateway','venture_data.organizations','SELECT'),'gateway cannot directly read organisation records');
SELECT * FROM finish();
ROLLBACK;
