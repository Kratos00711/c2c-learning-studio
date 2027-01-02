BEGIN;
SELECT plan(20);
\set org '9b000000-0000-4000-8000-000000000001'
\set other_org '9b000000-0000-4000-8000-000000000002'
\set course '9b000000-0000-4000-8000-000000000031'
\set author '9b000000-0000-4000-8000-000000000011'
\set learner '9b000000-0000-4000-8000-000000000012'
\set learner_subject '9b000000-0000-4000-8000-000000000022'
\set other_learner '9b000000-0000-4000-8000-000000000013'
\set other_subject '9b000000-0000-4000-8000-000000000023'
\set expired '9b000000-0000-4000-8000-000000000014'
\set expired_subject '9b000000-0000-4000-8000-000000000024'
\set root_lab '9b000000-0000-4004-8000-000000000001'
\set edition_lab '9b000000-0000-4004-8000-000000000028'
\set source_id '9b000000-0000-4005-8000-000000000028'

INSERT INTO venture_data.organizations(org_id) VALUES(:'org'),(:'other_org');
INSERT INTO venture_data.people(person_id,auth_subject,eligible_until) VALUES
 (:'author',:'author',now()+interval '1 day'),
 (:'learner',:'learner_subject',now()+interval '1 day'),
 (:'other_learner',:'other_subject',now()+interval '1 day'),
 (:'expired',:'expired_subject',now()-interval '1 minute');
INSERT INTO venture_data.courses(org_id,course_id,title) VALUES(:'org',:'course','Lab history course');
INSERT INTO venture_data.enrollments(org_id,course_id,person_id) VALUES
 (:'org',:'course',:'learner'),(:'org',:'course',:'other_learner'),(:'org',:'course',:'expired');
INSERT INTO venture_data.text_labs(org_id,course_id,lab_id,title,instructions)
 SELECT :'org',:'course',('9b000000-0000-4004-8000-'||lpad(n::text,12,'0'))::uuid,'Lab '||n,'Instructions'
 FROM generate_series(1,27) n;
INSERT INTO venture_data.text_labs(org_id,course_id,lab_id,title,instructions)
 VALUES(:'org',:'course',:'edition_lab','Lab 1 edition 2','Revised instructions');
INSERT INTO venture_data.lab_published_revisions(org_id,course_id,lab_id,version,edition_lab_id,draft_version,request_id,published_by)
 VALUES(:'org',:'course',:'root_lab',2,:'edition_lab',1,'9b000000-0000-4000-8000-000000000061',:'author');
INSERT INTO venture_data.text_lab_submissions(org_id,course_id,lab_id,person_id,submission_id,content,submitted_at)
 SELECT :'org',:'course',('9b000000-0000-4004-8000-'||lpad(n::text,12,'0'))::uuid,:'learner',
  ('9b000000-0000-4005-8000-'||lpad(n::text,12,'0'))::uuid,'source '||n,timestamptz '2027-01-08 00:00:00+00'
 FROM generate_series(1,27) n;
INSERT INTO venture_data.text_lab_submissions(org_id,course_id,lab_id,person_id,submission_id,content,submitted_at)
 VALUES(:'org',:'course',:'edition_lab',:'learner',:'source_id','edition two source',timestamptz '2027-01-08 00:00:00+00');

