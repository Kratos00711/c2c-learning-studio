BEGIN;
SELECT plan(39);
INSERT INTO venture_data.people(person_id,auth_subject,active,eligible_until) VALUES
 ('57000000-0000-4000-8000-000000000001','57000000-0000-4000-8000-000000000011',true,now()+interval '1 day'),
 ('57000000-0000-4000-8000-000000000002','57000000-0000-4000-8000-000000000012',true,now()+interval '1 day'),
 ('57000000-0000-4000-8000-000000000003','57000000-0000-4000-8000-000000000013',true,now()+interval '1 day'),
 ('57000000-0000-4000-8000-000000000004','57000000-0000-4000-8000-000000000014',true,now()-interval '1 day');
INSERT INTO venture_data.platform_admins(person_id,active) VALUES
 ('57000000-0000-4000-8000-000000000001',true),('57000000-0000-4000-8000-000000000002',true),('57000000-0000-4000-8000-000000000004',true);
INSERT INTO venture_data.organizations(org_id,active) VALUES
 ('57000000-0000-4000-8000-000000000021',true),('57000000-0000-4000-8000-000000000022',true);
INSERT INTO venture_data.courses(org_id,course_id,title) VALUES
 ('57000000-0000-4000-8000-000000000021','57000000-0000-4000-8000-000000000031','Fixture course');
INSERT INTO venture_data.enrollments(org_id,course_id,person_id,active) VALUES
 ('57000000-0000-4000-8000-000000000021','57000000-0000-4000-8000-000000000031','57000000-0000-4000-8000-000000000003',true);

