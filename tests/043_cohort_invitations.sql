BEGIN;
SELECT plan(45);
\set org '7b000000-0000-4000-8000-000000000001'
\set other '7b000000-0000-4000-8000-000000000002'
\set course '7b000000-0000-4001-8000-000000000001'
\set other_course '7b000000-0000-4001-8000-000000000002'
\set cohort '7b000000-0000-4002-8000-000000000001'
\set author '7b000000-0000-4000-8000-000000000011'
\set grader '7b000000-0000-4000-8000-000000000012'
\set learner '7b000000-0000-4000-8000-000000000013'
\set learner2 '7b000000-0000-4000-8000-000000000014'
\set outsider '7b000000-0000-4000-8000-000000000015'
\set request1 '7b000000-0000-4003-8000-000000000001'
\set request2 '7b000000-0000-4003-8000-000000000002'
\set request3 '7b000000-0000-4003-8000-000000000003'
\set request4 '7b000000-0000-4003-8000-000000000004'
\set request5 '7b000000-0000-4003-8000-000000000005'
\set request6 '7b000000-0000-4003-8000-000000000006'
\set request7 '7b000000-0000-4003-8000-000000000007'
INSERT INTO venture_data.organizations(org_id) VALUES(:'org'),(:'other');
INSERT INTO venture_data.people(person_id,auth_subject,eligible_until) VALUES
 (:'author',:'author',clock_timestamp()+interval '1 day'),(:'grader',:'grader',clock_timestamp()+interval '1 day'),
 (:'learner',:'learner',clock_timestamp()+interval '1 day'),(:'learner2',:'learner2',clock_timestamp()+interval '1 day'),
 (:'outsider',:'outsider',clock_timestamp()+interval '1 day');
INSERT INTO venture_data.org_members(org_id,person_id,can_author) VALUES
 (:'org',:'author',true),(:'org',:'grader',false),(:'org',:'learner',false),(:'org',:'learner2',false);
INSERT INTO venture_data.courses(org_id,course_id,title) VALUES
 (:'org',:'course','Invitation course'),(:'org',:'other_course','Other course');
INSERT INTO venture_data.course_staff(org_id,course_id,person_id,can_grade) VALUES
 (:'org',:'course',:'author',true),(:'org',:'course',:'grader',true);
INSERT INTO venture_data.enrollments(org_id,course_id,person_id) VALUES
 (:'org',:'course',:'learner'),(:'org',:'course',:'learner2'),(:'org',:'other_course',:'outsider');
INSERT INTO venture_data.course_cohorts(org_id,course_id,cohort_id,title,created_by)
 VALUES(:'org',:'course',:'cohort','Invitation cohort',:'author');
