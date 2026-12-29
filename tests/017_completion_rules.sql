BEGIN;
SELECT plan(40);
\set org '67000000-0000-4000-8000-000000000001'
\set other '67000000-0000-4000-8000-000000000002'
\set course '67000000-0000-4000-8000-000000000003'
\set course2 '67000000-0000-4000-8000-000000000004'
\set author '67000000-0000-4000-8000-000000000011'
\set learner '67000000-0000-4000-8000-000000000012'
\set request '67000000-0000-4000-8000-000000000021'
INSERT INTO venture_data.organizations(org_id) VALUES (:'org'),(:'other');
INSERT INTO venture_data.people(person_id,auth_subject,eligible_until) VALUES (:'author',:'author',now()+interval '1 day'),(:'learner',:'learner',now()+interval '1 day');
INSERT INTO venture_data.org_members(org_id,person_id,can_author) VALUES (:'org',:'author',true);
INSERT INTO venture_data.courses(org_id,course_id,title) VALUES (:'org',:'course','Completion rules'),(:'org',:'course2','Other course');
INSERT INTO venture_data.course_staff(org_id,course_id,person_id) VALUES (:'org',:'course',:'author'),(:'org',:'course2',:'author');
INSERT INTO venture_data.enrollments(org_id,course_id,person_id) VALUES (:'org',:'course',:'learner');
SET LOCAL ROLE venture_gateway;
SELECT venture_cmd.create_studio_quiz(:'author',:'org',:'course','Required quiz','Question',ARRAY['A','B'],0) AS quiz \gset
SELECT venture_cmd.create_text_lab(:'author',:'org',:'course','Required lab','Instructions') AS lab \gset
SELECT venture_cmd.create_text_lab(:'author',:'org',:'course2','Wrong course lab','Instructions') AS lab2 \gset
SELECT jsonb_build_object('quizzes',jsonb_build_array(jsonb_build_object('assessmentId',:'quiz','minimumScore',100)),'labs',jsonb_build_array(jsonb_build_object('assessmentId',:'lab','minimumScore',60))) AS rules \gset
SELECT is(venture_cmd.course_completion_policy(:'author',:'org',:'course'),NULL::jsonb,'no implicit completion policy exists');
SELECT is(venture_cmd.student_completion_policy(:'learner',:'org',:'course'),NULL::jsonb,'enrolled learner sees no rules before publication');
SELECT venture_cmd.publish_completion_policy(:'author',:'org',:'course',0,:'request',:'rules') AS first \gset
SELECT is((:'first'::jsonb->>'version')::int,1,'first rules version is one');
SELECT is(:'first'::jsonb->'quizzes'->0->>'assessmentId',:'quiz','rules pin exact quiz edition ID');
SELECT is((:'first'::jsonb->'labs'->0->>'minimumScore')::int,60,'lab threshold is stored');
SELECT is(:'first'::jsonb->'quizzes'->0->>'title','Required quiz','publication snapshots display title');
SELECT is(venture_cmd.publish_completion_policy(:'author',:'org',:'course',0,:'request',:'rules'),:'first'::jsonb,'same nonce payload retries return original publication');
SELECT is(venture_cmd.student_completion_policy(:'learner',:'org',:'course'),:'first'::jsonb,'student reads safe criteria without answers or private cases');
SELECT throws_ok(format('SELECT venture_cmd.publish_completion_policy(%L,%L,%L,0,%L,%L)',:'author',:'org',:'course',gen_random_uuid(),:'rules'),'55000','completion policy conflict','stale expected version cannot replace rules');
SELECT throws_ok(format('SELECT venture_cmd.publish_completion_policy(%L,%L,%L,1,%L,%L)',:'author',:'org',:'course',:'request',:'rules'),'55000','completion policy conflict','nonce cannot change expected version');
SELECT throws_ok(format('SELECT venture_cmd.publish_completion_policy(%L,%L,%L,0,%L,%L)',:'author',:'org',:'course',:'request',jsonb_set(:'rules'::jsonb,'{labs,0,minimumScore}','70')),'55000','completion policy conflict','nonce cannot change payload');
SELECT throws_ok(format('SELECT venture_cmd.publish_completion_policy(%L,%L,%L,1,%L,%L)',:'author',:'org',:'course',gen_random_uuid(),'{"quizzes":[],"labs":[]}'),'22023','invalid completion rules','empty criteria cannot award completion');
SELECT throws_ok(format('SELECT venture_cmd.publish_completion_policy(%L,%L,%L,1,%L,%L)',:'author',:'org',:'course',gen_random_uuid(),jsonb_set(:'rules'::jsonb,'{labs,0,minimumScore}','0')),'22023','invalid completion rules','zero threshold rejected');
SELECT throws_ok(format('SELECT venture_cmd.publish_completion_policy(%L,%L,%L,1,%L,%L)',:'author',:'org',:'course',gen_random_uuid(),jsonb_set(:'rules'::jsonb,'{labs,0,minimumScore}','101')),'22023','invalid completion rules','threshold above one hundred rejected');
SELECT throws_ok(format('SELECT venture_cmd.publish_completion_policy(%L,%L,%L,1,%L,%L)',:'author',:'org',:'course',gen_random_uuid(),jsonb_set(:'rules'::jsonb,'{labs,0,assessmentId}',to_jsonb(:'lab2'::text))),'22023','assessment unavailable','another course assessment is rejected');
SELECT throws_ok(format('SELECT venture_cmd.publish_completion_policy(%L,%L,%L,1,%L,%L)',:'learner',:'org',:'course',gen_random_uuid(),:'rules'),'42501','not permitted','learner cannot publish rules');
SELECT throws_ok(format('SELECT venture_cmd.course_completion_policy(%L,%L,%L)',:'author',:'other',:'course'),'42501','not permitted','author cannot read another tenant rules');
SELECT throws_ok(format('SELECT venture_cmd.student_completion_policy(%L,%L,%L)',:'learner',:'other',:'course'),'42501','not permitted','student cannot read another tenant rules');
SELECT throws_ok(format('SELECT venture_cmd.student_completion_policy(%L,%L,%L)',:'learner',:'org',:'course2'),'42501','not permitted','student must be enrolled in exact course');
SELECT venture_cmd.publish_completion_policy(:'author',:'org',:'course',1,gen_random_uuid(),jsonb_set(:'rules'::jsonb,'{labs,0,minimumScore}','75')) AS second \gset
SELECT is((:'second'::jsonb->>'version')::int,2,'new requirements create a separate immutable version');
SELECT is(venture_cmd.completion_policy_history(:'author',:'org',:'course',NULL)->'policies'->1,:'first'::jsonb,'old version and threshold remain unchanged');
SELECT is(venture_cmd.completion_policy_history(:'author',:'org',:'course',2)->'policies'->0,:'first'::jsonb,'history cursor is exclusive');
SELECT is(venture_cmd.student_completion_policy(:'learner',:'org',:'course'),:'second'::jsonb,'student current criteria advance explicitly');
SELECT throws_ok(format('SELECT venture_cmd.publish_completion_policy(%L,%L,%L,2,%L,%L)',:'author',:'org',:'course',gen_random_uuid(),jsonb_set(:'rules'::jsonb,'{labs}',(:'rules'::jsonb->'labs')||(:'rules'::jsonb->'labs'))),'22023','invalid completion rules','duplicate assessment rejected');
RESET ROLE;
SELECT is((SELECT count(*)::int FROM venture_data.completion_quiz_requirements WHERE org_id=:'org'),2,'FK quiz requirements stored for both policy versions');
SELECT is((SELECT count(*)::int FROM venture_data.completion_lab_requirements WHERE org_id=:'org'),2,'FK lab requirements stored for both policy versions');
SELECT ok(NOT has_table_privilege('venture_gateway','venture_data.course_completion_policies','SELECT'),'gateway cannot read policy tables directly');
SELECT ok(NOT has_function_privilege('anon','venture_cmd.student_completion_policy(uuid,uuid,uuid)','EXECUTE'),'anonymous direct SQL execution denied');
SELECT ok(NOT has_function_privilege('authenticated','venture_cmd.publish_completion_policy(uuid,uuid,uuid,int,uuid,jsonb)','EXECUTE'),'authenticated direct SQL publication denied');
SET LOCAL ROLE venture_gateway;
SELECT throws_ok(format('SELECT venture_cmd.publish_completion_policy(%L,%L,%L,2,%L,%L)',:'author',:'org',:'course',gen_random_uuid(),jsonb_set(:'rules'::jsonb,'{labs,0,minimumScore}','"60"')),'22023','invalid completion rules','string score rejected');
SELECT throws_ok(format('SELECT venture_cmd.publish_completion_policy(%L,%L,%L,2,%L,%L)',:'author',:'org',:'course',gen_random_uuid(),jsonb_set(:'rules'::jsonb,'{labs,0,minimumScore}','60.5')),'22023','invalid completion rules','fractional score rejected');
SELECT throws_ok(format('SELECT venture_cmd.publish_completion_policy(%L,%L,%L,2,%L,%L)',:'author',:'org',:'course',gen_random_uuid(),jsonb_set(:'rules'::jsonb,'{extra}','true')),'22023','invalid completion rules','unknown rule field rejected');
SELECT throws_ok(format('SELECT venture_cmd.completion_policy_history(%L,%L,%L,0)',:'author',:'org',:'course'),'22023','invalid version','invalid history cursor rejected');
SELECT set_config('test.completion_rules',:'rules',true);
DO $$ DECLARE n int; BEGIN FOR n IN 3..23 LOOP
 PERFORM venture_cmd.publish_completion_policy('67000000-0000-4000-8000-000000000011','67000000-0000-4000-8000-000000000001','67000000-0000-4000-8000-000000000003',n-1,gen_random_uuid(),current_setting('test.completion_rules')::jsonb);
