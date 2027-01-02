BEGIN;
SELECT plan(30);
INSERT INTO venture_data.people(person_id,auth_subject,active,eligible_until) VALUES
 ('96000000-0000-4000-8000-000000000001','96000000-0000-4000-8000-000000000101',true,now()+interval '1 day'),
 ('96000000-0000-4000-8000-000000000002','96000000-0000-4000-8000-000000000102',true,now()+interval '1 day'),
 ('96000000-0000-4000-8000-000000000003','96000000-0000-4000-8000-000000000103',true,now()+interval '1 day'),
 ('96000000-0000-4000-8000-000000000004','96000000-0000-4000-8000-000000000104',true,now()-interval '1 day'),
 ('96000000-0000-4000-8000-000000000005','96000000-0000-4000-8000-000000000105',false,now()+interval '1 day');
INSERT INTO venture_data.platform_admins(person_id,active) VALUES
 ('96000000-0000-4000-8000-000000000001',true),
 ('96000000-0000-4000-8000-000000000003',true),
 ('96000000-0000-4000-8000-000000000004',true);
INSERT INTO venture_data.people(person_id,auth_subject,active,eligible_until)
 SELECT ('97000000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,
        ('97100000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,true,now()+interval '1 day'
 FROM generate_series(1,27) AS n;
SELECT is(has_table_privilege('venture_gateway','venture_data.people','SELECT'),false,'gateway cannot read people directly');
SELECT is(has_table_privilege('venture_gateway','venture_audit.person_access_events','SELECT'),false,'gateway cannot read access audit directly');
SELECT is(has_table_privilege('venture_admin_operator','venture_audit.person_access_events','UPDATE'),false,'operator cannot rewrite access audit');
SELECT is(has_table_privilege('venture_admin_operator','venture_audit.person_access_events','DELETE'),false,'operator cannot delete access audit');
SELECT is((SELECT relrowsecurity AND relforcerowsecurity FROM pg_class WHERE oid='venture_audit.person_access_events'::regclass),true,'account access audit forces row security');
SET LOCAL ROLE venture_gateway;
SELECT is((SELECT item->>'active' FROM jsonb_array_elements(venture_cmd.admin_person_access_page('96000000-0000-4000-8000-000000000101',NULL)->'accounts') item WHERE item->>'accountId'='96000000-0000-4000-8000-000000000002'),'true','admin page returns account status');
SELECT is((SELECT item->>'platformAdmin' FROM jsonb_array_elements(venture_cmd.admin_person_access_page('96000000-0000-4000-8000-000000000101',NULL)->'accounts') item WHERE item->>'accountId'='96000000-0000-4000-8000-000000000003'),'true','admin page distinguishes active platform admin');
SELECT is((SELECT item->>'eligibleUntil' FROM jsonb_array_elements(venture_cmd.admin_person_access_page('96000000-0000-4000-8000-000000000101',NULL)->'accounts') item WHERE item->>'accountId'='96000000-0000-4000-8000-000000000004') IS NOT NULL,true,'admin page includes eligibility expiry');
SELECT is((SELECT item->>'isSelf' FROM jsonb_array_elements(venture_cmd.admin_person_access_page('96000000-0000-4000-8000-000000000101',NULL)->'accounts') item WHERE item->>'accountId'='96000000-0000-4000-8000-000000000001'),'true','admin page marks the signed-in operator account');
SELECT is((SELECT string_agg(k.key,',' ORDER BY k.key) FROM jsonb_object_keys((venture_cmd.admin_person_access_page('96000000-0000-4000-8000-000000000101',NULL)->'accounts')->0) AS k(key)),'accountId,active,eligibleUntil,isSelf,platformAdmin','account projection contains only scoped access fields');
SELECT is(jsonb_array_length(venture_cmd.admin_person_access_page('96000000-0000-4000-8000-000000000101',NULL)->'accounts'),25,'admin account pages are bounded to twenty-five');
SELECT is((venture_cmd.admin_person_access_page('96000000-0000-4000-8000-000000000101',NULL)->>'nextAfter') IS NOT NULL,true,'admin account first page returns a continuation cursor');
SELECT is(jsonb_array_length(venture_cmd.admin_person_access_page('96000000-0000-4000-8000-000000000101',(venture_cmd.admin_person_access_page('96000000-0000-4000-8000-000000000101',NULL)->>'nextAfter')::uuid)->'accounts'),7,'admin account cursor returns every remaining account');
SELECT is(jsonb_typeof(venture_cmd.admin_person_access_page('96000000-0000-4000-8000-000000000101',(venture_cmd.admin_person_access_page('96000000-0000-4000-8000-000000000101',NULL)->>'nextAfter')::uuid)->'nextAfter'),'null','last admin account page has no cursor');
SELECT is(has_function_privilege('anon','venture_cmd.admin_person_access_page(uuid,uuid)','EXECUTE'),false,'anon cannot call account page');
SELECT is(has_function_privilege('authenticated','venture_cmd.admin_revoke_person_access(uuid,uuid,uuid,text)','EXECUTE'),false,'authenticated cannot call revocation directly');
SELECT is(has_function_privilege('venture_gateway','venture_cmd.admin_revoke_person_access(uuid,uuid,uuid,text)','EXECUTE'),true,'server gateway can call revocation');
SELECT throws_ok($$SELECT venture_cmd.admin_revoke_person_access('96000000-0000-4000-8000-000000000101','96000000-0000-4000-8000-000000000001','96000000-0000-4000-8000-000000000201','Self revoke')$$,'42501','not permitted','admin cannot revoke own account');
SELECT throws_ok($$SELECT venture_cmd.admin_person_access_page('96000000-0000-4000-8000-000000000105',NULL)$$,'42501','not permitted','inactive user cannot list account access');
SELECT throws_ok($$SELECT venture_cmd.admin_person_access_page('96000000-0000-4000-8000-000000000104',NULL)$$,'42501','not permitted','expired admin cannot list account access');
SELECT throws_ok($$SELECT venture_cmd.admin_revoke_person_access('96000000-0000-4000-8000-000000000102','96000000-0000-4000-8000-000000000002','96000000-0000-4000-8000-000000000202','Not an administrator')$$,'42501','not permitted','non-admin cannot revoke another account');
SELECT is(venture_cmd.admin_revoke_person_access('96000000-0000-4000-8000-000000000101','96000000-0000-4000-8000-000000000003','96000000-0000-4000-8000-000000000203','Synthetic revocation review')->>'changed','true','revocation records a state change');
RESET ROLE;
SELECT is((SELECT active FROM venture_data.people WHERE person_id='96000000-0000-4000-8000-000000000003'),false,'revocation disables the person account');
SELECT is((SELECT active FROM venture_data.platform_admins WHERE person_id='96000000-0000-4000-8000-000000000003'),false,'revocation removes platform admin access too');
SET LOCAL ROLE venture_gateway;
SELECT throws_ok($$SELECT venture_cmd.admin_person_access_page('96000000-0000-4000-8000-000000000103',NULL)$$,'42501','not permitted','revoked platform admin cannot read account list');
SELECT is(venture_cmd.admin_revoke_person_access('96000000-0000-4000-8000-000000000101','96000000-0000-4000-8000-000000000003','96000000-0000-4000-8000-000000000203','Synthetic revocation review')->>'replayed','true','same revocation request is idempotent');
SELECT throws_ok($$SELECT venture_cmd.admin_revoke_person_access('96000000-0000-4000-8000-000000000101','96000000-0000-4000-8000-000000000003','96000000-0000-4000-8000-000000000203','Changed reason')$$,'55000','request conflict','request id cannot be reused with changed intent');
RESET ROLE;
SELECT is((SELECT count(*)::int FROM venture_audit.person_access_events WHERE request_id='96000000-0000-4000-8000-000000000203'),1,'one append-only audit event is written');
SELECT is((SELECT previous_platform_admin_active AND NOT target_platform_admin_active AND changed FROM venture_audit.person_access_events WHERE request_id='96000000-0000-4000-8000-000000000203'),true,'audit captures both person and admin role revocation');
SET LOCAL ROLE venture_gateway;
SELECT throws_ok($$SELECT venture_cmd.admin_revoke_person_access('96000000-0000-4000-8000-000000000101','96000000-0000-4000-8000-000000000099','96000000-0000-4000-8000-000000000204','Unknown account')$$,'42501','not permitted','unknown target cannot be revoked');
RESET ROLE;
SELECT * FROM finish();
ROLLBACK;
