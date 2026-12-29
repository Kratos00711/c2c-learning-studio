BEGIN;
SELECT plan(26);
\set org '66000000-0000-4000-8000-000000000001'
\set other '66000000-0000-4000-8000-000000000002'
\set course '66000000-0000-4000-8000-000000000003'
\set author '66000000-0000-4000-8000-000000000011'
\set learner '66000000-0000-4000-8000-000000000012'
\set lab_content '{"title":"Published lab two","instructions":"New instructions","language":"python","starterCode":"new-source","cases":[{"label":"Private","input":"new","expected":"NEW_PRIVATE","visibility":"private"}]}'
INSERT INTO venture_data.organizations(org_id) VALUES (:'org'),(:'other');
INSERT INTO venture_data.people(person_id,auth_subject,eligible_until) VALUES (:'author',:'author',now()+interval '1 day'),(:'learner',:'learner',now()+interval '1 day');
INSERT INTO venture_data.org_members(org_id,person_id,can_author) VALUES (:'org',:'author',true);
INSERT INTO venture_data.courses(org_id,course_id,title) VALUES (:'org',:'course','Edition inspection');
INSERT INTO venture_data.course_staff(org_id,course_id,person_id) VALUES (:'org',:'course',:'author');
INSERT INTO venture_data.enrollments(org_id,course_id,person_id) VALUES (:'org',:'course',:'learner');
SELECT ok(NOT has_function_privilege('anon','venture_cmd.quiz_revision_edition(uuid,uuid,uuid,int)','EXECUTE'),'anonymous clients cannot inspect answer keys');
SELECT ok(NOT has_function_privilege('authenticated','venture_cmd.lab_revision_edition(uuid,uuid,uuid,int)','EXECUTE'),'authenticated SQL clients cannot inspect private cases');
SET LOCAL ROLE venture_gateway;
SELECT venture_cmd.create_studio_quiz(:'author',:'org',:'course','Original quiz','Original question',ARRAY['Wrong one','Right one'],1) AS quiz \gset
SELECT venture_cmd.create_code_lab_with_cases(:'author',:'org',:'course','Original lab','Original instructions','python','old-source','[{"label":"Private","input":"old","expected":"OLD_PRIVATE","visibility":"private"}]') AS lab \gset
SELECT venture_cmd.save_quiz_revision_draft(:'author',:'org',:'quiz',0,'Published quiz two','New question',ARRAY['Wrong two','Right two'],1) AS q_saved \gset
SELECT venture_cmd.publish_quiz_revision(:'author',:'org',:'quiz',1,gen_random_uuid()) AS q_published \gset
SELECT venture_cmd.save_lab_revision_draft(:'author',:'org',:'lab',0,:'lab_content') AS l_saved \gset
SELECT venture_cmd.publish_lab_revision(:'author',:'org',:'lab',1,gen_random_uuid()) AS l_published \gset
SELECT venture_cmd.save_quiz_revision_draft(:'author',:'org',:'quiz',2,'Unpublished quiz draft','Draft question',ARRAY['A','B'],0) AS q_draft \gset
SELECT venture_cmd.save_lab_revision_draft(:'author',:'org',:'lab',2,jsonb_set(:'lab_content'::jsonb,'{cases,0,expected}','"DRAFT_PRIVATE"')) AS l_draft \gset
SELECT venture_cmd.quiz_revision_edition(:'author',:'org',:'quiz',1) AS original_quiz \gset
SELECT is(:'original_quiz'::jsonb->'content'->>'prompt','Original question','inspection reads original quiz prompt');
SELECT is(:'original_quiz'::jsonb->'content'->'options'->((:'original_quiz'::jsonb->'content'->>'correct')::int),'"Right one"'::jsonb,'original correct option maps to its original label');
SELECT is(venture_cmd.quiz_revision_edition(:'author',:'org',:'quiz',2)->'content'->>'prompt','New question','inspection reads second published question');
SELECT venture_cmd.quiz_revision_edition(:'author',:'org',:'quiz',2) AS second_quiz \gset
SELECT is(:'second_quiz'::jsonb->'content'->'options'->((:'second_quiz'::jsonb->'content'->>'correct')::int),'"Right two"'::jsonb,'second edition correct answer maps independently');
SELECT is(venture_cmd.quiz_revision_edition(:'author',:'org',:'quiz',3),NULL::jsonb,'unpublished draft is not an inspectable edition');
SELECT throws_ok(format('SELECT venture_cmd.quiz_revision_edition(%L,%L,%L,0)',:'author',:'org',:'quiz'),'22023','invalid edition','invalid version is rejected');
SELECT throws_ok(format('SELECT venture_cmd.quiz_revision_edition(%L,%L,%L,1)',:'learner',:'org',:'quiz'),'42501','not permitted','learner cannot inspect published keys');
SELECT throws_ok(format('SELECT venture_cmd.quiz_revision_edition(%L,%L,%L,1)',:'author',:'other',:'quiz'),'42501','not permitted','quiz inspection rejects another tenant');
SELECT throws_ok(format('SELECT venture_cmd.quiz_revision_edition(%L,%L,%L,1)',:'author',:'org',(:'q_published'::jsonb->>'quizId')),'42501','not permitted','inspection requires canonical family root');
SELECT is(venture_cmd.lab_revision_edition(:'author',:'org',:'lab',1)->'content'->>'starterCode','old-source','original lab source is inspected');
SELECT is(venture_cmd.lab_revision_edition(:'author',:'org',:'lab',1)->'content'->'cases'->0->>'expected','OLD_PRIVATE','original private case remains inspectable to assigned author');
SELECT is(venture_cmd.lab_revision_edition(:'author',:'org',:'lab',2)->'content'->>'starterCode','new-source','new lab source is inspected');
SELECT is(venture_cmd.lab_revision_edition(:'author',:'org',:'lab',2)->'content'->'cases'->0->>'expected','NEW_PRIVATE','draft changes never replace published case preview');
SELECT is(venture_cmd.lab_revision_edition(:'author',:'org',:'lab',3),NULL::jsonb,'missing lab edition returns null');
SELECT throws_ok(format('SELECT venture_cmd.lab_revision_edition(%L,%L,%L,1)',:'learner',:'org',:'lab'),'42501','not permitted','learner cannot inspect private cases');
SELECT throws_ok(format('SELECT venture_cmd.lab_revision_edition(%L,%L,%L,1)',:'author',:'other',:'lab'),'42501','not permitted','lab inspection rejects another tenant');
SELECT is((venture_cmd.quiz_revision_state(:'author',:'org',:'quiz')->>'draftVersion')::int,3,'quiz inspection does not change draft counter');
SELECT is((venture_cmd.lab_revision_state(:'author',:'org',:'lab')->>'draftVersion')::int,3,'lab inspection does not change draft counter');
SELECT is(venture_cmd.quiz_revision_state(:'author',:'org',:'quiz')->'draft'->>'title','Unpublished quiz draft','shared quiz draft stays unchanged');
SELECT is(venture_cmd.lab_revision_state(:'author',:'org',:'lab')->'draft'->'cases'->0->>'expected','DRAFT_PRIVATE','shared private case draft stays unchanged');
RESET ROLE;
SELECT is((SELECT count(*)::int FROM venture_data.quiz_published_revisions WHERE org_id=:'org'),1,'quiz reads create no edition records');
SELECT is((SELECT count(*)::int FROM venture_data.lab_published_revisions WHERE org_id=:'org'),1,'lab reads create no edition records');
UPDATE venture_data.org_members SET can_author=false WHERE org_id=:'org';
SET LOCAL ROLE venture_gateway;
SELECT throws_ok(format('SELECT venture_cmd.quiz_revision_edition(%L,%L,%L,1)',:'author',:'org',:'quiz'),'42501','not permitted','quiz inspection rechecks revocation');
SELECT throws_ok(format('SELECT venture_cmd.lab_revision_edition(%L,%L,%L,1)',:'author',:'org',:'lab'),'42501','not permitted','lab inspection rechecks revocation');
RESET ROLE;
SELECT * FROM finish();
ROLLBACK;
