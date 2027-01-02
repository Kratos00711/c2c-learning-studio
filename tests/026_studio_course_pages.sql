BEGIN;
SELECT plan(14);
INSERT INTO venture_data.organizations(org_id) VALUES('59000000-0000-4000-8000-000000000001'),('59000000-0000-4000-8000-000000000002');
INSERT INTO venture_data.people(person_id,auth_subject,eligible_until) VALUES
 ('59000000-0000-4000-8000-000000000011','59000000-0000-4000-8000-000000000011',now()+interval '1 day'),
 ('59000000-0000-4000-8000-000000000012','59000000-0000-4000-8000-000000000012',now()+interval '1 day'),
 ('59000000-0000-4000-8000-000000000013','59000000-0000-4000-8000-000000000013',now()-interval '1 day');
INSERT INTO venture_data.org_members(org_id,person_id,can_author) VALUES
 ('59000000-0000-4000-8000-000000000001','59000000-0000-4000-8000-000000000011',true),
 ('59000000-0000-4000-8000-000000000001','59000000-0000-4000-8000-000000000012',false),
 ('59000000-0000-4000-8000-000000000001','59000000-0000-4000-8000-000000000013',true);
INSERT INTO venture_data.courses(org_id,course_id,title)
SELECT '59000000-0000-4000-8000-000000000001',('59000000-0000-4001-8000-'||lpad(n::text,12,'0'))::uuid,'Course '||lpad(n::text,2,'0') FROM generate_series(1,27)n;
INSERT INTO venture_data.courses(org_id,course_id,title) VALUES('59000000-0000-4000-8000-000000000002','59000000-0000-4001-8000-000000000001','Other tenant course');
INSERT INTO venture_data.course_staff(org_id,course_id,person_id)
SELECT org_id,course_id,'59000000-0000-4000-8000-000000000011' FROM venture_data.courses WHERE org_id='59000000-0000-4000-8000-000000000001';
SET LOCAL ROLE venture_gateway;
SELECT is(jsonb_array_length(venture_cmd.studio_course_page('59000000-0000-4000-8000-000000000011','59000000-0000-4000-8000-000000000001',NULL)->'courses'),25,'assigned author first page is bounded');
SELECT is(venture_cmd.studio_course_page('59000000-0000-4000-8000-000000000011','59000000-0000-4000-8000-000000000001',NULL)->>'nextAfter','59000000-0000-4001-8000-000000000025','course cursor is last displayed id');
SELECT is(venture_cmd.studio_course_page('59000000-0000-4000-8000-000000000011','59000000-0000-4000-8000-000000000001','59000000-0000-4001-8000-000000000025')->'courses'->0->>'courseId','59000000-0000-4001-8000-000000000026','continuation starts after the visible cursor');
SELECT is(jsonb_array_length(venture_cmd.studio_course_page('59000000-0000-4000-8000-000000000011','59000000-0000-4000-8000-000000000001','59000000-0000-4001-8000-000000000025')->'courses'),2,'last course page returns remaining assignments');
SELECT ok(venture_cmd.studio_course_page('59000000-0000-4000-8000-000000000011','59000000-0000-4000-8000-000000000001','59000000-0000-4001-8000-000000000027')->>'nextAfter' IS NULL,'last page has no next cursor');
SELECT is(jsonb_array_length(venture_cmd.studio_course_page('59000000-0000-4000-8000-000000000011','59000000-0000-4000-8000-000000000001','59000000-0000-4001-8000-000000000027')->'courses'),0,'cursor after the final assignment returns empty page');
SELECT throws_ok($$SELECT venture_cmd.studio_course_page('59000000-0000-4000-8000-000000000011','59000000-0000-4000-8000-000000000002',NULL)$$,'42501','not permitted','another tenant cannot reveal unassigned courses');
SELECT throws_ok($$SELECT venture_cmd.studio_course_page('59000000-0000-4000-8000-000000000012','59000000-0000-4000-8000-000000000001',NULL)$$,'42501','not permitted','non-author cannot list studio courses');
SELECT throws_ok($$SELECT venture_cmd.studio_course_page('59000000-0000-4000-8000-000000000013','59000000-0000-4000-8000-000000000001',NULL)$$,'42501','not permitted','expired author cannot list studio courses');
RESET ROLE;
UPDATE venture_data.org_members SET active=false WHERE org_id='59000000-0000-4000-8000-000000000001' AND person_id='59000000-0000-4000-8000-000000000011';
SET LOCAL ROLE venture_gateway;
SELECT throws_ok($$SELECT venture_cmd.studio_course_page('59000000-0000-4000-8000-000000000011','59000000-0000-4000-8000-000000000001',NULL)$$,'42501','not permitted','revoked author cannot page studio courses');
SELECT is(has_function_privilege('anon','venture_cmd.studio_course_page(uuid,uuid,uuid)','EXECUTE'),false,'anon cannot execute the course page');
SELECT is(has_function_privilege('authenticated','venture_cmd.studio_course_page(uuid,uuid,uuid)','EXECUTE'),false,'authenticated cannot execute the course page');
SELECT is(has_function_privilege('venture_gateway','venture_cmd.studio_course_page(uuid,uuid,uuid)','EXECUTE'),true,'gateway may call the restricted course page');
SELECT is(has_table_privilege('venture_gateway',(SELECT c.oid FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='venture_data' AND c.relname='courses'),'SELECT'),false,'gateway cannot read raw courses');
RESET ROLE;
SELECT * FROM finish();
ROLLBACK;
