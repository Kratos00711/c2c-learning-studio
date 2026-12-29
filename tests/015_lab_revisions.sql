BEGIN;
SELECT plan(39);
\set org '65000000-0000-4000-8000-000000000001'
\set other_org '65000000-0000-4000-8000-000000000002'
\set course '65000000-0000-4000-8000-000000000003'
\set author '65000000-0000-4000-8000-000000000011'
\set learner '65000000-0000-4000-8000-000000000012'
\set lab '65000000-0000-4000-8000-000000000031'
\set request '65000000-0000-4000-8000-000000000061'
\set content '{"title":"Updated lab","instructions":"Updated instructions","language":"python","starterCode":"new-source","cases":[{"label":"Public","input":"new-input","expected":"public-output","visibility":"sample"},{"label":"Private","input":"private-input","expected":"REVISION_PRIVATE","visibility":"private"}]}'
INSERT INTO venture_data.organizations(org_id) VALUES (:'org'),(:'other_org');
INSERT INTO venture_data.people(person_id,auth_subject,eligible_until) VALUES (:'author',:'author',now()+interval '1 day'),(:'learner',:'learner',now()+interval '1 day');
INSERT INTO venture_data.org_members(org_id,person_id,can_author) VALUES (:'org',:'author',true);
INSERT INTO venture_data.courses(org_id,course_id,title) VALUES (:'org',:'course','Versioned lab course');
INSERT INTO venture_data.course_staff(org_id,course_id,person_id,can_grade) VALUES (:'org',:'course',:'author',true);
INSERT INTO venture_data.enrollments(org_id,course_id,person_id) VALUES (:'org',:'course',:'learner');
INSERT INTO venture_data.text_labs VALUES (:'org',:'course',:'lab','Original lab','Original instructions');
INSERT INTO venture_data.lab_starters VALUES (:'org',:'course',:'lab','python','original-source',:'author');
INSERT INTO venture_data.lab_test_cases VALUES
 (:'org',:'course',:'lab',1,'Old sample','old-input','old-output','sample'),
 (:'org',:'course',:'lab',2,'Old private','old-private-input','ORIGINAL_PRIVATE','private');
