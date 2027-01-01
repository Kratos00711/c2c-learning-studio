BEGIN;
SELECT plan(26);
INSERT INTO venture_data.organizations(org_id) VALUES
 ('65000000-0000-4000-8000-000000000001'),('65000000-0000-4000-8000-000000000002');
INSERT INTO venture_data.people(person_id,auth_subject,eligible_until) VALUES
 ('65000000-0000-4000-8000-000000000011','65000000-0000-4000-8000-000000000011',now()+interval '1 day'),
 ('65000000-0000-4000-8000-000000000012','65000000-0000-4000-8000-000000000012',now()+interval '1 day');
INSERT INTO venture_data.org_members(org_id,person_id,can_author) VALUES
 ('65000000-0000-4000-8000-000000000001','65000000-0000-4000-8000-000000000011',true),
 ('65000000-0000-4000-8000-000000000001','65000000-0000-4000-8000-000000000012',false);
INSERT INTO venture_data.courses(org_id,course_id,title) VALUES
 ('65000000-0000-4000-8000-000000000001','65000000-0000-4001-8000-000000000001','Lesson page course'),
 ('65000000-0000-4000-8000-000000000002','65000000-0000-4001-8000-000000000002','Other tenant course');
INSERT INTO venture_data.course_staff(org_id,course_id,person_id) VALUES
 ('65000000-0000-4000-8000-000000000001','65000000-0000-4001-8000-000000000001','65000000-0000-4000-8000-000000000011');
