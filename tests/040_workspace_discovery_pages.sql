BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA public;
SELECT plan(18);

INSERT INTO venture_data.people(person_id,auth_subject,eligible_until) VALUES
 ('83000000-0000-4000-8000-000000000001','83000000-0000-4000-8000-000000000101',now()+interval '1 day'),
 ('83000000-0000-4000-8000-000000000002','83000000-0000-4000-8000-000000000102',now()+interval '1 day'),
 ('83000000-0000-4000-8000-000000000003','83000000-0000-4000-8000-000000000103',now()+interval '1 day'),
 ('83000000-0000-4000-8000-000000000004','83000000-0000-4000-8000-000000000104',now()-interval '1 day');
INSERT INTO venture_data.organizations(org_id,active)
SELECT ('83000000-0000-4001-8000-'||lpad(n::text,12,'0'))::uuid,true FROM generate_series(1,27)n;
INSERT INTO venture_data.organizations(org_id,active) VALUES
 ('83000000-0000-4001-8000-000000000028',false),
 ('83000000-0000-4001-8000-000000000029',true);
INSERT INTO venture_data.courses(org_id,course_id)
SELECT ('83000000-0000-4001-8000-'||lpad(n::text,12,'0'))::uuid,
 '83000000-0000-4002-8000-000000000001' FROM generate_series(1,28)n;
INSERT INTO venture_data.enrollments(org_id,course_id,person_id,active)
SELECT ('83000000-0000-4001-8000-'||lpad(n::text,12,'0'))::uuid,
 '83000000-0000-4002-8000-000000000001','83000000-0000-4000-8000-000000000001',true FROM generate_series(1,27)n;
INSERT INTO venture_data.org_members(org_id,person_id,active)
SELECT ('83000000-0000-4001-8000-'||lpad(n::text,12,'0'))::uuid,
 '83000000-0000-4000-8000-000000000002',true FROM generate_series(1,27)n;
INSERT INTO venture_data.enrollments(org_id,course_id,person_id,active) VALUES
 ('83000000-0000-4001-8000-000000000028','83000000-0000-4002-8000-000000000001','83000000-0000-4000-8000-000000000001',true);
INSERT INTO venture_data.org_members(org_id,person_id,active) VALUES
 ('83000000-0000-4001-8000-000000000028','83000000-0000-4000-8000-000000000002',true),
 ('83000000-0000-4001-8000-000000000029','83000000-0000-4000-8000-000000000003',false);

SET LOCAL ROLE venture_gateway;
SELECT is(jsonb_array_length(venture_cmd.list_workspaces_page('83000000-0000-4000-8000-000000000101','student',NULL)->'workspaces'),25,'student first workspace page is bounded to 25');
SELECT is(venture_cmd.list_workspaces_page('83000000-0000-4000-8000-000000000101','student',NULL)->>'nextAfter','83000000-0000-4001-8000-000000000025','student cursor is last visible organisation ID');
SELECT is(jsonb_array_length(venture_cmd.list_workspaces_page('83000000-0000-4000-8000-000000000101','student','83000000-0000-4001-8000-000000000025')->'workspaces'),2,'student continuation returns the two remaining organisations');
SELECT is(venture_cmd.list_workspaces_page('83000000-0000-4000-8000-000000000101','student','83000000-0000-4001-8000-000000000025')->'workspaces'->0->>'organisationId','83000000-0000-4001-8000-000000000026','student continuation starts strictly after cursor');
SELECT is(venture_cmd.list_workspaces_page('83000000-0000-4000-8000-000000000101','student','83000000-0000-4001-8000-000000000025')->>'nextAfter',NULL::text,'final student page has no cursor');
SELECT is(jsonb_array_length(venture_cmd.list_workspaces_page('83000000-0000-4000-8000-000000000101','student','83000000-0000-4001-8000-000000000029')->'workspaces'),0,'cursor beyond visible workspaces returns empty page');
SELECT is(jsonb_array_length(venture_cmd.list_workspaces_page('83000000-0000-4000-8000-000000000101','organisation',NULL)->'workspaces'),0,'student workspace discovery excludes organisation memberships');
SELECT is(jsonb_array_length(venture_cmd.list_workspaces_page('83000000-0000-4000-8000-000000000102','organisation',NULL)->'workspaces'),25,'organisation first page is bounded to 25');
SELECT is(jsonb_array_length(venture_cmd.list_workspaces_page('83000000-0000-4000-8000-000000000102','organisation','83000000-0000-4001-8000-000000000025')->'workspaces'),2,'organisation continuation returns remaining memberships');
SELECT is(jsonb_array_length(venture_cmd.list_workspaces_page('83000000-0000-4000-8000-000000000102','student',NULL)->'workspaces'),0,'organisation workspace discovery excludes student enrollments');
SELECT is(jsonb_array_length(venture_cmd.list_workspaces_page('83000000-0000-4000-8000-000000000103','student',NULL)->'workspaces'),0,'unrelated person discovers no student workspaces');
SELECT is(jsonb_array_length(venture_cmd.list_workspaces_page('83000000-0000-4000-8000-000000000103','organisation',NULL)->'workspaces'),0,'inactive membership is excluded');
SELECT is(jsonb_array_length(venture_cmd.list_workspaces_page('83000000-0000-4000-8000-000000000101','unknown',NULL)->'workspaces'),0,'unknown workspace mode reveals no organisations');
SELECT is(jsonb_array_length(venture_cmd.list_workspaces_page('83000000-0000-4000-8000-000000000104','student',NULL)->'workspaces'),0,'ineligible account discovers no workspaces');
SELECT ok(NOT has_function_privilege('anon','venture_cmd.list_workspaces_page(uuid,text,uuid)','EXECUTE'),'anon cannot call paged workspace discovery directly');
SELECT ok(NOT has_function_privilege('authenticated','venture_cmd.list_workspaces_page(uuid,text,uuid)','EXECUTE'),'authenticated role cannot call paged workspace discovery directly');
SELECT ok(has_function_privilege('venture_gateway','venture_cmd.list_workspaces_page(uuid,text,uuid)','EXECUTE'),'server gateway can call paged workspace discovery');
SELECT ok(NOT has_table_privilege('venture_gateway',(SELECT c.oid FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='venture_data' AND c.relname='organizations'),'SELECT'),'gateway cannot read raw organisation rows');

RESET ROLE;
SELECT * FROM finish();
ROLLBACK;
