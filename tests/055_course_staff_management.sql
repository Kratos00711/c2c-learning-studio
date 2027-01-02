BEGIN;
SELECT plan(37);
\set org '95600000-0000-4000-8000-000000000001'
\set other_org '95600000-0000-4000-8000-000000000002'
\set author '95600000-0000-4000-8000-000000000011'
\set author_subject '95600000-0000-4000-8000-000000000021'
\set candidate '95600000-0000-4000-8000-000000000012'
\set candidate_subject '95600000-0000-4000-8000-000000000022'
\set foreign_author '95600000-0000-4000-8000-000000000013'
\set foreign_subject '95600000-0000-4000-8000-000000000023'
\set learner '95600000-0000-4000-8000-000000000014'
\set learner_subject '95600000-0000-4000-8000-000000000024'
\set expired_author '95600000-0000-4000-8000-000000000015'
\set expired_subject '95600000-0000-4000-8000-000000000025'
\set request_add '95600000-0000-4000-8000-000000000031'
\set request_grade '95600000-0000-4000-8000-000000000032'
\set request_manager '95600000-0000-4000-8000-000000000033'
\set request_remove '95600000-0000-4000-8000-000000000034'
\set request_stale '95600000-0000-4000-8000-000000000035'

INSERT INTO venture_data.organizations(org_id,active,approval_state)
 VALUES(:'org',true,'approved'),(:'other_org',true,'approved');
INSERT INTO venture_data.people(person_id,auth_subject,eligible_until) VALUES
 (:'author',:'author_subject',clock_timestamp()+interval '1 day'),
 (:'candidate',:'candidate_subject',clock_timestamp()+interval '1 day'),
 (:'foreign_author',:'foreign_subject',clock_timestamp()+interval '1 day'),
 (:'learner',:'learner_subject',clock_timestamp()+interval '1 day'),
 (:'expired_author',:'expired_subject',clock_timestamp()-interval '1 minute');
INSERT INTO venture_data.org_members(org_id,person_id,active,can_author) VALUES
 (:'org',:'author',true,true),(:'org',:'candidate',true,true),
 (:'org',:'learner',true,false),(:'org',:'expired_author',true,true),
 (:'other_org',:'foreign_author',true,true);
INSERT INTO venture_data.people(person_id,auth_subject,eligible_until)
 SELECT ('95600000-0000-4000-8000-'||lpad((100+n)::text,12,'0'))::uuid,
        ('95600000-0000-4000-8000-'||lpad((200+n)::text,12,'0'))::uuid,
        clock_timestamp()+interval '1 day'
 FROM generate_series(1,26) n;
INSERT INTO venture_data.org_members(org_id,person_id,active,can_author)
 SELECT :'org',('95600000-0000-4000-8000-'||lpad((100+n)::text,12,'0'))::uuid,true,true
 FROM generate_series(1,26) n;
INSERT INTO venture_data.courses(org_id,course_id,title) VALUES
 (:'other_org','95600000-0000-4000-8000-000000000004','Foreign course');
INSERT INTO venture_data.course_staff(org_id,course_id,person_id,can_manage_staff) VALUES
 (:'other_org','95600000-0000-4000-8000-000000000004',:'foreign_author',true);

SELECT venture_cmd.create_course(:'author_subject',:'org','Course team test') AS course_id \gset
SELECT is((SELECT staff_roster_version FROM venture_data.courses WHERE org_id=:'org' AND course_id=:'course_id'),1,
 'new course starts at staff roster version one');
SELECT ok((SELECT can_manage_staff FROM venture_data.course_staff WHERE org_id=:'org' AND course_id=:'course_id' AND person_id=:'author'),
 'new course creator is the initial manager');
SELECT ok(has_function_privilege('venture_gateway','venture_cmd.course_staff_page(uuid,uuid,uuid,uuid)','EXECUTE'),
 'gateway can call the scoped course roster');
