BEGIN;
SELECT plan(24);
INSERT INTO venture_data.organizations(org_id) VALUES
 ('64000000-0000-4000-8000-000000000001'),('64000000-0000-4000-8000-000000000002');
INSERT INTO venture_data.people(person_id,auth_subject,eligible_until) VALUES
 ('64000000-0000-4000-8000-000000000011','64000000-0000-4000-8000-000000000011',now()+interval '1 day'),
 ('64000000-0000-4000-8000-000000000012','64000000-0000-4000-8000-000000000012',now()+interval '1 day');
INSERT INTO venture_data.org_members(org_id,person_id,can_author) VALUES
 ('64000000-0000-4000-8000-000000000001','64000000-0000-4000-8000-000000000011',true),
 ('64000000-0000-4000-8000-000000000001','64000000-0000-4000-8000-000000000012',false);
INSERT INTO venture_data.courses(org_id,course_id,title) VALUES
 ('64000000-0000-4000-8000-000000000001','64000000-0000-4001-8000-000000000001','Assessment page course'),
 ('64000000-0000-4000-8000-000000000002','64000000-0000-4001-8000-000000000002','Other tenant course');
INSERT INTO venture_data.course_staff(org_id,course_id,person_id) VALUES
 ('64000000-0000-4000-8000-000000000001','64000000-0000-4001-8000-000000000001','64000000-0000-4000-8000-000000000011');
SET LOCAL ROLE venture_gateway;
DO $$
DECLARE n int;
BEGIN
 FOR n IN 1..27 LOOP
  PERFORM venture_cmd.create_studio_quiz('64000000-0000-4000-8000-000000000011','64000000-0000-4000-8000-000000000001','64000000-0000-4001-8000-000000000001','Same title','Prompt',ARRAY['A','B'],0);
  PERFORM venture_cmd.create_text_lab('64000000-0000-4000-8000-000000000011','64000000-0000-4000-8000-000000000001','64000000-0000-4001-8000-000000000001','Same title','Instructions');
 END LOOP;