SELECT ok(NOT has_function_privilege('anon','venture_cmd.admin_set_organisation_status(uuid,uuid,boolean,uuid,text)','EXECUTE'),'anon cannot change organisation status');
SELECT ok(NOT has_function_privilege('authenticated','venture_cmd.admin_set_organisation_status(uuid,uuid,boolean,uuid,text)','EXECUTE'),'authenticated clients cannot bypass gateway');
SELECT ok(has_function_privilege('venture_gateway','venture_cmd.admin_set_organisation_status(uuid,uuid,boolean,uuid,text)','EXECUTE'),'gateway can invoke scoped admin command');
SELECT ok(NOT (SELECT rolcanlogin FROM pg_roles WHERE rolname='venture_admin_operator'),'admin operator cannot log in');
SELECT ok(NOT pg_has_role('venture_gateway','venture_admin_operator','SET'),'gateway cannot assume admin operator role');
SELECT ok(NOT has_table_privilege('venture_gateway','venture_data.organizations','UPDATE'),'gateway cannot update organisation directly');
SELECT ok(NOT has_table_privilege('venture_gateway','venture_audit.organisation_status_events','SELECT'),'gateway cannot read admin audit table');
SELECT ok(NOT has_table_privilege('venture_admin_operator','venture_audit.organisation_status_events','UPDATE') AND NOT has_table_privilege('venture_admin_operator','venture_audit.organisation_status_events','DELETE'),'operator audit access is append-only');
SET LOCAL ROLE venture_gateway;
SELECT throws_ok('SELECT venture_cmd.admin_set_organisation_status(''57000000-0000-4000-8000-000000000013'',''57000000-0000-4000-8000-000000000021'',false,''57000000-0000-4000-8000-000000000041'',''Reason'')','42501','not permitted','non-admin cannot suspend organisation');
SELECT throws_ok('SELECT venture_cmd.admin_set_organisation_status(''57000000-0000-4000-8000-000000000011'',''57000000-0000-4000-8000-000000000021'',false,''57000000-0000-4000-8000-000000000041'',''  '')','22023','invalid input','empty status reason is rejected');
SELECT throws_ok('SELECT venture_cmd.admin_set_organisation_status(''57000000-0000-4000-8000-000000000011'',''57000000-0000-4000-8000-000000000099'',false,''57000000-0000-4000-8000-000000000041'',''Reason'')','42501','not permitted','unknown organisation is denied');
SELECT is(venture_cmd.admin_set_organisation_status('57000000-0000-4000-8000-000000000011','57000000-0000-4000-8000-000000000021',false,'57000000-0000-4000-8000-000000000041',' Review '),jsonb_build_object('organisationId','57000000-0000-4000-8000-000000000021'::uuid,'active',false,'changed',true,'replayed',false),'admin suspends organisation');
SELECT ok(NOT venture_cmd.has_workspace_access('57000000-0000-4000-8000-000000000013','student','57000000-0000-4000-8000-000000000021'),'suspension immediately denies student workspace');
SELECT is(venture_cmd.admin_set_organisation_status('57000000-0000-4000-8000-000000000011','57000000-0000-4000-8000-000000000021',false,'57000000-0000-4000-8000-000000000041','Review')->>'replayed','true','identical request is replayed');
SELECT throws_ok('SELECT venture_cmd.admin_set_organisation_status(''57000000-0000-4000-8000-000000000011'',''57000000-0000-4000-8000-000000000021'',false,''57000000-0000-4000-8000-000000000041'',''Different'')','55000','request conflict','request id cannot change reason');
SELECT throws_ok('SELECT venture_cmd.admin_set_organisation_status(''57000000-0000-4000-8000-000000000011'',''57000000-0000-4000-8000-000000000022'',false,''57000000-0000-4000-8000-000000000041'',''Review'')','55000','request conflict','request id cannot target another organisation');
SELECT throws_ok('SELECT venture_cmd.admin_set_organisation_status(''57000000-0000-4000-8000-000000000012'',''57000000-0000-4000-8000-000000000021'',false,''57000000-0000-4000-8000-000000000041'',''Review'')','55000','request conflict','request id cannot be reused by another admin');
SELECT is(venture_cmd.admin_set_organisation_status('57000000-0000-4000-8000-000000000011','57000000-0000-4000-8000-000000000021',false,'57000000-0000-4000-8000-000000000042','Already suspended')->>'changed','false','new no-op decision is recorded without changing status');
RESET ROLE;
SELECT is((SELECT count(*)::int FROM venture_audit.organisation_status_events WHERE org_id='57000000-0000-4000-8000-000000000021'),2,'replay creates no duplicate audit event');
SELECT is((SELECT reason FROM venture_audit.organisation_status_events WHERE request_id='57000000-0000-4000-8000-000000000041'),'Review','audit stores normalized reason');
SET LOCAL ROLE venture_gateway;
SELECT is(venture_cmd.admin_set_organisation_status('57000000-0000-4000-8000-000000000011','57000000-0000-4000-8000-000000000021',true,'57000000-0000-4000-8000-000000000043','Restored')->>'active','true','admin can reactivate organisation');
SELECT ok(venture_cmd.has_workspace_access('57000000-0000-4000-8000-000000000013','student','57000000-0000-4000-8000-000000000021'),'reactivation restores otherwise valid student access');
SELECT throws_ok('SELECT venture_cmd.admin_set_organisation_status(''57000000-0000-4000-8000-000000000014'',''57000000-0000-4000-8000-000000000021'',false,''57000000-0000-4000-8000-000000000044'',''Expired'')','42501','not permitted','expired admin cannot change status');
RESET ROLE;
UPDATE venture_data.platform_admins SET active=false WHERE person_id='57000000-0000-4000-8000-000000000001';
SET LOCAL ROLE venture_gateway;
SELECT throws_ok('SELECT venture_cmd.admin_set_organisation_status(''57000000-0000-4000-8000-000000000011'',''57000000-0000-4000-8000-000000000021'',false,''57000000-0000-4000-8000-000000000044'',''Revoked'')','42501','not permitted','revoked admin cannot change status');
RESET ROLE;
UPDATE venture_data.platform_admins SET active=true WHERE person_id='57000000-0000-4000-8000-000000000001';
UPDATE venture_data.people SET active=false WHERE person_id='57000000-0000-4000-8000-000000000001';
SET LOCAL ROLE venture_gateway;
SELECT throws_ok('SELECT venture_cmd.admin_set_organisation_status(''57000000-0000-4000-8000-000000000011'',''57000000-0000-4000-8000-000000000021'',false,''57000000-0000-4000-8000-000000000044'',''Inactive'')','42501','not permitted','inactive admin cannot change status');
RESET ROLE;
\set org '57000000-0000-4000-8000-000000000021'
\set other_org '57000000-0000-4000-8000-000000000022'
\set admin '57000000-0000-4000-8000-000000000012'
INSERT INTO venture_audit.organisation_status_events(request_id,org_id,actor,previous_active,target_active,reason,changed,occurred_at)
 SELECT ('57000000-0000-4000-8001-'||lpad(n::text,12,'0'))::uuid,:'org','57000000-0000-4000-8000-000000000002',true,true,'Tied event '||n,false,now()-interval '1 day'
 FROM generate_series(1,22) n;