SELECT ok(has_function_privilege('venture_gateway','venture_cmd.student_lab_submission_history_page(uuid,uuid,timestamptz,uuid)','EXECUTE'),'gateway can call the scoped student history page');
SELECT ok(NOT has_function_privilege('anon','venture_cmd.student_lab_submission_history_page(uuid,uuid,timestamptz,uuid)','EXECUTE'),'anonymous role cannot call student history');
SELECT ok(NOT has_function_privilege('authenticated','venture_cmd.student_lab_submission_history_page(uuid,uuid,timestamptz,uuid)','EXECUTE'),'authenticated Data API role cannot call student history directly');
SELECT ok(NOT has_table_privilege('venture_gateway','venture_data.text_lab_submissions','SELECT'),'gateway cannot read submission source tables directly');
SET LOCAL ROLE venture_gateway;
SELECT is(jsonb_array_length(venture_cmd.student_lab_submission_history_page(:'learner_subject',:'org',NULL,NULL)->'submissions'),25,'history page is bounded to 25 submissions');
SELECT is(venture_cmd.student_lab_submission_history_page(:'learner_subject',:'org',NULL,NULL)->'submissions'->0->>'submissionId',:'source_id','equal timestamps use the submission UUID as a stable descending tie-breaker');
SELECT is(venture_cmd.student_lab_submission_history_page(:'learner_subject',:'org',NULL,NULL)->'submissions'->0->>'labId',:'edition_lab','history row identifies the submitted edition');
SELECT is(venture_cmd.student_lab_submission_history_page(:'learner_subject',:'org',NULL,NULL)->'submissions'->0->>'rootLabId',:'root_lab','history row identifies the immutable lab family');
SELECT is(venture_cmd.student_lab_submission_history_page(:'learner_subject',:'org',NULL,NULL)->'submissions'->0->>'edition','2','history row identifies edition version');
SELECT ok(NOT(venture_cmd.student_lab_submission_history_page(:'learner_subject',:'org',NULL,NULL)->'submissions'->0 ? 'content'),'history page contains metadata only');
SELECT ok(venture_cmd.student_lab_submission_history_page(:'learner_subject',:'org',NULL,NULL)->'nextAfter' IS NOT NULL,'first page returns a cursor');
SELECT is(jsonb_array_length(venture_cmd.student_lab_submission_history_page(:'learner_subject',:'org',
 (venture_cmd.student_lab_submission_history_page(:'learner_subject',:'org',NULL,NULL)->'nextAfter'->>'submittedAt')::timestamptz,
 (venture_cmd.student_lab_submission_history_page(:'learner_subject',:'org',NULL,NULL)->'nextAfter'->>'submissionId')::uuid)->'submissions'),3,'continuation returns the remaining submissions');
SELECT is(venture_cmd.student_lab_submission_history_page(:'learner_subject',:'org',
 (venture_cmd.student_lab_submission_history_page(:'learner_subject',:'org',NULL,NULL)->'nextAfter'->>'submittedAt')::timestamptz,
 (venture_cmd.student_lab_submission_history_page(:'learner_subject',:'org',NULL,NULL)->'nextAfter'->>'submissionId')::uuid)->'submissions'->0->>'submissionId','9b000000-0000-4005-8000-000000000003','cursor continuation starts strictly after the prior page boundary');
SELECT is(venture_cmd.student_lab_submission_history_page(:'learner_subject',:'org',
 (venture_cmd.student_lab_submission_history_page(:'learner_subject',:'org',NULL,NULL)->'nextAfter'->>'submittedAt')::timestamptz,
 (venture_cmd.student_lab_submission_history_page(:'learner_subject',:'org',NULL,NULL)->'nextAfter'->>'submissionId')::uuid)->'nextAfter','null'::jsonb,'final history page has no next cursor');
SELECT is(venture_cmd.student_lab_submission_history_page(:'other_subject',:'org',NULL,NULL)->'submissions','[]'::jsonb,'another enrolled learner cannot see this learner history');
SELECT is(venture_cmd.student_lab_submission_history_page(:'learner_subject',:'other_org',NULL,NULL)->'submissions','[]'::jsonb,'history is tenant scoped');
SELECT is(venture_cmd.student_lab_submission_history_page(:'expired_subject',:'org',NULL,NULL)->'submissions','[]'::jsonb,'expired identity cannot read submission history');
SELECT throws_ok(format('SELECT venture_cmd.student_lab_submission_history_page(%L,%L,%L,NULL)',:'learner_subject',:'org',now()),'22023','invalid lab submission cursor','partial history cursor is rejected');
SELECT is(venture_cmd.student_lab_submission(:'learner_subject',:'org',:'edition_lab')->>'content','edition two source','learner can open their own historic edition source through the existing scoped receipt command');
SELECT is(venture_cmd.student_lab_submission(:'other_subject',:'org',:'edition_lab'),NULL::jsonb,'another learner cannot retrieve the source');
RESET ROLE;
SELECT * FROM finish();
ROLLBACK;