END LOOP; END $$;
SELECT is(jsonb_array_length(venture_cmd.completion_policy_history(:'author',:'org',:'course',NULL)->'policies'),20,'history is bounded to twenty versions');
SELECT is((venture_cmd.completion_policy_history(:'author',:'org',:'course',NULL)->>'nextBeforeVersion')::int,4,'history cursor identifies oldest included version');
SELECT is(jsonb_array_length(venture_cmd.completion_policy_history(:'author',:'org',:'course',4)->'policies'),3,'exclusive next page has no duplicate or missing version');
SELECT is(venture_cmd.publish_completion_policy(:'author',:'org',:'course',0,:'request',:'rules'),:'first'::jsonb,'old nonce retry remains idempotent after many newer versions');
RESET ROLE;
UPDATE venture_data.org_members SET can_author=false WHERE org_id=:'org';
SET LOCAL ROLE venture_gateway;
SELECT throws_ok(format('SELECT venture_cmd.course_completion_policy(%L,%L,%L)',:'author',:'org',:'course'),'42501','not permitted','revoked author cannot read rules');
RESET ROLE;
UPDATE venture_data.enrollments SET active=false WHERE org_id=:'org';
SET LOCAL ROLE venture_gateway;
SELECT throws_ok(format('SELECT venture_cmd.student_completion_policy(%L,%L,%L)',:'learner',:'org',:'course'),'42501','not permitted','revoked enrollment cannot read criteria');
RESET ROLE;
SELECT ok(NOT has_table_privilege('venture_author','venture_data.course_completion_policies','UPDATE'),'function owner cannot silently update published policy');
SELECT * FROM finish();
ROLLBACK;
