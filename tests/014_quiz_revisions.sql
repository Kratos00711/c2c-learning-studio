BEGIN;
SELECT plan(34);
\set org '64000000-0000-4000-8000-000000000001'
\set other_org '64000000-0000-4000-8000-000000000002'
\set course '64000000-0000-4000-8000-000000000003'
\set author '64000000-0000-4000-8000-000000000011'
\set learner '64000000-0000-4000-8000-000000000012'
\set quiz '64000000-0000-4000-8000-000000000031'
\set question '64000000-0000-4000-8000-000000000041'
\set request '64000000-0000-4000-8000-000000000061'
INSERT INTO venture_data.organizations(org_id) VALUES (:'org'),(:'other_org');
INSERT INTO venture_data.people(person_id,auth_subject,eligible_until) VALUES (:'author',:'author',now()+interval '1 day'),(:'learner',:'learner',now()+interval '1 day');
INSERT INTO venture_data.org_members(org_id,person_id,can_author) VALUES (:'org',:'author',true);
INSERT INTO venture_data.courses(org_id,course_id,title) VALUES (:'org',:'course','Versioned quiz course');
INSERT INTO venture_data.course_staff(org_id,course_id,person_id) VALUES (:'org',:'course',:'author');
INSERT INTO venture_data.enrollments(org_id,course_id,person_id) VALUES (:'org',:'course',:'learner');
INSERT INTO venture_data.quizzes VALUES (:'org',:'course',:'quiz',true);
INSERT INTO venture_data.questions VALUES (:'org',:'quiz',:'question','Original question');
INSERT INTO venture_data.options VALUES
 (:'org',:'quiz',:'question','64000000-0000-4000-8000-000000000051','Original A'),
 (:'org',:'quiz',:'question','64000000-0000-4000-8000-000000000052','Original B');
