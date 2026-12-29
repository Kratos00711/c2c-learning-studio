BEGIN;
SELECT plan(33);
INSERT INTO venture_data.organizations(org_id,active) VALUES('63000000-0000-4000-8000-000000000001',true),('63000000-0000-4000-8000-000000000002',true);
INSERT INTO venture_data.people(person_id,auth_subject,active,eligible_until) VALUES
 ('63000000-0000-4000-8000-000000000011','63000000-0000-4000-8000-000000000021',true,now()+interval '1 day'),
 ('63000000-0000-4000-8000-000000000012','63000000-0000-4000-8000-000000000022',true,now()+interval '1 day'),
 ('63000000-0000-4000-8000-000000000013','63000000-0000-4000-8000-000000000023',true,now()+interval '1 day'),
 ('63000000-0000-4000-8000-000000000014','63000000-0000-4000-8000-000000000024',true,now()+interval '1 day');
INSERT INTO venture_data.org_members(org_id,person_id,active,can_author) VALUES
 ('63000000-0000-4000-8000-000000000001','63000000-0000-4000-8000-000000000011',true,true);
INSERT INTO venture_data.courses(org_id,course_id,title) VALUES
 ('63000000-0000-4000-8000-000000000001','63000000-0000-4000-8000-000000000031','Quiz course');
INSERT INTO venture_data.course_staff(org_id,course_id,person_id) VALUES
 ('63000000-0000-4000-8000-000000000001','63000000-0000-4000-8000-000000000031','63000000-0000-4000-8000-000000000011');
INSERT INTO venture_data.enrollments(org_id,course_id,person_id,active) VALUES
 ('63000000-0000-4000-8000-000000000001','63000000-0000-4000-8000-000000000031','63000000-0000-4000-8000-000000000012',true),
 ('63000000-0000-4000-8000-000000000001','63000000-0000-4000-8000-000000000031','63000000-0000-4000-8000-000000000013',true);

