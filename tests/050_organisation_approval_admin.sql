BEGIN;
SELECT plan(20);
\set org '9c500000-0000-4000-8000-000000000001'
\set pending_org '9c500000-0000-4000-8000-000000000002'
\set admin '9c500000-0000-4000-8000-000000000011'
\set subject '9c500000-0000-4000-8000-000000000021'
\set request '9c500000-0000-4000-8000-000000000031'
\set request2 '9c500000-0000-4000-8000-000000000032'

INSERT INTO venture_data.organizations(org_id,active,approval_state) VALUES
 (:'org',true,'pending'),(:'pending_org',true,'pending');
INSERT INTO venture_data.people(person_id,auth_subject,active,eligible_until)
 VALUES(:'admin',:'subject',true,statement_timestamp()+interval '7 days');
INSERT INTO venture_data.platform_admins(person_id,active) VALUES (:'admin',true);

SET LOCAL ROLE venture_gateway;
SELECT throws_ok(format('SELECT venture_cmd.admin_set_organisation_approval(%L,%L,%L,%L,%L)',
 '9c500000-0000-4000-8000-000000000099',:'org','approved',:'request','Operator checked setup'),
 '42501',NULL,'non-admin cannot decide organisation approval');
SELECT throws_ok(format('SELECT venture_cmd.admin_set_organisation_approval(%L,%L,%L,%L,%L)',
 :'subject','9c500000-0000-4000-8000-000000000099','approved',:'request','Operator checked setup'),
 '42501',NULL,'admin cannot decide an unknown organisation');
SELECT throws_ok(format('SELECT venture_cmd.admin_set_organisation_approval(%L,%L,%L,%L,%L)',
 :'subject',:'org','verified',:'request','Operator checked setup'),
 '22023',NULL,'unsupported approval state is rejected');
SELECT throws_ok(format('SELECT venture_cmd.admin_set_organisation_approval(%L,%L,%L,%L,%L)',
 :'subject',:'org',NULL,:'request','Operator checked setup'),
 '22023',NULL,'null approval state is rejected');
SELECT is((venture_cmd.admin_set_organisation_approval(:'subject',:'org','approved',:'request','Synthetic pre-provisioned org reviewed')->>'changed')::boolean,true,
 'admin can approve a pending synthetic organisation');
SELECT is((venture_cmd.admin_set_organisation_approval(:'subject',:'org','approved',:'request','Synthetic pre-provisioned org reviewed')->>'replayed')::boolean,true,
 'exact retry replays the original approval decision');
SELECT throws_ok(format('SELECT venture_cmd.admin_set_organisation_approval(%L,%L,%L,%L,%L)',
 :'subject',:'org','rejected',:'request','Conflicting reuse'),'55000','request conflict','request id cannot be reused with another decision');
SELECT is((venture_cmd.admin_set_organisation_approval(:'subject',:'org','rejected',:'request2','Internal review rejected')->>'state'),'rejected',
 'admin can reject an approved synthetic organisation');
RESET ROLE;
SELECT is((SELECT active FROM venture_data.organizations WHERE org_id=:'org'),true,
 'approval decision leaves suspension status unchanged');
SELECT is((SELECT count(*)::int FROM venture_audit.organisation_approval_events WHERE org_id=:'org'),2,
 'each distinct approval decision has one append-only audit event');
SET LOCAL ROLE venture_gateway;
SELECT lives_ok(format('SELECT venture_cmd.admin_organisation_approval_history_page(%L,%L,NULL,NULL)',:'subject',:'org'),
 'platform admin can inspect approval history');
SELECT throws_ok(format('SELECT venture_cmd.admin_organisation_approval_history_page(%L,%L,NULL,%L)',:'subject',:'org',:'request'),
 '22023',NULL,'history cursor requires timestamp and request id together');

-- Create older deterministic audit entries to cover the composite keyset
-- boundary without depending on wall-clock ties or UUID lexical order.
RESET ROLE;
INSERT INTO venture_audit.organisation_approval_events(request_id,org_id,actor,previous_state,target_state,reason,changed,occurred_at)
SELECT ('9c500000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,:'org',:'admin',
       'pending','approved','History pagination fixture',true,
       statement_timestamp()-make_interval(mins=>n)
FROM generate_series(1,20) n;
SET LOCAL ROLE venture_gateway;
SELECT venture_cmd.admin_organisation_page(:'subject',NULL) AS admin_page \gset
SELECT is((SELECT item->>'approvalState' FROM jsonb_array_elements(:'admin_page'::jsonb->'organisations') item
 WHERE item->>'organisationId'=:'org'),'rejected','admin directory retains rejected organisations');
SELECT is((SELECT item->>'approvalState' FROM jsonb_array_elements(:'admin_page'::jsonb->'organisations') item
 WHERE item->>'organisationId'=:'pending_org'),'pending','admin directory retains pending organisations');
SELECT venture_cmd.admin_organisation_approval_history_page(:'subject',:'org',NULL,NULL) AS history_one \gset
SELECT is(jsonb_array_length(:'history_one'::jsonb->'events'),20,'first approval history page returns 20 events');
SELECT ok(:'history_one'::jsonb->'nextBefore' IS NOT NULL,'first history page includes composite cursor');
SELECT venture_cmd.admin_organisation_approval_history_page(
 :'subject',:'org',(:'history_one'::jsonb->'nextBefore'->>'occurredAt')::timestamptz,
 (:'history_one'::jsonb->'nextBefore'->>'requestId')::uuid
) AS history_two \gset
SELECT is(jsonb_array_length(:'history_two'::jsonb->'events'),2,'second history page returns remaining events');
SELECT is((SELECT count(DISTINCT event->>'requestId')::int FROM (
 SELECT jsonb_array_elements(:'history_one'::jsonb->'events') AS event
 UNION ALL
 SELECT jsonb_array_elements(:'history_two'::jsonb->'events') AS event
) pages),22,'composite cursor pages are complete with no repeated event');
RESET ROLE;
SELECT is(has_table_privilege('venture_gateway','venture_audit.organisation_approval_events','SELECT'),false,
 'gateway cannot read approval audit table directly');
SET LOCAL ROLE venture_gateway;
SELECT is(has_function_privilege('venture_gateway','venture_cmd.admin_set_organisation_approval(uuid,uuid,text,uuid,text)','EXECUTE'),true,
 'gateway can call the fixed admin decision command');
RESET ROLE;
SELECT * FROM finish();
ROLLBACK;