END $$;
RESET ROLE;
SELECT jsonb_agg(quiz_id::text ORDER BY quiz_id) AS expected_quiz_ids FROM venture_data.quizzes WHERE org_id='64000000-0000-4000-8000-000000000001' AND course_id='64000000-0000-4001-8000-000000000001' \gset
SELECT jsonb_agg(lab_id::text ORDER BY lab_id) AS expected_lab_ids FROM venture_data.text_labs WHERE org_id='64000000-0000-4000-8000-000000000001' AND course_id='64000000-0000-4001-8000-000000000001' \gset
SET LOCAL ROLE venture_gateway;
SELECT venture_cmd.studio_quiz_catalog_page('64000000-0000-4000-8000-000000000011','64000000-0000-4000-8000-000000000001','64000000-0000-4001-8000-000000000001',NULL,NULL) AS quiz_page_one \gset
SELECT venture_cmd.studio_quiz_catalog_page('64000000-0000-4000-8000-000000000011','64000000-0000-4000-8000-000000000001','64000000-0000-4001-8000-000000000001',(:'quiz_page_one'::jsonb->'nextAfter'->>'title'),(:'quiz_page_one'::jsonb->'nextAfter'->>'quizId')::uuid) AS quiz_page_two \gset
SELECT is(jsonb_array_length(:'quiz_page_one'::jsonb->'quizzes'),25,'quiz first page is bounded');
SELECT is(:'quiz_page_one'::jsonb->'nextAfter'->>'title','Same title','quiz cursor preserves sort title');
SELECT is(jsonb_array_length(:'quiz_page_two'::jsonb->'quizzes'),2,'quiz continuation returns remaining editions');
SELECT is(:'quiz_page_two'::jsonb->'nextAfter','null'::jsonb,'quiz final page has no cursor');
SELECT is((SELECT jsonb_agg(item->>'quizId' ORDER BY position) FROM jsonb_array_elements((:'quiz_page_one'::jsonb->'quizzes')||(:'quiz_page_two'::jsonb->'quizzes')) WITH ORDINALITY a(item,position)),:'expected_quiz_ids'::jsonb,'quiz cursor pages neither skip nor duplicate tied titles');
SELECT is((:'quiz_page_one'::jsonb->'quizzes'->0->>'rootQuizId'),(:'quiz_page_one'::jsonb->'quizzes'->0->>'quizId'),'quiz page retains root ID');
SELECT is((:'quiz_page_one'::jsonb->'quizzes'->0->>'edition')::int,1,'original quiz edition is one');
SELECT venture_cmd.studio_lab_catalog_page('64000000-0000-4000-8000-000000000011','64000000-0000-4000-8000-000000000001','64000000-0000-4001-8000-000000000001',NULL,NULL) AS lab_page_one \gset
SELECT venture_cmd.studio_lab_catalog_page('64000000-0000-4000-8000-000000000011','64000000-0000-4000-8000-000000000001','64000000-0000-4001-8000-000000000001',(:'lab_page_one'::jsonb->'nextAfter'->>'title'),(:'lab_page_one'::jsonb->'nextAfter'->>'labId')::uuid) AS lab_page_two \gset
SELECT is(jsonb_array_length(:'lab_page_one'::jsonb->'labs'),25,'lab first page is bounded');
SELECT is(:'lab_page_one'::jsonb->'nextAfter'->>'title','Same title','lab cursor preserves sort title');
SELECT is(jsonb_array_length(:'lab_page_two'::jsonb->'labs'),2,'lab continuation returns remaining assignments');
SELECT is(:'lab_page_two'::jsonb->'nextAfter','null'::jsonb,'lab final page has no cursor');
SELECT is((SELECT jsonb_agg(item->>'labId' ORDER BY position) FROM jsonb_array_elements((:'lab_page_one'::jsonb->'labs')||(:'lab_page_two'::jsonb->'labs')) WITH ORDINALITY a(item,position)),:'expected_lab_ids'::jsonb,'lab cursor pages neither skip nor duplicate tied titles');
SELECT is((:'lab_page_one'::jsonb->'labs'->0->>'rootLabId'),(:'lab_page_one'::jsonb->'labs'->0->>'labId'),'lab page retains root ID');
SELECT is((:'lab_page_one'::jsonb->'labs'->0->>'edition')::int,1,'original lab edition is one');
SELECT throws_ok($$SELECT venture_cmd.studio_quiz_catalog_page('64000000-0000-4000-8000-000000000011','64000000-0000-4000-8000-000000000001','64000000-0000-4001-8000-000000000001','Same title',NULL)$$,'22023','invalid cursor','quiz cursor requires both title and ID');
SELECT throws_ok($$SELECT venture_cmd.studio_lab_catalog_page('64000000-0000-4000-8000-000000000011','64000000-0000-4000-8000-000000000001','64000000-0000-4001-8000-000000000001','Same title',NULL)$$,'22023','invalid cursor','lab cursor requires both title and ID');
SELECT is(jsonb_array_length(venture_cmd.studio_quiz_catalog_page('64000000-0000-4000-8000-000000000011','64000000-0000-4000-8000-000000000001','64000000-0000-4001-8000-000000000002',NULL,NULL)->'quizzes'),0,'other tenant quiz IDs reveal no rows');
SELECT throws_ok($$SELECT venture_cmd.studio_quiz_catalog_page('64000000-0000-4000-8000-000000000012','64000000-0000-4000-8000-000000000001','64000000-0000-4001-8000-000000000001',NULL,NULL)$$,'42501','not permitted','non-author cannot page quiz catalog');
SELECT is(has_function_privilege('anon','venture_cmd.studio_quiz_catalog_page(uuid,uuid,uuid,text,uuid)','EXECUTE'),false,'anon cannot execute quiz page');
SELECT is(has_function_privilege('authenticated','venture_cmd.studio_lab_catalog_page(uuid,uuid,uuid,text,uuid)','EXECUTE'),false,'authenticated cannot execute lab page');
SELECT is(has_function_privilege('venture_gateway','venture_cmd.studio_quiz_catalog_page(uuid,uuid,uuid,text,uuid)','EXECUTE'),true,'gateway may call quiz page');
SELECT is(has_function_privilege('venture_gateway','venture_cmd.studio_lab_catalog_page(uuid,uuid,uuid,text,uuid)','EXECUTE'),true,'gateway may call lab page');
SELECT is(has_table_privilege('venture_gateway',(SELECT c.oid FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='venture_data' AND c.relname='quizzes'),'SELECT'),false,'gateway cannot read raw quizzes');
SELECT is(has_table_privilege('venture_gateway',(SELECT c.oid FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='venture_data' AND c.relname='text_labs'),'SELECT'),false,'gateway cannot read raw labs');
RESET ROLE;
SELECT * FROM finish();
ROLLBACK;