INSERT INTO venture_secret.answer_keys VALUES (:'org',:'quiz',:'question','64000000-0000-4000-8000-000000000051');
INSERT INTO venture_data.studio_quizzes VALUES (:'org',:'quiz',:'question','Original quiz');
SELECT ok(NOT has_function_privilege('anon','venture_cmd.quiz_revision_state(uuid,uuid,uuid)','EXECUTE'),'anonymous clients cannot read quiz editor');
SELECT ok(NOT has_table_privilege('venture_gateway','venture_secret.answer_keys','SELECT'),'gateway cannot read answer keys directly');
SELECT ok(NOT has_table_privilege('venture_author','venture_data.questions','UPDATE'),'editor owner cannot overwrite published questions');
SELECT ok(NOT has_table_privilege('venture_author','venture_data.quiz_published_revisions','UPDATE'),'edition records are append only for editor role');
SELECT ok(NOT has_function_privilege('venture_gateway','venture_cmd.lock_quiz_revision_author(uuid,uuid,uuid)','EXECUTE'),'internal quiz lock helper is not a gateway command');
SET LOCAL ROLE venture_gateway;
SELECT is((venture_cmd.quiz_revision_state(:'author',:'org',:'quiz')->>'version')::int,1,'original quiz is edition one');
SELECT is(venture_cmd.quiz_revision_state(:'author',:'org',:'quiz')->'published'->'options'->>0,'Original A','editor reads original ordered options');
SELECT throws_ok(format('SELECT venture_cmd.quiz_revision_state(%L,%L,%L)',:'learner',:'org',:'quiz'),'42501','not permitted','learner cannot read correct answers through editor');
SELECT throws_ok(format('SELECT venture_cmd.quiz_revision_state(%L,%L,%L)',:'author',:'other_org',:'quiz'),'42501','not permitted','editor denies another tenant');
SELECT venture_cmd.start_studio_quiz(:'learner',:'org',:'quiz')->>'attemptId' AS original_attempt \gset
SELECT is(venture_cmd.save_quiz_revision_draft(:'author',:'org',:'quiz',0,'Edition two','Updated question',ARRAY['New A','New B'],1),1,'first saved draft advances the counter');
SELECT is(venture_cmd.save_quiz_revision_draft(:'author',:'org',:'quiz',0,'Edition two','Updated question',ARRAY['New A','New B'],1),1,'identical save retry returns the same counter');
SELECT throws_ok(format('SELECT venture_cmd.save_quiz_revision_draft(%L,%L,%L,0,''Changed'',''Question'',ARRAY[''A'',''B''],0)',:'author',:'org',:'quiz'),'55000','quiz draft changed','stale changed save cannot overwrite shared draft');
SELECT is(jsonb_array_length(venture_cmd.student_quiz_attempt_status_v3(:'learner',:'org')),1,'draft is absent from learner list');
SELECT venture_cmd.publish_quiz_revision(:'author',:'org',:'quiz',1,:'request') AS publication \gset
SELECT is((:'publication'::jsonb->>'version')::int,2,'publication creates edition two');
SELECT isnt(:'publication'::jsonb->>'quizId',:'quiz','new edition has a separate immutable quiz ID');
SELECT is(venture_cmd.publish_quiz_revision(:'author',:'org',:'quiz',1,:'request'),:'publication'::jsonb,'publish retry returns the same edition');
SELECT throws_ok(format('SELECT venture_cmd.publish_quiz_revision(%L,%L,%L,1,gen_random_uuid())',:'author',:'org',:'quiz'),'55000','quiz draft changed','a consumed draft cannot be published again');
SELECT throws_ok(format('SELECT venture_cmd.publish_quiz_revision(%L,%L,%L,2,%L)',:'author',:'org',:'quiz',:'request'),'55000','publish request changed','changed payload cannot reuse publication ID');
SELECT is(venture_cmd.quiz_revision_state(:'author',:'org',:'quiz')->'draft','null'::jsonb,'published draft is tombstoned');
SELECT is((venture_cmd.quiz_revision_state(:'author',:'org',:'quiz')->>'draftVersion')::int,2,'publication advances the draft counter to prevent ABA');
SELECT is(venture_cmd.start_studio_quiz(:'learner',:'org',:'quiz')->>'attemptId',:'original_attempt','original attempt receipt is preserved');
SELECT is(venture_cmd.start_studio_quiz(:'learner',:'org',:'quiz')->>'prompt','Original question','original attempt keeps its original prompt');
SELECT is(venture_cmd.submit_answer(:'learner',:'org',:'original_attempt','64000000-0000-4000-8000-000000000051')::text,:'original_attempt','in-flight original attempt can submit after another edition publishes');
SELECT isnt(venture_cmd.start_studio_quiz(:'learner',:'org',(:'publication'::jsonb->>'quizId')::uuid)->>'attemptId',:'original_attempt','new edition has a distinct attempt');
SELECT is(jsonb_array_length(venture_cmd.student_quiz_attempt_status_v3(:'learner',:'org')),2,'existing editions remain available explicitly');
SELECT ok(NOT jsonb_path_exists(venture_cmd.student_quiz_attempt_status_v3(:'learner',:'org'),'$.**.correct'),'learner edition metadata never includes correct answers');
SELECT is(venture_cmd.quiz_revision_history(:'author',:'org',:'quiz',2)->'versions'->0->>'version','1','history cursor reaches original edition');
SELECT throws_ok(format('SELECT venture_cmd.save_quiz_revision_draft(%L,%L,%L,2,''Invalid'',''Question'',ARRAY[''A'','' A ''],0)',:'author',:'org',:'quiz'),'22023','invalid quiz draft','trimmed duplicate options are rejected');
DO $$ DECLARE v int; BEGIN
 FOR n IN 3..23 LOOP
  v:=venture_cmd.save_quiz_revision_draft('64000000-0000-4000-8000-000000000011','64000000-0000-4000-8000-000000000001','64000000-0000-4000-8000-000000000031',2*(n-2),'Quiz '||n,'Question '||n,ARRAY['A','B'],0);
  PERFORM venture_cmd.publish_quiz_revision('64000000-0000-4000-8000-000000000011','64000000-0000-4000-8000-000000000001','64000000-0000-4000-8000-000000000031',v,gen_random_uuid());
 END LOOP;
END $$;
SELECT is(jsonb_array_length(venture_cmd.quiz_revision_history(:'author',:'org',:'quiz',NULL)->'versions'),20,'history page is bounded at twenty editions');
SELECT is((venture_cmd.quiz_revision_history(:'author',:'org',:'quiz',NULL)->>'nextBeforeVersion')::int,4,'history cursor is the oldest displayed edition');
SELECT is(jsonb_array_length(venture_cmd.quiz_revision_history(:'author',:'org',:'quiz',4)->'versions'),3,'older history reaches all remaining editions');
RESET ROLE;
SELECT is((SELECT correct_option_id::text FROM venture_secret.answer_keys WHERE org_id=:'org' AND quiz_id=:'quiz'),'64000000-0000-4000-8000-000000000051','original answer key stays unchanged');
SELECT ok((SELECT score=1 FROM venture_secret.graded_answers WHERE org_id=:'org' AND attempt_id=:'original_attempt'),'original in-flight answer is graded against its original key');
UPDATE venture_data.org_members SET can_author=false WHERE org_id=:'org';
SET LOCAL ROLE venture_gateway;
SELECT throws_ok(format('SELECT venture_cmd.quiz_revision_state(%L,%L,%L)',:'author',:'org',:'quiz'),'42501','not permitted','editor rechecks author revocation');
RESET ROLE;
SELECT * FROM finish();
ROLLBACK;