SET LOCAL ROLE venture_author;
INSERT INTO venture_data.course_lessons(org_id,course_id,lesson_id,title,content,created_at,outline_position)
 SELECT '65000000-0000-4000-8000-000000000001','65000000-0000-4001-8000-000000000001',
  ('65000000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,'Lesson '||n,'Body '||n,
  '2027-01-01 00:00:00+00'::timestamptz+n*interval '1 second',n FROM generate_series(1,127) n;
RESET ROLE;
SET LOCAL ROLE venture_gateway;
SELECT venture_cmd.studio_lesson_page('65000000-0000-4000-8000-000000000011','65000000-0000-4000-8000-000000000001','65000000-0000-4001-8000-000000000001',NULL,NULL,NULL,NULL) AS page_one \gset
SELECT venture_cmd.studio_lesson_page('65000000-0000-4000-8000-000000000011','65000000-0000-4000-8000-000000000001','65000000-0000-4001-8000-000000000001',
 (:'page_one'::jsonb->'nextAfter'->>'unpositioned')::boolean,(:'page_one'::jsonb->'nextAfter'->>'outlinePosition')::integer,
 (:'page_one'::jsonb->'nextAfter'->>'createdAt')::timestamptz,(:'page_one'::jsonb->'nextAfter'->>'lessonId')::uuid) AS page_two \gset
CREATE TEMP TABLE lesson_page_walk(position bigint GENERATED ALWAYS AS IDENTITY,lesson_id uuid) ON COMMIT DROP;
DO $$
DECLARE cursor jsonb; page jsonb;
BEGIN
 LOOP
  page:=venture_cmd.studio_lesson_page('65000000-0000-4000-8000-000000000011','65000000-0000-4000-8000-000000000001','65000000-0000-4001-8000-000000000001',
    (cursor->>'unpositioned')::boolean,(cursor->>'outlinePosition')::integer,(cursor->>'createdAt')::timestamptz,(cursor->>'lessonId')::uuid);
  INSERT INTO lesson_page_walk(lesson_id) SELECT (item->>'lessonId')::uuid FROM jsonb_array_elements(page->'lessons') item;
  cursor:=page->'nextAfter';
  EXIT WHEN cursor IS NULL OR cursor='null'::jsonb;
 END LOOP;
END $$;
SELECT is(jsonb_array_length(:'page_one'::jsonb->'lessons'),25,'first lesson page is bounded to 25');
SELECT is((:'page_one'::jsonb->'nextAfter'->>'outlinePosition')::int,25,'lesson cursor records last displayed outline position');
SELECT is((:'page_one'::jsonb->'nextAfter'->>'createdAt'),'2027-01-01T00:00:25.000000Z','lesson cursor preserves timestamp precision');
SELECT is(jsonb_array_length(:'page_two'::jsonb->'lessons'),25,'second lesson page is bounded to 25');
SELECT is((:'page_two'::jsonb->'lessons'->0->>'title'),'Lesson 26','second lesson page starts after cursor');
SELECT is((SELECT count(*)::int FROM lesson_page_walk),127,'continuation loads every lesson past the former 100 limit');
SELECT is((SELECT count(DISTINCT lesson_id)::int FROM lesson_page_walk),127,'lesson pages have no duplicate IDs');
RESET ROLE;
SELECT is((SELECT outline_position::int FROM venture_data.course_lessons WHERE org_id='65000000-0000-4000-8000-000000000001' AND lesson_id='65000000-0000-4000-8000-000000000127'),127,'outline positions can exceed 100');
SET LOCAL ROLE venture_gateway;
SELECT is(:'page_one'::jsonb->'lessons'->0->>'content','Body 1','lesson page retains lesson content');
SELECT is(venture_cmd.swap_course_lesson_pair_v2('65000000-0000-4000-8000-000000000011','65000000-0000-4000-8000-000000000001','65000000-0000-4001-8000-000000000001','65000000-0000-4000-8000-000000000125','65000000-0000-4000-8000-000000000126')->'lessons'->0->>'title','Lesson 1','move beyond lesson 100 returns a refreshed first page');
RESET ROLE;
SELECT is((SELECT outline_position::int FROM venture_data.course_lessons WHERE lesson_id='65000000-0000-4000-8000-000000000125'),126,'move assigns later position to earlier lesson');
SELECT is((SELECT outline_position::int FROM venture_data.course_lessons WHERE lesson_id='65000000-0000-4000-8000-000000000126'),125,'move assigns earlier position to later lesson');
SELECT is((SELECT count(*)::int FROM venture_data.course_lessons WHERE org_id='65000000-0000-4000-8000-000000000001' AND (outline_position IS NULL OR outline_position<1)),0,'all reordered positions remain positive');
SET LOCAL ROLE venture_gateway;
SELECT throws_ok($$SELECT venture_cmd.swap_course_lesson_pair_v2('65000000-0000-4000-8000-000000000011','65000000-0000-4000-8000-000000000001','65000000-0000-4001-8000-000000000001','65000000-0000-4000-8000-000000000125','65000000-0000-4000-8000-000000000126')$$,'55000','lesson order changed','stale pair after move is rejected');
SELECT throws_ok($$SELECT venture_cmd.swap_course_lesson_pair_v2('65000000-0000-4000-8000-000000000011','65000000-0000-4000-8000-000000000001','65000000-0000-4001-8000-000000000001','65000000-0000-4000-8000-000000000001','65000000-0000-4000-8000-000000000003')$$,'55000','lesson order changed','nonadjacent pair cannot skip an item');
SELECT throws_ok($$SELECT venture_cmd.studio_lesson_page('65000000-0000-4000-8000-000000000012','65000000-0000-4000-8000-000000000001','65000000-0000-4001-8000-000000000001',NULL,NULL,NULL,NULL)$$,'42501','not permitted','non-author cannot inspect the catalog');
SELECT throws_ok($$SELECT venture_cmd.studio_lesson_page('65000000-0000-4000-8000-000000000011','65000000-0000-4000-8000-000000000002','65000000-0000-4001-8000-000000000002',NULL,NULL,NULL,NULL)$$,'42501','not permitted','other tenant catalog is denied');
SELECT throws_ok($$SELECT venture_cmd.studio_lesson_page('65000000-0000-4000-8000-000000000011','65000000-0000-4000-8000-000000000001','65000000-0000-4001-8000-000000000001',NULL,1,NULL,NULL)$$,'22023','invalid lesson cursor','partial cursor is rejected');
SELECT throws_ok($$SELECT venture_cmd.studio_lesson_page('65000000-0000-4000-8000-000000000011','65000000-0000-4000-8000-000000000001','65000000-0000-4001-8000-000000000001',true,1,'2027-01-01+00'::timestamptz,'65000000-0000-4000-8000-000000000001')$$,'22023','invalid lesson cursor','unpositioned cursor cannot carry a position');
SELECT is(has_function_privilege('venture_gateway','venture_cmd.studio_lesson_page(uuid,uuid,uuid,boolean,integer,timestamptz,uuid)','EXECUTE'),true,'gateway can invoke safe lesson page');
SELECT is(has_function_privilege('venture_gateway','venture_cmd.swap_course_lesson_pair_v2(uuid,uuid,uuid,uuid,uuid)','EXECUTE'),true,'gateway can invoke safe lesson ordering');
SELECT is(has_function_privilege('anon','venture_cmd.studio_lesson_page(uuid,uuid,uuid,boolean,integer,timestamptz,uuid)','EXECUTE'),false,'anonymous cannot invoke lesson page directly');
SELECT is(has_function_privilege('anon','venture_cmd.swap_course_lesson_pair_v2(uuid,uuid,uuid,uuid,uuid)','EXECUTE'),false,'anonymous cannot invoke lesson ordering directly');
SELECT is(has_function_privilege('authenticated','venture_cmd.swap_course_lesson_pair_v2(uuid,uuid,uuid,uuid,uuid)','EXECUTE'),false,'authenticated client cannot reorder directly');
SELECT throws_ok($$SELECT venture_cmd.swap_course_lesson_pair_v2('65000000-0000-4000-8000-000000000012','65000000-0000-4000-8000-000000000001','65000000-0000-4001-8000-000000000001','65000000-0000-4000-8000-000000000001','65000000-0000-4000-8000-000000000002')$$,'42501','not permitted','student cannot reorder lessons');
SELECT is(has_table_privilege('venture_gateway',(SELECT c.oid FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='venture_data' AND c.relname='course_lessons'),'SELECT'),false,'gateway cannot read raw lesson rows');
RESET ROLE;
SELECT * FROM finish();
ROLLBACK;
