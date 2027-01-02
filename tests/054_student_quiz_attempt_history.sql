BEGIN;
SELECT plan(23);
\set org '95400000-0000-4000-8000-000000000001'
\set other_org '95400000-0000-4000-8000-000000000002'
\set pending_org '95400000-0000-4000-8000-000000000003'
\set course '95400000-0000-4000-8000-000000000004'
\set other_course '95400000-0000-4000-8000-000000000005'
\set learner '95400000-0000-4000-8000-000000000011'
\set other_learner '95400000-0000-4000-8000-000000000012'
\set inactive_learner '95400000-0000-4000-8000-000000000013'
\set question '95400000-0000-4000-8000-000000000021'

INSERT INTO venture_data.organizations(org_id,active,approval_state) VALUES
 (:'org',true,'approved'),(:'other_org',true,'approved'),(:'pending_org',true,'pending');
INSERT INTO venture_data.people(person_id,auth_subject,eligible_until) VALUES
 (:'learner',:'learner',clock_timestamp()+interval '1 day'),
 (:'other_learner',:'other_learner',clock_timestamp()+interval '1 day'),
 (:'inactive_learner',:'inactive_learner',clock_timestamp()+interval '1 day');
INSERT INTO venture_data.courses(org_id,course_id,title) VALUES
 (:'org',:'course','Attempt history course'),(:'other_org',:'other_course','Other tenant course'),
 (:'pending_org',:'course','Pending tenant course');
INSERT INTO venture_data.enrollments(org_id,course_id,person_id,active) VALUES
 (:'org',:'course',:'learner',true),(:'org',:'course',:'other_learner',true),
 (:'org',:'course',:'inactive_learner',false),(:'other_org',:'other_course',:'learner',true),
 (:'pending_org',:'course',:'learner',true);

INSERT INTO venture_data.quizzes(org_id,course_id,quiz_id,published)
 SELECT :'org',:'course',('95400000-0000-4000-8000-'||lpad((100+i)::text,12,'0'))::uuid,true
 FROM generate_series(1,27) AS i;
INSERT INTO venture_data.questions(org_id,quiz_id,question_id,prompt)
 SELECT :'org',quiz_id,:'question','private prompt' FROM venture_data.quizzes WHERE org_id=:'org';
INSERT INTO venture_data.studio_quizzes(org_id,quiz_id,question_id,title)
 SELECT :'org',quiz_id,:'question','History quiz '||row_number() OVER(ORDER BY quiz_id)
 FROM venture_data.quizzes WHERE org_id=:'org';
INSERT INTO venture_data.attempts(org_id,course_id,quiz_id,attempt_id,person_id,question_id,deadline,submitted_at,workflow_attempt)
 SELECT :'org',:'course',quiz_id,('95400000-0000-4000-8000-'||lpad((1000+row_number() OVER(ORDER BY quiz_id))::text,12,'0'))::uuid,
  :'learner',:'question',clock_timestamp()-(row_number() OVER(ORDER BY quiz_id)*interval '1 minute'),
  CASE WHEN row_number() OVER(ORDER BY quiz_id)::int%2=0 THEN clock_timestamp()-interval '30 seconds' ELSE NULL END,true
 FROM venture_data.quizzes WHERE org_id=:'org';

INSERT INTO venture_data.quizzes(org_id,course_id,quiz_id,published) VALUES
 (:'org',:'course','95400000-0000-4000-8000-000000000201',true),
 (:'other_org',:'other_course','95400000-0000-4000-8000-000000000202',true),
 (:'pending_org',:'course','95400000-0000-4000-8000-000000000203',true);
INSERT INTO venture_data.questions(org_id,quiz_id,question_id,prompt) VALUES
 (:'org','95400000-0000-4000-8000-000000000201',:'question','private prompt'),
 (:'other_org','95400000-0000-4000-8000-000000000202',:'question','other tenant prompt'),
 (:'pending_org','95400000-0000-4000-8000-000000000203',:'question','pending prompt');
INSERT INTO venture_data.studio_quizzes(org_id,quiz_id,question_id,title) VALUES
 (:'org','95400000-0000-4000-8000-000000000201',:'question','Other learner quiz'),
 (:'other_org','95400000-0000-4000-8000-000000000202',:'question','Other tenant quiz'),
 (:'pending_org','95400000-0000-4000-8000-000000000203',:'question','Pending quiz');
INSERT INTO venture_data.attempts(org_id,course_id,quiz_id,attempt_id,person_id,question_id,deadline,submitted_at,workflow_attempt) VALUES
 (:'org',:'course','95400000-0000-4000-8000-000000000201','95400000-0000-4000-8000-000000000301',:'other_learner',:'question',clock_timestamp()-interval '2 hours',clock_timestamp()-interval '90 minutes',true),
 (:'other_org',:'other_course','95400000-0000-4000-8000-000000000202','95400000-0000-4000-8000-000000000302',:'learner',:'question',clock_timestamp()-interval '2 hours',clock_timestamp()-interval '90 minutes',true),
 (:'pending_org',:'course','95400000-0000-4000-8000-000000000203','95400000-0000-4000-8000-000000000303',:'learner',:'question',clock_timestamp()-interval '2 hours',clock_timestamp()-interval '90 minutes',true);

