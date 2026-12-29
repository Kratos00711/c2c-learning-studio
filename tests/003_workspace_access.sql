BEGIN;
SET LOCAL search_path=public,pg_catalog;
SELECT plan(16);
INSERT INTO venture_data.people(person_id,auth_subject,eligible_until) VALUES
('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000101',now()+interval '1 day'),
('00000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000102',now()+interval '1 day'),
('00000000-0000-0000-0000-000000000003','00000000-0000-0000-0000-000000000103',now()-interval '1 day');
INSERT INTO venture_data.organizations VALUES
('00000000-0000-0000-0000-000000000011',true),
('00000000-0000-0000-0000-000000000012',true);
INSERT INTO venture_data.org_members(org_id,person_id) VALUES
('00000000-0000-0000-0000-000000000011','00000000-0000-0000-0000-000000000001');
INSERT INTO venture_data.courses VALUES
('00000000-0000-0000-0000-000000000011','00000000-0000-0000-0000-000000000021');
INSERT INTO venture_data.enrollments(org_id,course_id,person_id) VALUES
('00000000-0000-0000-0000-000000000011','00000000-0000-0000-0000-000000000021','00000000-0000-0000-0000-000000000002');
INSERT INTO venture_data.platform_admins(person_id) VALUES
('00000000-0000-0000-0000-000000000001'),('00000000-0000-0000-0000-000000000003');
SELECT ok(NOT has_function_privilege('anon','venture_cmd.has_workspace_access(uuid,text,uuid)','EXECUTE'),'anon cannot check access');
SELECT ok(NOT has_function_privilege('authenticated','venture_cmd.has_workspace_access(uuid,text,uuid)','EXECUTE'),'authenticated cannot check access');
SELECT ok(NOT has_function_privilege('venture_worker','venture_cmd.has_workspace_access(uuid,text,uuid)','EXECUTE'),'worker cannot check access');
SELECT ok(NOT has_table_privilege('venture_gateway','venture_data.platform_admins','SELECT'),'gateway cannot read admin records');
SET LOCAL ROLE venture_gateway;
SELECT ok(venture_cmd.has_workspace_access('00000000-0000-0000-0000-000000000101','organisation','00000000-0000-0000-0000-000000000011'),'organisation member has own workspace');
SELECT ok(NOT venture_cmd.has_workspace_access('00000000-0000-0000-0000-000000000101','organisation','00000000-0000-0000-0000-000000000012'),'member cannot cross tenants');
SELECT ok(venture_cmd.has_workspace_access('00000000-0000-0000-0000-000000000102','student','00000000-0000-0000-0000-000000000011'),'enrolled learner has student workspace');
SELECT ok(NOT venture_cmd.has_workspace_access('00000000-0000-0000-0000-000000000102','student','00000000-0000-0000-0000-000000000012'),'learner cannot cross tenants');
SELECT ok(NOT venture_cmd.has_workspace_access('00000000-0000-0000-0000-000000000102','organisation','00000000-0000-0000-0000-000000000011'),'student does not inherit organisation access');
SELECT ok(NOT venture_cmd.has_workspace_access('00000000-0000-0000-0000-000000000101','student','00000000-0000-0000-0000-000000000011'),'staff and admin do not inherit student access');
SELECT ok(venture_cmd.has_workspace_access('00000000-0000-0000-0000-000000000101','admin',NULL),'active platform admin has global workspace');
SELECT ok(NOT venture_cmd.has_workspace_access('00000000-0000-0000-0000-000000000101','admin','00000000-0000-0000-0000-000000000011'),'admin access cannot stand in for tenant access');
SELECT ok(NOT venture_cmd.has_workspace_access('00000000-0000-0000-0000-000000000102','admin',NULL),'student does not inherit admin access');
SELECT ok(NOT venture_cmd.has_workspace_access('00000000-0000-0000-0000-000000000103','admin',NULL),'expired admin is denied');
RESET ROLE;
UPDATE venture_data.organizations SET active=false WHERE org_id='00000000-0000-0000-0000-000000000011';
UPDATE venture_data.platform_admins SET active=false WHERE person_id='00000000-0000-0000-0000-000000000001';
SET LOCAL ROLE venture_gateway;
SELECT ok(NOT venture_cmd.has_workspace_access('00000000-0000-0000-0000-000000000101','organisation','00000000-0000-0000-0000-000000000011'),'inactive organisation is denied');
SELECT ok(NOT venture_cmd.has_workspace_access('00000000-0000-0000-0000-000000000101','admin',NULL),'admin revocation is effective on the next call');
RESET ROLE;
SELECT * FROM finish();
ROLLBACK;
