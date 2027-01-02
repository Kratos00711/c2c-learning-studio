BEGIN;
SELECT plan(35);
\set org '71000000-0000-4000-8000-000000000001'
\set other '71000000-0000-4000-8000-000000000002'
\set course '71000000-0000-4000-8000-000000000003'
\set student '71000000-0000-4000-8000-000000000011'
\set author '71000000-0000-4000-8000-000000000012'
\set admin '71000000-0000-4000-8000-000000000013'
\set outsider '71000000-0000-4000-8000-000000000014'
\set ticket '71000000-0000-4000-8000-000000000021'
\set staff_ticket '71000000-0000-4000-8000-000000000022'
\set admin_request '71000000-0000-4000-8000-000000000031'
\set reopen_request '71000000-0000-4000-8000-000000000032'
INSERT INTO venture_data.organizations(org_id) VALUES(:'org'),(:'other');
INSERT INTO venture_data.people(person_id,auth_subject,eligible_until) VALUES
 (:'student',:'student',clock_timestamp()+interval '1 day'),(:'author',:'author',clock_timestamp()+interval '1 day'),
 (:'admin',:'admin',clock_timestamp()+interval '1 day'),(:'outsider',:'outsider',clock_timestamp()+interval '1 day');
INSERT INTO venture_data.org_members(org_id,person_id,can_author) VALUES(:'org',:'author',true),(:'org',:'admin',false);
INSERT INTO venture_data.courses(org_id,course_id,title) VALUES(:'org',:'course','Support course');
INSERT INTO venture_data.enrollments(org_id,course_id,person_id) VALUES(:'org',:'course',:'student'),(:'org',:'course',:'outsider');
INSERT INTO venture_data.platform_admins(person_id,active) VALUES(:'admin',true);

SELECT ok((SELECT relforcerowsecurity FROM pg_class WHERE oid='venture_data.support_requests'::regclass),'support requests force row security');
SELECT ok((SELECT relforcerowsecurity FROM pg_class WHERE oid='venture_audit.support_request_events'::regclass),'support audit forces row security');
SELECT ok(NOT has_table_privilege('venture_gateway','venture_data.support_requests','SELECT'),'gateway cannot query support requests directly');
SELECT ok(NOT has_table_privilege('venture_gateway','venture_data.support_requests','INSERT'),'gateway cannot insert support requests directly');
SELECT ok(NOT has_function_privilege('authenticated','venture_cmd.create_support_request(uuid,uuid,text,uuid,text,text,text)','EXECUTE'),'browser SQL roles cannot execute ticket creation');
SELECT ok(NOT has_table_privilege('authenticated','venture_data.support_requests','SELECT'),'authenticated users have no direct support table access');