SELECT ok(has_function_privilege('venture_gateway','venture_cmd.course_staff_candidate_page(uuid,uuid,uuid,uuid)','EXECUTE'),
 'gateway can call the eligible author candidate page');
SELECT ok(has_function_privilege('venture_gateway','venture_cmd.course_staff_history_page(uuid,uuid,uuid,timestamptz,uuid)','EXECUTE'),
 'gateway can call course staff history');
SELECT ok(has_function_privilege('venture_gateway','venture_cmd.manage_course_staff(uuid,uuid,uuid,integer,uuid,text,uuid,boolean)','EXECUTE'),
 'gateway can call versioned staff changes');
SELECT ok(NOT has_function_privilege('anon','venture_cmd.manage_course_staff(uuid,uuid,uuid,integer,uuid,text,uuid,boolean)','EXECUTE'),
 'anonymous direct function execution is denied');
SELECT ok(NOT has_function_privilege('authenticated','venture_cmd.manage_course_staff(uuid,uuid,uuid,integer,uuid,text,uuid,boolean)','EXECUTE'),
 'authenticated Data API direct function execution is denied');
SELECT ok(NOT has_table_privilege('venture_gateway','venture_data.course_staff','SELECT'),
 'gateway cannot read the roster table directly');
SELECT ok(NOT has_table_privilege('venture_gateway','venture_audit.course_staff_events','SELECT'),
 'gateway cannot read the staff audit table directly');

SELECT is(venture_cmd.course_staff_page(:'author_subject',:'org',:'course_id',NULL)->>'version','1',
 'course roster page returns current version');
SELECT is(venture_cmd.course_staff_page(:'author_subject',:'org',:'course_id',NULL)->>'actorCanManageStaff','true',
 'creator sees manager controls');
SELECT is(jsonb_array_length(venture_cmd.course_staff_page(:'author_subject',:'org',:'course_id',NULL)->'members'),1,
 'new course roster contains its creator');
SELECT is(jsonb_array_length(venture_cmd.course_staff_candidate_page(:'author_subject',:'org',:'course_id',NULL)->'members'),25,
 'candidate page is capped at twenty-five');
SELECT ok(venture_cmd.course_staff_candidate_page(:'author_subject',:'org',:'course_id',NULL)->'nextAfter'<>'null'::jsonb,
 'candidate first page has a continuation cursor');
SELECT is(jsonb_array_length(venture_cmd.course_staff_candidate_page(:'author_subject',:'org',:'course_id',
 (venture_cmd.course_staff_candidate_page(:'author_subject',:'org',:'course_id',NULL)->>'nextAfter')::uuid)->'members'),2,
 'candidate continuation returns the remaining eligible authors');
SELECT is(venture_cmd.course_staff_candidate_page(:'author_subject',:'org',:'course_id',NULL)->'members'->0->>'personId',:'candidate',
 'candidate page begins with the expected same-organisation author');
SELECT ok(NOT EXISTS(SELECT 1 FROM jsonb_array_elements(venture_cmd.course_staff_candidate_page(:'author_subject',:'org',:'course_id',NULL)->'members') item
 WHERE item->>'personId' IN (:'foreign_author',:'learner',:'expired_author')),
 'foreign, learner and expired accounts are excluded from candidates');

SELECT is(venture_cmd.manage_course_staff(:'author_subject',:'org',:'course_id',1,:'request_add','add',:'candidate',NULL)->>'version','2',
 'manager adds eligible author and advances roster version');
SELECT ok(NOT (SELECT can_manage_staff FROM venture_data.course_staff WHERE org_id=:'org' AND course_id=:'course_id' AND person_id=:'candidate'),
 'new course author is not a manager by default');
SELECT ok(NOT (SELECT can_grade FROM venture_data.course_staff WHERE org_id=:'org' AND course_id=:'course_id' AND person_id=:'candidate'),
 'new course author receives no grading privilege by default');
