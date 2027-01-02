BEGIN;
SELECT plan(27);
INSERT INTO venture_data.people(person_id,auth_subject,active,eligible_until) VALUES
 ('98000000-0000-4000-8000-000000000001','98000000-0000-4000-8000-000000000101',true,now()+interval '1 day'),
 ('98000000-0000-4000-8000-000000000002','98000000-0000-4000-8000-000000000102',true,now()-interval '1 day'),
 ('98000000-0000-4000-8000-000000000003','98000000-0000-4000-8000-000000000103',true,now()+interval '1 day'),
 ('98000000-0000-4000-8000-000000000004','98000000-0000-4000-8000-000000000104',true,now()-interval '1 day'),
 ('98000000-0000-4000-8000-000000000005','98000000-0000-4000-8000-000000000105',false,now()+interval '1 day'),
 ('98000000-0000-4000-8000-000000000006','98000000-0000-4000-8000-000000000106',true,now()+interval '200 days');
INSERT INTO venture_data.platform_admins(person_id,active) VALUES
 ('98000000-0000-4000-8000-000000000001',true),
 ('98000000-0000-4000-8000-000000000004',true),
 ('98000000-0000-4000-8000-000000000005',true);
SELECT ok((SELECT relrowsecurity AND relforcerowsecurity FROM pg_class WHERE oid='venture_audit.person_eligibility_events'::regclass),'eligibility audit forces row security');
SELECT is(has_table_privilege('venture_gateway','venture_audit.person_eligibility_events','SELECT'),false,'gateway cannot read eligibility audit directly');
SELECT is(has_table_privilege('venture_admin_operator','venture_audit.person_eligibility_events','UPDATE'),false,'admin cannot update eligibility audit');
SELECT is(has_table_privilege('venture_admin_operator','venture_audit.person_eligibility_events','DELETE'),false,'admin cannot delete eligibility audit');
SELECT is(has_table_privilege('venture_gateway','venture_data.people','UPDATE'),false,'gateway cannot update account eligibility directly');
SELECT is(has_function_privilege('anon','venture_cmd.admin_renew_person_eligibility(uuid,uuid,uuid,integer,text)','EXECUTE'),false,'anonymous cannot call eligibility renewal');
SELECT is(has_function_privilege('authenticated','venture_cmd.admin_renew_person_eligibility(uuid,uuid,uuid,integer,text)','EXECUTE'),false,'authenticated cannot call eligibility renewal directly');
SELECT is(has_function_privilege('venture_gateway','venture_cmd.admin_renew_person_eligibility(uuid,uuid,uuid,integer,text)','EXECUTE'),true,'server gateway can call eligibility renewal');
SET LOCAL ROLE venture_gateway;
SELECT throws_ok($$SELECT venture_cmd.admin_renew_person_eligibility('98000000-0000-4000-8000-000000000101','98000000-0000-4000-8000-000000000001','98000000-0000-4000-8000-000000000201',90,'Self renewal')$$,'42501','not permitted','admin cannot renew own eligibility');
SELECT throws_ok($$SELECT venture_cmd.admin_renew_person_eligibility('98000000-0000-4000-8000-000000000101','98000000-0000-4000-8000-000000000002','98000000-0000-4000-8000-000000000202',0,'Invalid duration')$$,'22023','invalid input','zero-day renewal is rejected');
SELECT throws_ok($$SELECT venture_cmd.admin_renew_person_eligibility('98000000-0000-4000-8000-000000000101','98000000-0000-4000-8000-000000000002','98000000-0000-4000-8000-000000000203',366,'Invalid duration')$$,'22023','invalid input','renewal beyond 365 days is rejected');
SELECT throws_ok($$SELECT venture_cmd.admin_renew_person_eligibility('98000000-0000-4000-8000-000000000101','98000000-0000-4000-8000-000000000002','98000000-0000-4000-8000-000000000204',90,'   ')$$,'22023','invalid input','blank reason is rejected');
SELECT throws_ok($$SELECT venture_cmd.admin_renew_person_eligibility('98000000-0000-4000-8000-000000000103','98000000-0000-4000-8000-000000000002','98000000-0000-4000-8000-000000000205',90,'Not an admin')$$,'42501','not permitted','non-admin cannot renew eligibility');
SELECT throws_ok($$SELECT venture_cmd.admin_renew_person_eligibility('98000000-0000-4000-8000-000000000104','98000000-0000-4000-8000-000000000002','98000000-0000-4000-8000-000000000206',90,'Expired admin')$$,'42501','not permitted','expired admin cannot renew eligibility');
SELECT throws_ok($$SELECT venture_cmd.admin_renew_person_eligibility('98000000-0000-4000-8000-000000000105','98000000-0000-4000-8000-000000000002','98000000-0000-4000-8000-000000000207',90,'Inactive admin')$$,'42501','not permitted','inactive admin cannot renew eligibility');
SELECT throws_ok($$SELECT venture_cmd.admin_renew_person_eligibility('98000000-0000-4000-8000-000000000101','98000000-0000-4000-8000-000000000005','98000000-0000-4000-8000-000000000208',90,'Inactive target')$$,'42501','not permitted','inactive target cannot have eligibility renewed');
SELECT throws_ok($$SELECT venture_cmd.admin_renew_person_eligibility('98000000-0000-4000-8000-000000000101','98000000-0000-4000-8000-000000000099','98000000-0000-4000-8000-000000000209',90,'Unknown target')$$,'42501','not permitted','unknown target cannot have eligibility renewed');
SELECT is(venture_cmd.admin_renew_person_eligibility('98000000-0000-4000-8000-000000000101','98000000-0000-4000-8000-000000000002','98000000-0000-4000-8000-000000000210',90,'Synthetic eligibility verification')->>'changed','true','expired active account eligibility is renewed');
RESET ROLE;
SELECT ok((SELECT active AND eligible_until>clock_timestamp()+interval '89 days' FROM venture_data.people WHERE person_id='98000000-0000-4000-8000-000000000002'),'renewal changes eligibility without changing account activity');
SELECT is((SELECT count(*)::int FROM venture_audit.person_eligibility_events WHERE request_id='98000000-0000-4000-8000-000000000210'),1,'renewal writes one immutable audit event');
SELECT is((SELECT requested_days FROM venture_audit.person_eligibility_events WHERE request_id='98000000-0000-4000-8000-000000000210'),90,'audit records the requested duration');
SET LOCAL ROLE venture_gateway;
SELECT is(venture_cmd.admin_renew_person_eligibility('98000000-0000-4000-8000-000000000101','98000000-0000-4000-8000-000000000002','98000000-0000-4000-8000-000000000210',90,'Synthetic eligibility verification')->>'replayed','true','identical retry returns the recorded result');
SELECT throws_ok($$SELECT venture_cmd.admin_renew_person_eligibility('98000000-0000-4000-8000-000000000101','98000000-0000-4000-8000-000000000002','98000000-0000-4000-8000-000000000210',180,'Synthetic eligibility verification')$$,'55000','request conflict','retry cannot change requested duration');
SELECT throws_ok($$SELECT venture_cmd.admin_renew_person_eligibility('98000000-0000-4000-8000-000000000101','98000000-0000-4000-8000-000000000002','98000000-0000-4000-8000-000000000210',90,'Changed reason')$$,'55000','request conflict','retry cannot change reason');
RESET ROLE;
SELECT is((SELECT count(*)::int FROM venture_audit.person_eligibility_events WHERE request_id='98000000-0000-4000-8000-000000000210'),1,'retries do not duplicate the audit event');
SET LOCAL ROLE venture_gateway;
SELECT is(venture_cmd.admin_renew_person_eligibility('98000000-0000-4000-8000-000000000101','98000000-0000-4000-8000-000000000006','98000000-0000-4000-8000-000000000211',30,'Keep longer existing eligibility')->>'changed','false','renewal never shortens a longer eligibility window');
RESET ROLE;
SELECT ok((SELECT eligible_until>clock_timestamp()+interval '199 days' FROM venture_data.people WHERE person_id='98000000-0000-4000-8000-000000000006'),'longer eligibility remains unchanged');
SELECT * FROM finish();
ROLLBACK;