SELECT venture_cmd.create_support_request(:'student',:'org','student',:'ticket','complaint','Course access issue','I cannot open the published lesson.') AS created \gset
SELECT is(:'created'::jsonb->>'state','open','new request starts open');
SELECT is((:'created'::jsonb->>'version')::int,1,'new request starts at version one');
SELECT is((:'created'::jsonb->>'replayed')::boolean,false,'first submission is not a replay');
SELECT is((venture_cmd.create_support_request(:'student',:'org','student',:'ticket','complaint','Course access issue','I cannot open the published lesson.')->>'replayed')::boolean,true,'same ticket request retries idempotently');
SELECT throws_ok(format('SELECT venture_cmd.create_support_request(%L,%L,%L,%L,%L,%L,%L)',:'student',:'org','student',:'ticket','complaint','Changed title','Changed text'),'55000','support request changed','ticket retry cannot alter submitted text');
SELECT throws_ok(format('SELECT venture_cmd.create_support_request(%L,%L,%L,%L,%L,%L,%L)',:'student',:'other','student',gen_random_uuid(),'support','Other tenant','No access'),'42501','not permitted','student cannot create a ticket in another organisation');
SELECT throws_ok(format('SELECT venture_cmd.create_support_request(%L,%L,%L,%L,%L,%L,%L)',:'student',:'org','organisation',gen_random_uuid(),'support','Wrong workspace','No access'),'42501','not permitted','student cannot create an organisation ticket');
SELECT throws_ok(format('SELECT venture_cmd.create_support_request(%L,%L,%L,%L,%L,%L,%L)',:'student',:'org','student',gen_random_uuid(),'unknown','Invalid category','No access'),'22023','invalid support request','unsupported category is rejected');
SELECT throws_ok(format('SELECT venture_cmd.create_support_request(%L,%L,%L,%L,%L,%L,%L)',:'student',:'org','student',gen_random_uuid(),'support','   ','No title'),'22023','invalid support request','blank title is rejected');
SELECT throws_ok(format('SELECT venture_cmd.create_support_request(%L,%L,%L,%L,%L,%L,%L)',:'student',:'org','student',gen_random_uuid(),'support','Long details',repeat('x',4001)),'22023','invalid support request','oversized details are rejected');
SELECT is(jsonb_array_length(venture_cmd.support_request_page(:'student',:'org','student',NULL,NULL)->'requests'),1,'student sees their own scoped request');
SELECT is(jsonb_array_length(venture_cmd.support_request_page(:'outsider',:'org','student',NULL,NULL)->'requests'),0,'another enrolled learner cannot see the request');
SELECT throws_ok(format('SELECT venture_cmd.support_request_page(%L,%L,%L,NULL,NULL)',:'student',:'other','student'),'42501','not permitted','student request page rejects another tenant');
SELECT venture_cmd.create_support_request(:'author',:'org','organisation',:'staff_ticket','support','Author access','Please check my course assignment.') AS staff_created \gset
SELECT is(:'staff_created'::jsonb->>'state','open','organisation member can submit support request');
SELECT is(jsonb_array_length(venture_cmd.support_request_page(:'student',:'org','student',NULL,NULL)->'requests'),1,'student page does not mix organisation requests');
SELECT throws_ok(format('SELECT venture_cmd.admin_support_request_page(%L,NULL,NULL)',:'outsider'),'42501','not permitted','non-admin cannot read global support queue');
SELECT is(jsonb_array_length(venture_cmd.admin_support_request_page(:'admin',NULL,NULL)->'requests'),2,'platform admin sees support queue');
SELECT is((venture_cmd.admin_support_request_page(:'admin',NULL,NULL)->'requests'->0->>'ticketId'),:'staff_ticket','admin queue is ordered by newest request');
SELECT venture_cmd.respond_support_request(:'admin',:'ticket',1,:'admin_request','resolved','The lesson is available again.') AS response \gset
SELECT is(:'response'::jsonb->>'state','resolved','admin resolves support request');
SELECT is((:'response'::jsonb->>'version')::int,2,'admin response advances request version');
SELECT is((venture_cmd.respond_support_request(:'admin',:'ticket',1,:'admin_request','resolved','The lesson is available again.')->>'replayed')::boolean,true,'same admin response retries idempotently');
SELECT throws_ok(format('SELECT venture_cmd.respond_support_request(%L,%L,1,%L,%L,%L)',:'admin',:'ticket',:'admin_request','resolved','Different response'),'55000','support request changed','admin request key cannot be reused with changed response');
SELECT throws_ok(format('SELECT venture_cmd.respond_support_request(%L,%L,1,gen_random_uuid(),%L,%L)',:'admin',:'ticket','in_progress','Stale update'),'55000','support request changed','stale support response is rejected');
SELECT throws_ok(format('SELECT venture_cmd.respond_support_request(%L,%L,1,gen_random_uuid(),%L,%L)',:'outsider',:'ticket','resolved','No access'),'42501','not permitted','non-admin cannot respond');
SELECT is(venture_cmd.support_request_page(:'student',:'org','student',NULL,NULL)->'requests'->0->>'staffResponse','The lesson is available again.','requester sees the published admin response');
SELECT venture_cmd.respond_support_request(:'admin',:'ticket',2,:'reopen_request','in_progress','') AS reopened \gset
SELECT is(:'reopened'::jsonb->>'state','in_progress','admin can reopen a resolved request');
SELECT is((venture_cmd.support_request_page(:'student',:'org','student',NULL,NULL)->'requests'->0->>'version')::int,3,'requester sees latest lifecycle version');
SELECT is((SELECT count(*)::int FROM venture_audit.support_request_events WHERE ticket_id=:'ticket'),3,'submission, resolution and reopening are audited');
SELECT ok(NOT has_table_privilege('authenticated','venture_audit.support_request_events','SELECT'),'browser SQL roles cannot read support audit history');
SELECT * FROM finish();
ROLLBACK;