SET LOCAL ROLE venture_gateway;
SELECT venture_cmd.create_cohort_invitation(:'author',:'org',:'course',:'cohort',:'learner',1,decode(repeat('11',32),'hex'),:'request1') AS created \gset
SELECT is(:'created'::jsonb->>'status','pending','author creates a pending one-week invitation');
SELECT is(:'created'::jsonb->>'cohortTitle','Invitation cohort','safe result includes the cohort title for the student prompt');
SELECT ok(:'created'::jsonb->>'expiresAt' IS NOT NULL,'safe result includes the invitation expiry');
SELECT ok(NOT (:'created'::jsonb ? 'tokenHash'),'safe result never includes the token hash');
SELECT is(venture_cmd.create_cohort_invitation(:'author',:'org',:'course',:'cohort',:'learner',1,decode(repeat('11',32),'hex'),:'request1')->>'inviteId',:'created'::jsonb->>'inviteId','same create request is idempotent');
SELECT throws_ok(format('SELECT venture_cmd.create_cohort_invitation(%L,%L,%L,%L,%L,1,decode(repeat(''22'',32),''hex''),%L)',:'author',:'org',:'course',:'cohort',:'learner',:'request1'),'55000','cohort invitation conflict','request id cannot be reused with changed token intent');
SELECT throws_ok(format('SELECT venture_cmd.create_cohort_invitation(%L,%L,%L,%L,%L,1,decode(repeat(''33'',32),''hex''),%L)',:'author',:'org',:'course',:'cohort',:'learner',:'request2'),'55000','cohort invitation conflict','only one live invitation can target a learner in a cohort');
SELECT throws_ok(format('SELECT venture_cmd.create_cohort_invitation(%L,%L,%L,%L,%L,2,decode(repeat(''44'',32),''hex''),%L)',:'author',:'org',:'course',:'cohort',:'learner2',:'request2'),'55000','cohort invitation conflict','stale cohort version is rejected');
SELECT throws_ok(format('SELECT venture_cmd.create_cohort_invitation(%L,%L,%L,%L,%L,1,decode(repeat(''55'',32),''hex''),%L)',:'grader',:'org',:'course',:'cohort',:'learner2',:'request2'),'42501','not permitted','grader without author capability cannot create invitation');
SELECT throws_ok(format('SELECT venture_cmd.create_cohort_invitation(%L,%L,%L,%L,%L,1,decode(repeat(''55'',32),''hex''),%L)',:'author',:'other',:'course',:'cohort',:'learner2',:'request2'),'42501','not permitted','author cannot cross organisation boundary');
SELECT throws_ok(format('SELECT venture_cmd.create_cohort_invitation(%L,%L,%L,%L,%L,1,decode(repeat(''55'',32),''hex''),%L)',:'author',:'org',:'course',:'cohort',:'outsider',:'request2'),'55000','cohort invitation conflict','learner without exact course enrollment cannot be invited');
SELECT throws_ok(format('SELECT venture_cmd.create_cohort_invitation(%L,%L,%L,%L,%L,1,decode(repeat(''55'',32),''hex''),%L)',:'learner',:'org',:'course',:'cohort',:'learner2',:'request2'),'42501','not permitted','learner cannot create invitations');
SELECT throws_ok(format('SELECT venture_cmd.create_cohort_invitation(%L,%L,%L,%L,%L,1,decode(repeat(''55'',31),''hex''),%L)',:'author',:'org',:'course',:'cohort',:'learner2',:'request2'),'22023','invalid cohort invitation','token hash must be exactly 32 bytes');
SELECT venture_cmd.cohort_invitation_page(:'author',:'org',:'course',:'cohort',NULL) AS page \gset
SELECT is(jsonb_array_length(:'page'::jsonb->'invitations'),1,'author lists invitation metadata');
SELECT ok(NOT (:'page'::jsonb->'invitations'->0 ? 'tokenHash'),'list projection omits stored token hash');
SELECT throws_ok(format('SELECT venture_cmd.cohort_invitation_page(%L,%L,%L,%L,NULL)',:'grader',:'org',:'course',:'cohort'),'42501','not permitted','grader without author capability cannot list invitations');
SELECT throws_ok(format('SELECT venture_cmd.cohort_invitation_page(%L,%L,%L,%L,NULL)',:'learner',:'org',:'course',:'cohort'),'42501','not permitted','learner cannot list invitations');
SELECT throws_ok(format('SELECT venture_cmd.accept_cohort_invitation(%L,decode(repeat(''11'',32),''hex''))',:'learner2'),'42501','invitation unavailable','wrong learner receives generic unavailable denial');
SELECT throws_ok(format('SELECT venture_cmd.accept_cohort_invitation(%L,decode(repeat(''99'',32),''hex''))',:'learner'),'42501','invitation unavailable','unknown token receives same generic unavailable denial');
SELECT venture_cmd.accept_cohort_invitation(:'learner',decode(repeat('11',32),'hex')) AS accepted \gset
SELECT is(:'accepted'::jsonb->>'status','accepted','intended learner accepts the invitation');
SELECT is(venture_cmd.accept_cohort_invitation(:'learner',decode(repeat('11',32),'hex'))::text,:'accepted'::jsonb::text,'same learner replay returns the exact result');
RESET ROLE;
SELECT is((SELECT count(*)::int FROM venture_data.cohort_members WHERE org_id=:'org' AND course_id=:'course' AND cohort_id=:'cohort' AND person_id=:'learner'),1,'accept creates exactly one cohort membership');
SELECT is((SELECT count(*)::int FROM venture_data.enrollments WHERE org_id=:'org' AND course_id=:'course' AND person_id=:'learner' AND active),1,'accept does not create or duplicate course enrollment');
SELECT is((SELECT count(*)::int FROM venture_audit.cohort_invitation_events WHERE org_id=:'org' AND invitation_id=(:'accepted'::jsonb->>'inviteId')::uuid AND action='accepted'),1,'accept replay does not duplicate audit');
SELECT is((SELECT version::int FROM venture_data.course_cohorts WHERE org_id=:'org' AND course_id=:'course' AND cohort_id=:'cohort'),2,'accepted membership advances cohort version once');
SET LOCAL ROLE venture_gateway;
SELECT is(venture_cmd.cohort_invitation_page(:'author',:'org',:'course',:'cohort',NULL)->'invitations'->0->>'status','accepted','staff list shows accepted state');
SELECT throws_ok(format('SELECT venture_cmd.revoke_cohort_invitation(%L,%L,%L,%L,%L,%L)',:'author',:'org',:'course',:'cohort',(:'accepted'::jsonb->>'inviteId'),:'request2'),'55000','cohort invitation conflict','accepted invitation cannot be revoked');
SELECT venture_cmd.create_cohort_invitation(:'author',:'org',:'course',:'cohort',:'learner2',2,decode(repeat('22',32),'hex'),:'request2') AS created2 \gset
SELECT throws_ok(format('SELECT venture_cmd.revoke_cohort_invitation(%L,%L,%L,%L,%L,%L)',:'grader',:'org',:'course',:'cohort',(:'created2'::jsonb->>'inviteId'),:'request3'),'42501','not permitted','grader without author capability cannot revoke invitations');
SELECT venture_cmd.revoke_cohort_invitation(:'author',:'org',:'course',:'cohort',(:'created2'::jsonb->>'inviteId')::uuid,:'request3') AS revoked \gset
SELECT is(:'revoked'::jsonb->>'status','revoked','author revokes a pending invitation');
SELECT is(venture_cmd.revoke_cohort_invitation(:'author',:'org',:'course',:'cohort',(:'created2'::jsonb->>'inviteId')::uuid,:'request3')::text,:'revoked'::jsonb::text,'same revoke request is idempotent');
SELECT throws_ok(format('SELECT venture_cmd.accept_cohort_invitation(%L,decode(repeat(''22'',32),''hex''))',:'learner2'),'42501','invitation unavailable','revoked token is generically unavailable');
SELECT throws_ok(format('SELECT venture_cmd.accept_cohort_invitation(%L,decode(repeat(''11'',32),''hex''))',:'outsider'),'42501','invitation unavailable','unenrolled or wrong identity does not disclose invitation state');
SELECT venture_cmd.create_cohort_invitation(:'author',:'org',:'course',:'cohort',:'learner2',2,decode(repeat('33',32),'hex'),:'request4') AS expiring \gset
RESET ROLE;
UPDATE venture_data.cohort_invitations SET expires_at=clock_timestamp()+interval '50 milliseconds'
 WHERE org_id=:'org' AND invitation_id=(:'expiring'::jsonb->>'inviteId')::uuid;
