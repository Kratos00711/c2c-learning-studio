BEGIN;
SELECT plan(14);
INSERT INTO venture_data.organizations(org_id,active)
SELECT ('58000000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,n%2=1 FROM generate_series(1,27)n;
INSERT INTO venture_data.people(person_id,auth_subject,eligible_until) VALUES
 ('58000000-0000-4000-8000-000000000901','58000000-0000-4000-8000-000000000901',now()+interval '1 day'),
 ('58000000-0000-4000-8000-000000000902','58000000-0000-4000-8000-000000000902',now()+interval '1 day'),
 ('58000000-0000-4000-8000-000000000903','58000000-0000-4000-8000-000000000903',now()-interval '1 day'),
 ('58000000-0000-4000-8000-000000000904','58000000-0000-4000-8000-000000000904',now()+interval '1 day');
INSERT INTO venture_data.platform_admins(person_id,active) VALUES
 ('58000000-0000-4000-8000-000000000901',true),('58000000-0000-4000-8000-000000000902',false),('58000000-0000-4000-8000-000000000903',true);
SET LOCAL ROLE venture_gateway;
SELECT is(jsonb_array_length(venture_cmd.admin_organisation_page('58000000-0000-4000-8000-000000000901',NULL)->'organisations'),25,'admin list returns bounded first page');
SELECT is(venture_cmd.admin_organisation_page('58000000-0000-4000-8000-000000000901',NULL)->>'nextAfter','58000000-0000-4000-8000-000000000025','cursor is the last visible organisation');
SELECT is(venture_cmd.admin_organisation_page('58000000-0000-4000-8000-000000000901','58000000-0000-4000-8000-000000000025')->'organisations'->0->>'organisationId','58000000-0000-4000-8000-000000000026','continuation begins after its exclusive cursor');
SELECT is(jsonb_array_length(venture_cmd.admin_organisation_page('58000000-0000-4000-8000-000000000901','58000000-0000-4000-8000-000000000025')->'organisations'),2,'last page returns remaining organisations');
SELECT is(venture_cmd.admin_organisation_page('58000000-0000-4000-8000-000000000901','58000000-0000-4000-8000-000000000025')->'organisations'->1->>'organisationId','58000000-0000-4000-8000-000000000027','last page ordering is stable');
SELECT ok(venture_cmd.admin_organisation_page('58000000-0000-4000-8000-000000000901','58000000-0000-4000-8000-000000000025')->>'nextAfter' IS NULL,'last page has no next cursor');
SELECT is(jsonb_array_length(venture_cmd.admin_organisation_page('58000000-0000-4000-8000-000000000901','58000000-0000-4000-8000-000000000027')->'organisations'),0,'cursor beyond final organisation returns empty page');
SELECT is(has_function_privilege('anon','venture_cmd.admin_organisation_page(uuid,uuid)','EXECUTE'),false,'anon cannot execute admin page directly');
SELECT is(has_function_privilege('authenticated','venture_cmd.admin_organisation_page(uuid,uuid)','EXECUTE'),false,'authenticated cannot execute admin page directly');
SELECT is(has_function_privilege('venture_gateway','venture_cmd.admin_organisation_page(uuid,uuid)','EXECUTE'),true,'server gateway may call restricted admin page');
SELECT is(has_table_privilege('venture_gateway',(SELECT c.oid FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='venture_data' AND c.relname='organizations'),'SELECT'),false,'gateway has no direct organisation table access');
SELECT throws_ok($$SELECT venture_cmd.admin_organisation_page('58000000-0000-4000-8000-000000000904',NULL)$$,'42501','not permitted','non-admin cannot list organisations');
SELECT throws_ok($$SELECT venture_cmd.admin_organisation_page('58000000-0000-4000-8000-000000000902',NULL)$$,'42501','not permitted','revoked admin cannot list organisations');
SELECT throws_ok($$SELECT venture_cmd.admin_organisation_page('58000000-0000-4000-8000-000000000903',NULL)$$,'42501','not permitted','expired admin cannot list organisations');
RESET ROLE;
SELECT * FROM finish();
ROLLBACK;