SELECT is(venture_cmd.manage_course_staff(:'author_subject',:'org',:'course_id',1,:'request_add','add',:'candidate',NULL)->>'replayed','true',
 'exact retry replays the original add result after the roster version moved');
SELECT throws_ok(format('SELECT venture_cmd.manage_course_staff(%L,%L,%L,1,%L,%L,%L,NULL)',:'author_subject',:'org',:'course_id',:'request_add','remove',:'candidate'),
 '23505','request id reused with changed course staff command','changed idempotency payload is rejected');
SELECT throws_ok(format('SELECT venture_cmd.manage_course_staff(%L,%L,%L,1,%L,%L,%L,true)',:'author_subject',:'org',:'course_id',:'request_stale','set_grade',:'candidate'),
 '55000','course staff roster changed','stale roster version is rejected');
SELECT is(venture_cmd.manage_course_staff(:'author_subject',:'org',:'course_id',2,:'request_grade','set_grade',:'candidate',true)->>'version','3',
 'manager grants grading privilege with a new version');
SELECT ok((SELECT can_grade FROM venture_data.course_staff WHERE org_id=:'org' AND course_id=:'course_id' AND person_id=:'candidate'),
 'grading permission is persisted separately');
SELECT is(venture_cmd.manage_course_staff(:'author_subject',:'org',:'course_id',3,:'request_manager','set_manager',:'candidate',true)->>'version','4',
 'manager promotes another course author');
SELECT ok((SELECT can_manage_staff FROM venture_data.course_staff WHERE org_id=:'org' AND course_id=:'course_id' AND person_id=:'candidate'),
 'manager permission is persisted');
SELECT is(venture_cmd.manage_course_staff(:'author_subject',:'org',:'course_id',4,:'request_remove','remove',:'candidate',NULL)->>'version','5',
 'manager removes a second manager while retaining the last manager');
SELECT is((SELECT count(*)::int FROM venture_data.course_staff WHERE org_id=:'org' AND course_id=:'course_id'),1,
 'course roster retains its final author');
SELECT throws_ok(format('SELECT venture_cmd.manage_course_staff(%L,%L,%L,5,%L,%L,%L,NULL)',:'author_subject',:'org',:'course_id',gen_random_uuid(),'remove',:'author'),
 '55000','cannot remove the last course author','last course author cannot be removed');
SELECT throws_ok(format('SELECT venture_cmd.manage_course_staff(%L,%L,%L,5,%L,%L,%L,false)',:'author_subject',:'org',:'course_id',gen_random_uuid(),'set_manager',:'author'),
 '55000','cannot demote the last course manager','last course manager cannot be demoted');
SELECT throws_ok(format('SELECT venture_cmd.course_staff_page(%L,%L,%L,NULL)',:'foreign_subject',:'org',:'course_id'),
 '42501','not permitted','foreign-tenant author cannot read this roster');
SELECT throws_ok(format('SELECT venture_cmd.manage_course_staff(%L,%L,%L,5,%L,%L,%L,NULL)',:'learner_subject',:'org',:'course_id',gen_random_uuid(),'remove',:'author'),
 '42501','not permitted','learner cannot manage a course roster');
SELECT is(jsonb_array_length(venture_cmd.course_staff_history_page(:'author_subject',:'org',:'course_id',NULL,NULL)->'events'),4,
 'append-only audit history records successful changes only');
SELECT is(venture_cmd.course_staff_history_page(:'author_subject',:'org',:'course_id',NULL,NULL)->'events'->0->>'action','remove',
 'staff history is newest first');
SELECT throws_ok(format('SELECT venture_cmd.course_staff_history_page(%L,%L,%L,%L,NULL)',:'author_subject',:'org',:'course_id',clock_timestamp()),
 '22023','invalid course staff history cursor','partial audit cursor is rejected');

SELECT * FROM finish();
ROLLBACK;