SELECT ok(NOT has_function_privilege('anon','venture_cmd.lab_revision_state(uuid,uuid,uuid)','EXECUTE'),'anonymous clients cannot read private draft state');
SELECT ok(NOT has_function_privilege('venture_gateway','venture_cmd.normalize_lab_revision(jsonb)','EXECUTE'),'draft normalizer is internal');
SELECT ok(NOT has_table_privilege('venture_gateway','venture_data.lab_test_cases','SELECT'),'gateway cannot directly read private cases');
SELECT ok(NOT has_table_privilege('venture_author','venture_data.lab_starters','UPDATE'),'published starter cannot be overwritten by editor role');
SELECT ok(NOT has_table_privilege('venture_author','venture_data.lab_published_revisions','UPDATE'),'published edition metadata is append only');
SET LOCAL ROLE venture_gateway;
SELECT is((venture_cmd.lab_revision_state(:'author',:'org',:'lab')->>'version')::int,1,'original lab is edition one');
SELECT is(venture_cmd.lab_revision_state(:'author',:'org',:'lab')->'published'->'cases'->1->>'expected','ORIGINAL_PRIVATE','assigned author can inspect original private cases');
SELECT throws_ok(format('SELECT venture_cmd.lab_revision_state(%L,%L,%L)',:'learner',:'org',:'lab'),'42501','not permitted','learner cannot read private draft content');
SELECT throws_ok(format('SELECT venture_cmd.lab_revision_state(%L,%L,%L)',:'author',:'other_org',:'lab'),'42501','not permitted','editor rejects another tenant');
SELECT venture_cmd.save_lab_draft(:'learner',:'org',:'lab','Original source',0) AS old_saved \gset
SELECT is(venture_cmd.save_lab_revision_draft(:'author',:'org',:'lab',0,:'content'),1,'first lab revision save advances the counter');
SELECT is(venture_cmd.save_lab_revision_draft(:'author',:'org',:'lab',0,:'content'),1,'identical save retry is idempotent');
SELECT throws_ok(format('SELECT venture_cmd.save_lab_revision_draft(%L,%L,%L,0,%L::jsonb)',:'author',:'org',:'lab',(:'content'::jsonb||'{"title":"Changed"}'::jsonb)::text),'55000','lab draft changed','stale changed save cannot overwrite the shared draft');
SELECT is(jsonb_array_length(venture_cmd.enrolled_text_labs_v2(:'learner',:'org')),1,'draft does not create a learner assignment');
SELECT venture_cmd.publish_lab_revision(:'author',:'org',:'lab',1,:'request') AS publication \gset
SELECT is((:'publication'::jsonb->>'version')::int,2,'publication creates edition two');
SELECT isnt(:'publication'::jsonb->>'labId',:'lab','new edition has a distinct lab ID');
SELECT is(venture_cmd.publish_lab_revision(:'author',:'org',:'lab',1,:'request'),:'publication'::jsonb,'same publication request returns the same edition');
SELECT throws_ok(format('SELECT venture_cmd.publish_lab_revision(%L,%L,%L,1,gen_random_uuid())',:'author',:'org',:'lab'),'55000','lab draft changed','consumed draft cannot be published twice');
SELECT is(venture_cmd.lab_revision_state(:'author',:'org',:'lab')->'draft','null'::jsonb,'published draft content is cleared without resetting its counter');
SELECT is((venture_cmd.lab_revision_state(:'author',:'org',:'lab')->>'draftVersion')::int,2,'publication advances the shared draft counter');
SELECT is(venture_cmd.student_lab_draft(:'learner',:'org',:'lab')->>'content','Original source','original learner draft survives publication');
SELECT venture_cmd.submit_versioned_text_lab(:'learner',:'org',:'lab','Original source',1) AS old_receipt \gset
SELECT is(venture_cmd.student_lab_submission(:'learner',:'org',:'lab')->>'submissionId',:'old_receipt','in-flight original work submits against the original lab');
SELECT venture_cmd.review_text_lab(:'author',:'org',:'old_receipt',82,'Original feedback') AS reviewed \gset
SELECT venture_cmd.release_lab_grade(:'author',:'org',:'old_receipt') AS released \gset
SELECT is(venture_cmd.released_lab_grades(:'learner',:'org')->0->>'score','82','original released grade is preserved');
SELECT is(venture_cmd.student_lab_starter(:'learner',:'org',:'lab')->>'starterCode','original-source','original starter remains immutable');
SELECT is(venture_cmd.student_lab_sample_cases(:'learner',:'org',:'lab'),'[{"label":"Old sample","input":"old-input","expected":"old-output"}]'::jsonb,'original sample case remains immutable');
SELECT is(venture_cmd.student_lab_sample_cases(:'learner',:'org',(:'publication'::jsonb->>'labId')::uuid),'[{"label":"Public","input":"new-input","expected":"public-output"}]'::jsonb,'learner receives only the new sample case');
SELECT is(venture_cmd.student_lab_starter(:'learner',:'org',(:'publication'::jsonb->>'labId')::uuid)->>'starterCode','new-source','new edition has its own starter');
SELECT is((venture_cmd.student_lab_draft(:'learner',:'org',(:'publication'::jsonb->>'labId')::uuid)->>'version')::int,0,'new edition starts with a fresh student draft');
SELECT ok(NOT jsonb_path_exists(venture_cmd.enrolled_text_labs_v2(:'learner',:'org'),'$.**.cases'),'learner edition list contains no private case content');
SELECT venture_cmd.submit_text_lab(:'learner',:'org',(:'publication'::jsonb->>'labId')::uuid,'New source') AS new_receipt \gset
SELECT isnt(:'new_receipt'::text,:'old_receipt'::text,'each edition has a separate final submission receipt');
SELECT is((SELECT item->>'edition' FROM jsonb_array_elements(venture_cmd.lab_review_search_page_v2(:'author',:'org',:'course',NULL,'all','')->'submissions') item WHERE item->>'labId'=:'lab'),'1','review queue labels original edition');
SELECT is((SELECT item->>'edition' FROM jsonb_array_elements(venture_cmd.lab_review_search_page_v2(:'author',:'org',:'course',NULL,'all','')->'submissions') item WHERE item->>'labId'=(:'publication'::jsonb->>'labId')),'2','review queue labels new edition');
SELECT throws_ok(format('SELECT venture_cmd.save_lab_revision_draft(%L,%L,%L,2,%L::jsonb)',:'author',:'org',:'lab',(:'content'::jsonb||'{"extra":true}'::jsonb)::text),'22023','invalid lab draft','unknown content fields are rejected');
SELECT throws_ok(format('SELECT venture_cmd.save_lab_revision_draft(%L,%L,%L,2,%L::jsonb)',:'author',:'org',:'lab',jsonb_set(:'content'::jsonb,'{starterCode}',to_jsonb(repeat('é',32769)))::text),'22023','invalid lab draft','starter limit counts UTF-8 bytes');
DO $$ DECLARE v int; c jsonb; BEGIN
 c:='{"title":"History lab","instructions":"History instructions","language":"text","starterCode":"","cases":[]}';
 FOR n IN 3..23 LOOP
  v:=venture_cmd.save_lab_revision_draft('65000000-0000-4000-8000-000000000011','65000000-0000-4000-8000-000000000001','65000000-0000-4000-8000-000000000031',2*(n-2),c);
  PERFORM venture_cmd.publish_lab_revision('65000000-0000-4000-8000-000000000011','65000000-0000-4000-8000-000000000001','65000000-0000-4000-8000-000000000031',v,gen_random_uuid());
 END LOOP;
END $$;
SELECT is(jsonb_array_length(venture_cmd.lab_revision_history(:'author',:'org',:'lab',NULL)->'versions'),20,'lab edition history is paged at twenty');
SELECT is((venture_cmd.lab_revision_history(:'author',:'org',:'lab',NULL)->>'nextBeforeVersion')::int,4,'history cursor is the oldest displayed edition');
SELECT is(jsonb_array_length(venture_cmd.lab_revision_history(:'author',:'org',:'lab',4)->'versions'),3,'older history reaches the original edition');
RESET ROLE;
SELECT is((SELECT expected_output FROM venture_data.lab_test_cases WHERE org_id=:'org' AND lab_id=:'lab' AND position=2),'ORIGINAL_PRIVATE','original private case is untouched');
UPDATE venture_data.org_members SET can_author=false WHERE org_id=:'org';
SET LOCAL ROLE venture_gateway;
SELECT throws_ok(format('SELECT venture_cmd.lab_revision_state(%L,%L,%L)',:'author',:'org',:'lab'),'42501','not permitted','editor rechecks revoked author permission');
RESET ROLE;
SELECT ok(NOT has_function_privilege('authenticated','venture_cmd.lab_revision_state(uuid,uuid,uuid)','EXECUTE'),'authenticated SQL clients cannot bypass gateway');
SELECT * FROM finish();
ROLLBACK;