INSERT INTO venture_audit.organisation_status_events VALUES
 ('57000000-0000-4000-8002-000000000001',:'other_org','57000000-0000-4000-8000-000000000002',true,true,'Other organisation history',false,now());
SELECT ok(NOT has_function_privilege('anon','venture_cmd.admin_status_history(uuid,uuid,uuid)','EXECUTE'),'anon cannot call status history');
SELECT ok(NOT has_function_privilege('authenticated','venture_cmd.admin_status_history(uuid,uuid,uuid)','EXECUTE'),'authenticated cannot call status history directly');
SELECT ok(has_function_privilege('venture_gateway','venture_cmd.admin_status_history(uuid,uuid,uuid)','EXECUTE'),'gateway can call scoped read');
SET LOCAL ROLE venture_gateway;
SELECT throws_ok(format('SELECT venture_cmd.admin_status_history(%L,%L,NULL)','57000000-0000-4000-8000-000000000013',:'org'),'42501','not permitted','learner cannot read audit history');
SELECT throws_ok(format('SELECT venture_cmd.admin_status_history(%L,%L,NULL)','57000000-0000-4000-8000-000000000011',:'org'),'42501','not permitted','inactive admin cannot read audit history');
SELECT throws_ok(format('SELECT venture_cmd.admin_status_history(%L,%L,NULL)','57000000-0000-4000-8000-000000000014',:'org'),'42501','not permitted','expired admin cannot read audit history');
SELECT throws_ok(format('SELECT venture_cmd.admin_status_history(%L,%L,%L)',:'admin',:'org','57000000-0000-4000-8002-000000000001'),'22023','invalid history cursor','cursor from another organisation is rejected');
SELECT throws_ok(format('SELECT venture_cmd.admin_status_history(%L,%L,NULL)',:'admin','57000000-0000-4000-8000-000000000099'),'42501','not permitted','unknown organisation audit is unavailable');
SELECT is(jsonb_array_length(venture_cmd.admin_status_history(:'admin',:'org',NULL)->'events'),20,'history returns a bounded first page');
SELECT is(venture_cmd.admin_status_history(:'admin',:'org',NULL)->'events'->0->>'reason','Restored','latest event for the selected organisation comes first');
SELECT is(venture_cmd.admin_status_history(:'admin',:'org',NULL)->'events'->1->>'changed','false','no-op is distinct from a status transition');
SELECT is(venture_cmd.admin_status_history(:'admin',:'org',NULL)->>'nextBeforeRequest','57000000-0000-4000-8001-000000000006','stable cursor uses request id to break timestamp ties');
SELECT is(jsonb_array_length(venture_cmd.admin_status_history(:'admin',:'org','57000000-0000-4000-8001-000000000006')->'events'),5,'older page does not repeat its boundary');
SELECT is(venture_cmd.admin_status_history(:'admin',:'org','57000000-0000-4000-8001-000000000006')->'nextBeforeRequest','null'::jsonb,'last page has no next cursor');
RESET ROLE;
SELECT * FROM finish();
ROLLBACK;
