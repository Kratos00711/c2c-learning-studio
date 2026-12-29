BEGIN;
SELECT plan(30);
INSERT INTO venture_data.organizations(org_id,active) VALUES('5a000000-0000-4000-8000-000000000001',true),('5a000000-0000-4000-8000-000000000002',true);
INSERT INTO venture_data.people(person_id,auth_subject,active,eligible_until) VALUES
 ('5a000000-0000-4000-8000-000000000011','5a000000-0000-4000-8000-000000000021',true,now()+interval '1 day'),
 ('5a000000-0000-4000-8000-000000000012','5a000000-0000-4000-8000-000000000022',true,now()+interval '1 day'),
 ('5a000000-0000-4000-8000-000000000013','5a000000-0000-4000-8000-000000000023',true,now()+interval '1 day');
INSERT INTO venture_data.org_members(org_id,person_id,active,can_author) VALUES('5a000000-0000-4000-8000-000000000001','5a000000-0000-4000-8000-000000000011',true,true);
INSERT INTO venture_data.courses(org_id,course_id,title) VALUES('5a000000-0000-4000-8000-000000000001','5a000000-0000-4000-8000-000000000031','Course');
INSERT INTO venture_data.course_staff(org_id,course_id,person_id) VALUES('5a000000-0000-4000-8000-000000000001','5a000000-0000-4000-8000-000000000031','5a000000-0000-4000-8000-000000000011');
INSERT INTO venture_data.enrollments(org_id,course_id,person_id,active) VALUES('5a000000-0000-4000-8000-000000000001','5a000000-0000-4000-8000-000000000031','5a000000-0000-4000-8000-000000000012',true);
INSERT INTO venture_data.course_lessons(org_id,course_id,lesson_id,title,content) VALUES('5a000000-0000-4000-8000-000000000001','5a000000-0000-4000-8000-000000000031','5a000000-0000-4000-8000-000000000041','Original','Original content');