SELECT pg_sleep(0.1);
SET LOCAL ROLE venture_gateway;
SELECT throws_ok(format('SELECT venture_cmd.accept_cohort_invitation(%L,decode(repeat(''33'',32),''hex''))',:'learner2'),'42501','invitation unavailable','expired token is generically unavailable');
SELECT venture_cmd.create_cohort_invitation(:'author',:'org',:'course',:'cohort',:'learner2',2,decode(repeat('44',32),'hex'),:'request5') AS archived_invite \gset
SELECT venture_cmd.manage_course_cohort(:'author',:'org',:'course',:'cohort',2,:'request6','archive',NULL,NULL);
SELECT is((SELECT value->>'status' FROM jsonb_array_elements(venture_cmd.cohort_invitation_page(:'author',:'org',:'course',:'cohort',NULL)->'invitations') WHERE value->>'inviteId'=(:'archived_invite'::jsonb->>'inviteId')),'revoked','archive atomically invalidates pending invite');
SELECT venture_cmd.manage_course_cohort(:'author',:'org',:'course',:'cohort',3,:'request7','restore',NULL,NULL);
SELECT throws_ok(format('SELECT venture_cmd.accept_cohort_invitation(%L,decode(repeat(''44'',32),''hex''))',:'learner2'),'42501','invitation unavailable','restore does not revive archived invitation links');
SELECT is(venture_cmd.accept_cohort_invitation(:'learner',decode(repeat('11',32),'hex'))::text,:'accepted'::jsonb::text,'accepted replay remains stable after archive while learner access is active');
RESET ROLE;
UPDATE venture_data.enrollments SET active=false WHERE org_id=:'org' AND course_id=:'course' AND person_id=:'learner';
SET LOCAL ROLE venture_gateway;
SELECT throws_ok(format('SELECT venture_cmd.accept_cohort_invitation(%L,decode(repeat(''11'',32),''hex''))',:'learner'),'42501','invitation unavailable','accepted replay still checks active course enrollment');
RESET ROLE;
UPDATE venture_data.enrollments SET active=true WHERE org_id=:'org' AND course_id=:'course' AND person_id=:'learner';
SET LOCAL ROLE venture_gateway;
SELECT ok(NOT has_table_privilege('venture_gateway',(SELECT c.oid FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='venture_data' AND c.relname='cohort_invitations'),'SELECT'),'gateway cannot read invitation rows directly');
SELECT ok(NOT has_table_privilege('venture_gateway',(SELECT c.oid FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='venture_data' AND c.relname='cohort_invitations'),'UPDATE'),'gateway cannot update invitation lifecycle directly');
SELECT ok(NOT has_table_privilege('venture_gateway',(SELECT c.oid FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='venture_audit' AND c.relname='cohort_invitation_events'),'SELECT'),'gateway cannot read invitation audit directly');
SELECT ok(NOT has_table_privilege('venture_enroller',(SELECT c.oid FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='venture_audit' AND c.relname='cohort_invitation_events'),'UPDATE'),'invitation audit is append-only');
SELECT ok(NOT has_function_privilege('anon','venture_cmd.accept_cohort_invitation(uuid,bytea)','EXECUTE'),'anonymous SQL cannot accept invitations');
SELECT ok(NOT has_function_privilege('authenticated','venture_cmd.accept_cohort_invitation(uuid,bytea)','EXECUTE'),'authenticated SQL cannot bypass gateway');
RESET ROLE;
SELECT ok(NOT EXISTS(SELECT FROM information_schema.columns WHERE table_schema='venture_audit' AND table_name='cohort_invitation_events' AND column_name IN('token_hash','raw_token')),'audit rows contain no token hash or raw token');
SELECT ok(NOT EXISTS(SELECT FROM venture_audit.cohort_invitation_events WHERE org_id=:'org' AND input ? 'tokenHash'),'audit input contains no token hash');
SELECT * FROM finish();
ROLLBACK;