SELECT ok(NOT has_function_privilege('anon','venture_cmd.student_quiz_attempt_status(uuid,uuid)','EXECUTE'),'anonymous cannot read quiz status directly');
SELECT ok(NOT has_function_privilege('authenticated','venture_cmd.student_quiz_attempt_status(uuid,uuid)','EXECUTE'),'authenticated client cannot read status directly');
SELECT ok(NOT has_table_privilege('venture_gateway','venture_data.attempts','SELECT'),'gateway cannot read attempts directly');
SET LOCAL ROLE venture_gateway;
SELECT venture_cmd.create_studio_quiz('63000000-0000-4000-8000-000000000021','63000000-0000-4000-8000-000000000001','63000000-0000-4000-8000-000000000031','Quiz','Question',ARRAY['A','B'],0) AS quiz_id \gset
SELECT is(venture_cmd.student_quiz_attempt_status('63000000-0000-4000-8000-000000000022','63000000-0000-4000-8000-000000000001')->0->>'status','not_started','new quiz is not started');
SELECT is(venture_cmd.student_quiz_attempt_status('63000000-0000-4000-8000-000000000022','63000000-0000-4000-8000-000000000001')->0->>'receipt',NULL::text,'unstarted quiz has no receipt');
SELECT is(venture_cmd.student_quiz_attempt_status('63000000-0000-4000-8000-000000000022','63000000-0000-4000-8000-000000000001')->0->>'deadline',NULL::text,'unstarted quiz has no deadline');
SELECT is((SELECT array_agg(key ORDER BY key) FROM jsonb_object_keys(venture_cmd.student_quiz_attempt_status('63000000-0000-4000-8000-000000000022','63000000-0000-4000-8000-000000000001')->0) key),ARRAY['courseTitle','deadline','quizId','receipt','serverTime','status','submittedAt','title'],'only intended metadata is returned');
SELECT is(jsonb_array_length(venture_cmd.student_quiz_attempt_status('63000000-0000-4000-8000-000000000022','63000000-0000-4000-8000-000000000001')),1,'enrolled published quiz listed');
SELECT is(venture_cmd.student_quiz_attempt_status('63000000-0000-4000-8000-000000000022','63000000-0000-4000-8000-000000000002'),'[]'::jsonb,'quiz status is tenant isolated');
SELECT is(venture_cmd.student_quiz_attempt_status('63000000-0000-4000-8000-000000000024','63000000-0000-4000-8000-000000000001'),'[]'::jsonb,'unenrolled person sees no quiz status');
RESET ROLE;
UPDATE venture_data.quizzes SET published=false WHERE org_id='63000000-0000-4000-8000-000000000001' AND quiz_id=:'quiz_id'::uuid;
SET LOCAL ROLE venture_gateway;
SELECT is(venture_cmd.student_quiz_attempt_status('63000000-0000-4000-8000-000000000022','63000000-0000-4000-8000-000000000001'),'[]'::jsonb,'unpublished quiz is hidden');
RESET ROLE;
UPDATE venture_data.quizzes SET published=true WHERE org_id='63000000-0000-4000-8000-000000000001' AND quiz_id=:'quiz_id'::uuid;
SET LOCAL ROLE venture_gateway;
SELECT is(venture_cmd.student_quiz_attempt_status('63000000-0000-4000-8000-000000000023','63000000-0000-4000-8000-000000000001')->0->>'status','not_started','second learner has independent status');
SELECT (r->>'attemptId')::uuid AS attempt_id,(r->'options'->0->>'optionId')::uuid AS option_id FROM (SELECT venture_cmd.start_studio_quiz('63000000-0000-4000-8000-000000000022','63000000-0000-4000-8000-000000000001',:'quiz_id'::uuid) AS r) started \gset
SELECT ok(:'attempt_id'::uuid IS NOT NULL,'learner starts a real attempt');
SELECT is((venture_cmd.start_studio_quiz_v2('63000000-0000-4000-8000-000000000022','63000000-0000-4000-8000-000000000001',:'quiz_id'::uuid)->>'attemptId')::uuid,:'attempt_id'::uuid,'versioned start reuses the existing attempt');
SELECT ok(venture_cmd.start_studio_quiz_v2('63000000-0000-4000-8000-000000000022','63000000-0000-4000-8000-000000000001',:'quiz_id'::uuid)->>'serverTime' IS NOT NULL,'versioned start supplies server time');
SELECT is(venture_cmd.student_quiz_attempt_status('63000000-0000-4000-8000-000000000022','63000000-0000-4000-8000-000000000001')->0->>'status','in_progress','started attempt is in progress');
SELECT ok(venture_cmd.student_quiz_attempt_status('63000000-0000-4000-8000-000000000022','63000000-0000-4000-8000-000000000001')->0->>'deadline' IS NOT NULL,'in-progress attempt has deadline');
SELECT is(venture_cmd.student_quiz_attempt_status('63000000-0000-4000-8000-000000000022','63000000-0000-4000-8000-000000000001')->0->>'receipt',NULL::text,'unsubmitted attempt has no receipt');
SELECT is(venture_cmd.student_quiz_attempt_status('63000000-0000-4000-8000-000000000023','63000000-0000-4000-8000-000000000001')->0->>'status','not_started','other learner does not see this attempt');
RESET ROLE;
UPDATE venture_data.attempts SET deadline=clock_timestamp()-interval '1 second' WHERE org_id='63000000-0000-4000-8000-000000000001' AND attempt_id=:'attempt_id'::uuid;
SET LOCAL ROLE venture_gateway;
SELECT is(venture_cmd.student_quiz_attempt_status('63000000-0000-4000-8000-000000000022','63000000-0000-4000-8000-000000000001')->0->>'status','closed','expired attempt is closed');
SELECT is(venture_cmd.student_quiz_attempt_status('63000000-0000-4000-8000-000000000022','63000000-0000-4000-8000-000000000001')->0->>'receipt',NULL::text,'closed unsubmitted attempt has no receipt');
SELECT is((venture_cmd.start_studio_quiz('63000000-0000-4000-8000-000000000022','63000000-0000-4000-8000-000000000001',:'quiz_id'::uuid)->>'attemptId')::uuid,:'attempt_id'::uuid,'reopening does not create a new attempt');
RESET ROLE;
UPDATE venture_data.attempts SET deadline=clock_timestamp()+interval '5 minutes' WHERE org_id='63000000-0000-4000-8000-000000000001' AND attempt_id=:'attempt_id'::uuid;
SET LOCAL ROLE venture_gateway;
SELECT is(venture_cmd.submit_answer('63000000-0000-4000-8000-000000000022','63000000-0000-4000-8000-000000000001',:'attempt_id'::uuid,:'option_id'::uuid),:'attempt_id'::uuid,'submission returns existing receipt');
SELECT is(venture_cmd.student_quiz_attempt_status('63000000-0000-4000-8000-000000000022','63000000-0000-4000-8000-000000000001')->0->>'status','submitted','submitted status persists');
SELECT is((venture_cmd.start_studio_quiz_v2('63000000-0000-4000-8000-000000000022','63000000-0000-4000-8000-000000000001',:'quiz_id'::uuid)->>'submitted')::boolean,true,'versioned start retains submitted status');
SELECT ok(venture_cmd.student_quiz_attempt_status('63000000-0000-4000-8000-000000000022','63000000-0000-4000-8000-000000000001')->0->>'submittedAt' IS NOT NULL,'submission timestamp is present');
SELECT is((venture_cmd.student_quiz_attempt_status('63000000-0000-4000-8000-000000000022','63000000-0000-4000-8000-000000000001')->0->>'receipt')::uuid,:'attempt_id'::uuid,'receipt is the learner own attempt');
SELECT ok(NOT ((venture_cmd.student_quiz_attempt_status('63000000-0000-4000-8000-000000000022','63000000-0000-4000-8000-000000000001')->0) ?| ARRAY['score','optionId','answer','correctIndex']),'status does not reveal answer or grade');
RESET ROLE;
UPDATE venture_data.enrollments SET active=false WHERE person_id='63000000-0000-4000-8000-000000000012';
SET LOCAL ROLE venture_gateway;
SELECT is(venture_cmd.student_quiz_attempt_status('63000000-0000-4000-8000-000000000022','63000000-0000-4000-8000-000000000001'),'[]'::jsonb,'revoked enrollment hides status');
RESET ROLE;
UPDATE venture_data.enrollments SET active=true WHERE person_id='63000000-0000-4000-8000-000000000012';
UPDATE venture_data.people SET active=false WHERE person_id='63000000-0000-4000-8000-000000000012';
SET LOCAL ROLE venture_gateway;
SELECT is(venture_cmd.student_quiz_attempt_status('63000000-0000-4000-8000-000000000022','63000000-0000-4000-8000-000000000001'),'[]'::jsonb,'inactive learner sees no status');
RESET ROLE;
UPDATE venture_data.people SET active=true WHERE person_id='63000000-0000-4000-8000-000000000012';
UPDATE venture_data.organizations SET active=false WHERE org_id='63000000-0000-4000-8000-000000000001';
SET LOCAL ROLE venture_gateway;
SELECT is(venture_cmd.student_quiz_attempt_status('63000000-0000-4000-8000-000000000022','63000000-0000-4000-8000-000000000001'),'[]'::jsonb,'suspended organisation hides status');
RESET ROLE;
UPDATE venture_data.organizations SET active=true WHERE org_id='63000000-0000-4000-8000-000000000001';
SET LOCAL ROLE venture_gateway;
SELECT is(venture_cmd.student_quiz_attempt_status('63000000-0000-4000-8000-000000000021','63000000-0000-4000-8000-000000000001'),'[]'::jsonb,'staff without enrollment sees no learner status');
SELECT is(venture_cmd.student_quiz_attempt_status('63000000-0000-4000-8000-000000000023','63000000-0000-4000-8000-000000000001')->0->>'status','not_started','other learner status stays private after submission');
RESET ROLE;
SELECT * FROM finish();
ROLLBACK;