SELECT ok(NOT has_function_privilege('anon','venture_cmd.student_course_lessons_v2(uuid,uuid,uuid)','EXECUTE'),'anon cannot read versioned lessons');
SELECT ok(NOT has_function_privilege('authenticated','venture_cmd.complete_lesson_revision(uuid,uuid,uuid,integer)','EXECUTE'),'authenticated client cannot bypass completion gateway');
SELECT ok(NOT has_table_privilege('venture_gateway','venture_data.lesson_revision_progress','SELECT'),'gateway cannot read version progress directly');
SELECT ok(NOT has_function_privilege('venture_gateway','venture_cmd.visible_lesson_revisions(uuid,uuid,uuid)','EXECUTE'),'gateway cannot invoke internal projection');
SET LOCAL ROLE venture_gateway;
SELECT is((venture_cmd.student_course_lessons_v2('5a000000-0000-4000-8000-000000000022','5a000000-0000-4000-8000-000000000001','5a000000-0000-4000-8000-000000000031')->0->>'version')::int,1,'original lesson is version one');
SELECT is(venture_cmd.complete_lesson_revision('5a000000-0000-4000-8000-000000000022','5a000000-0000-4000-8000-000000000001','5a000000-0000-4000-8000-000000000041',1),'completed','student self-marks version one');
SELECT is(venture_cmd.complete_lesson_revision('5a000000-0000-4000-8000-000000000022','5a000000-0000-4000-8000-000000000001','5a000000-0000-4000-8000-000000000041',1),'completed','version one completion retry is idempotent');
SELECT is((venture_cmd.student_course_progress_v2('5a000000-0000-4000-8000-000000000022','5a000000-0000-4000-8000-000000000001')->0->>'completedCount')::int,1,'version one progress counted');
SELECT venture_cmd.save_lesson_revision_draft('5a000000-0000-4000-8000-000000000021','5a000000-0000-4000-8000-000000000001','5a000000-0000-4000-8000-000000000041',1,0,'Version two','Updated content') AS draft \gset
SELECT is(venture_cmd.student_course_lessons_v2('5a000000-0000-4000-8000-000000000022','5a000000-0000-4000-8000-000000000001','5a000000-0000-4000-8000-000000000031')->0->>'content','Original content','draft remains private to authors');
SELECT is(venture_cmd.publish_lesson_revision('5a000000-0000-4000-8000-000000000021','5a000000-0000-4000-8000-000000000001','5a000000-0000-4000-8000-000000000041',1,1,'5a000000-0000-4000-8000-000000000051'),2,'author publishes version two');
SELECT is(venture_cmd.student_course_lessons_v2('5a000000-0000-4000-8000-000000000022','5a000000-0000-4000-8000-000000000001','5a000000-0000-4000-8000-000000000031')->0->>'content','Updated content','student sees newly published content');
SELECT is((venture_cmd.student_course_lessons_v2('5a000000-0000-4000-8000-000000000022','5a000000-0000-4000-8000-000000000001','5a000000-0000-4000-8000-000000000031')->0->>'version')::int,2,'student sees current version number');
SELECT is((venture_cmd.student_course_lessons_v2('5a000000-0000-4000-8000-000000000022','5a000000-0000-4000-8000-000000000001','5a000000-0000-4000-8000-000000000031')->0->>'completed')::boolean,false,'new version is not automatically self-marked');
SELECT is((venture_cmd.student_course_progress_v2('5a000000-0000-4000-8000-000000000022','5a000000-0000-4000-8000-000000000001')->0->>'completedCount')::int,0,'old mark does not count for current version');
SELECT is(venture_cmd.student_course_lessons('5a000000-0000-4000-8000-000000000022','5a000000-0000-4000-8000-000000000001','5a000000-0000-4000-8000-000000000031')->0->>'content','Original content','legacy course view remains version one');
SELECT is((venture_cmd.student_course_progress('5a000000-0000-4000-8000-000000000022','5a000000-0000-4000-8000-000000000001')->0->>'completedCount')::int,1,'legacy version one progress remains intact');
SELECT throws_ok('SELECT venture_cmd.complete_lesson_revision(''5a000000-0000-4000-8000-000000000022'',''5a000000-0000-4000-8000-000000000001'',''5a000000-0000-4000-8000-000000000041'',1)','55000','revision conflict','stale version cannot mark newer content complete');
SELECT is(venture_cmd.complete_lesson_revision('5a000000-0000-4000-8000-000000000022','5a000000-0000-4000-8000-000000000001','5a000000-0000-4000-8000-000000000041',2),'completed','student self-marks version two');
SELECT is(venture_cmd.complete_lesson_revision('5a000000-0000-4000-8000-000000000022','5a000000-0000-4000-8000-000000000001','5a000000-0000-4000-8000-000000000041',2),'completed','version two retry is idempotent');
SELECT is((venture_cmd.student_course_progress_v2('5a000000-0000-4000-8000-000000000022','5a000000-0000-4000-8000-000000000001')->0->>'completedCount')::int,1,'current version mark appears in progress');
RESET ROLE;
SELECT is((SELECT count(*)::int FROM venture_audit.lesson_revision_progress_events WHERE org_id='5a000000-0000-4000-8000-000000000001'),1,'version two mark creates one audit event');
SELECT is((SELECT count(*)::int FROM venture_audit.lesson_events WHERE org_id='5a000000-0000-4000-8000-000000000001'),1,'version one mark creates one legacy audit event');
SET LOCAL ROLE venture_gateway;
SELECT venture_cmd.save_lesson_revision_draft('5a000000-0000-4000-8000-000000000021','5a000000-0000-4000-8000-000000000001','5a000000-0000-4000-8000-000000000041',2,2,'Version three','Third content') AS draft3 \gset
SELECT is(venture_cmd.publish_lesson_revision('5a000000-0000-4000-8000-000000000021','5a000000-0000-4000-8000-000000000001','5a000000-0000-4000-8000-000000000041',2,3,'5a000000-0000-4000-8000-000000000052'),3,'author publishes version three');
SELECT is((venture_cmd.student_course_lessons_v2('5a000000-0000-4000-8000-000000000022','5a000000-0000-4000-8000-000000000001','5a000000-0000-4000-8000-000000000031')->0->>'completed')::boolean,false,'version three starts unmarked');
RESET ROLE;
SELECT is((SELECT count(*)::int FROM venture_data.lesson_revision_progress WHERE org_id='5a000000-0000-4000-8000-000000000001' AND version=2),1,'version two progress remains recorded');
SET LOCAL ROLE venture_gateway;
SELECT throws_ok('SELECT venture_cmd.complete_lesson_revision(''5a000000-0000-4000-8000-000000000022'',''5a000000-0000-4000-8000-000000000001'',''5a000000-0000-4000-8000-000000000041'',2)','55000','revision conflict','stale version two cannot mark version three');
SELECT is(venture_cmd.student_course_lessons_v2('5a000000-0000-4000-8000-000000000023','5a000000-0000-4000-8000-000000000001','5a000000-0000-4000-8000-000000000031'),'[]'::jsonb,'unenrolled person sees no versions');
SELECT is(venture_cmd.student_course_lessons_v2('5a000000-0000-4000-8000-000000000022','5a000000-0000-4000-8000-000000000002','5a000000-0000-4000-8000-000000000031'),'[]'::jsonb,'versioned lessons are tenant isolated');
RESET ROLE;
UPDATE venture_data.organizations SET active=false WHERE org_id='5a000000-0000-4000-8000-000000000001';
SET LOCAL ROLE venture_gateway;
SELECT is(venture_cmd.student_course_lessons_v2('5a000000-0000-4000-8000-000000000022','5a000000-0000-4000-8000-000000000001','5a000000-0000-4000-8000-000000000031'),'[]'::jsonb,'suspended organisation hides versioned lessons');
SELECT throws_ok('SELECT venture_cmd.complete_lesson_revision(''5a000000-0000-4000-8000-000000000022'',''5a000000-0000-4000-8000-000000000001'',''5a000000-0000-4000-8000-000000000041'',3)','42501','not permitted','suspension prevents marking completion');
RESET ROLE;
SELECT * FROM finish();
ROLLBACK;