SET LOCAL ROLE venture_gateway;
SELECT venture_cmd.student_quiz_attempt_history_page(:'learner',:'org',NULL,NULL) AS first_page \gset
SELECT is(jsonb_array_length(:'first_page'::jsonb->'attempts'),25,'first history page is bounded to 25 attempts');
SELECT ok(:'first_page'::jsonb->'nextAfter'<>'null'::jsonb,'more history exposes a keyset cursor');
SELECT is((:'first_page'::jsonb->'attempts'->0->>'status'),'closed','newest expired unfinished attempt is clearly closed');
SELECT is((:'first_page'::jsonb->'attempts'->1->>'status'),'submitted','submitted attempt status is visible');
SELECT ok((:'first_page'::jsonb->'attempts'->1->>'receipt') IS NOT NULL,'submitted attempt includes its own receipt');
SELECT ok(NOT (:'first_page'::jsonb->'attempts'->1 ? 'prompt') AND NOT (:'first_page'::jsonb->'attempts'->1 ? 'correctOptionId'),'history omits prompts and answer keys');
SELECT (:'first_page'::jsonb->'nextAfter'->>'deadline') AS after_deadline,
       (:'first_page'::jsonb->'nextAfter'->>'attemptId') AS after_attempt_id \gset
SELECT venture_cmd.student_quiz_attempt_history_page(:'learner',:'org',:'after_deadline'::timestamptz,:'after_attempt_id'::uuid) AS second_page \gset
SELECT is(jsonb_array_length(:'second_page'::jsonb->'attempts'),2,'next page returns only remaining own attempts');
SELECT is(:'second_page'::jsonb->'nextAfter','null'::jsonb,'final page has no continuation cursor');
SELECT is((SELECT count(DISTINCT item->>'attemptId') FROM jsonb_array_elements((:'first_page'::jsonb->'attempts')||(:'second_page'::jsonb->'attempts')) AS entry(item)),27::bigint,'keyset pages contain each owned attempt exactly once');
SELECT is(jsonb_array_length(venture_cmd.student_quiz_attempt_history_page(:'other_learner',:'org',NULL,NULL)->'attempts'),1,'another learner sees only their own attempt');
SELECT is((venture_cmd.student_quiz_attempt_history_page(:'other_learner',:'org',NULL,NULL)->'attempts'->0->>'title'),'Other learner quiz','other learner history resolves only its own quiz');
SELECT is(jsonb_array_length(venture_cmd.student_quiz_attempt_history_page(:'learner',:'other_org',NULL,NULL)->'attempts'),1,'same learner sees only attempts in requested organisation');
SELECT is((venture_cmd.student_quiz_attempt_history_page(:'learner',:'other_org',NULL,NULL)->'attempts'->0->>'title'),'Other tenant quiz','tenant query returns only its matching quiz');
SELECT is(jsonb_array_length(venture_cmd.student_quiz_attempt_history_page(:'inactive_learner',:'org',NULL,NULL)->'attempts'),0,'inactive enrollment hides previous attempts');
SELECT is(jsonb_array_length(venture_cmd.student_quiz_attempt_history_page('95400000-0000-4000-8000-000000000099',:'org',NULL,NULL)->'attempts'),0,'unknown subject receives an empty history');
SELECT throws_ok(format('SELECT venture_cmd.student_quiz_attempt_history_page(%L,%L,NULL,%L)',:'learner',:'org',:'after_attempt_id'),'22023',NULL,'partial cursor is rejected');
SELECT throws_ok(format('SELECT venture_cmd.student_quiz_attempt_history_page(%L,%L,NULL,NULL)',:'learner','95400000-0000-4000-8000-000000000003'),'42501',NULL,'pending organisation is denied');
SELECT ok(has_function_privilege('venture_gateway','venture_cmd.student_quiz_attempt_history_page(uuid,uuid,timestamptz,uuid)','EXECUTE'),'server gateway can invoke the fixed history command');
SELECT ok(NOT has_function_privilege('anon','venture_cmd.student_quiz_attempt_history_page(uuid,uuid,timestamptz,uuid)','EXECUTE'),'anonymous role cannot invoke history');
SELECT ok(NOT has_function_privilege('authenticated','venture_cmd.student_quiz_attempt_history_page(uuid,uuid,timestamptz,uuid)','EXECUTE'),'browser role cannot invoke history');
SELECT ok(NOT has_table_privilege('venture_gateway',(SELECT relation.oid FROM pg_catalog.pg_class relation JOIN pg_catalog.pg_namespace namespace ON namespace.oid=relation.relnamespace WHERE namespace.nspname='venture_data' AND relation.relname='attempts'),'SELECT'),'gateway has no direct attempt-table access');
RESET ROLE;

UPDATE venture_data.enrollments SET active=false WHERE org_id=:'org' AND course_id=:'course' AND person_id=:'learner';
SET LOCAL ROLE venture_gateway;
SELECT is(jsonb_array_length(venture_cmd.student_quiz_attempt_history_page(:'learner',:'org',NULL,NULL)->'attempts'),0,'revoked enrollment clears access to prior attempts');
RESET ROLE;
SELECT is(obj_description(to_regprocedure('venture_cmd.student_quiz_attempt_history_page(uuid,uuid,timestamptz,uuid)'),'pg_proc'),'venture synthetic private paged student quiz attempt history 20270115000000','history records its migration marker');
SELECT * FROM finish();
ROLLBACK;
