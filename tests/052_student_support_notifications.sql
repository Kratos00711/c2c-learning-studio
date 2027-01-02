BEGIN;
SELECT plan(41);
\set org '95200000-0000-4000-8000-000000000001'
\set other_org '95200000-0000-4000-8000-000000000002'
\set course '95200000-0000-4000-8000-000000000003'
\set other_course '95200000-0000-4000-8000-000000000004'
\set learner '95200000-0000-4000-8000-000000000011'
\set other_learner '95200000-0000-4000-8000-000000000012'
\set admin '95200000-0000-4000-8000-000000000013'
\set own_newer '95200000-0000-4000-8000-000000000021'
\set own_older '95200000-0000-4000-8000-000000000022'
\set own_org_workspace '95200000-0000-4000-8000-000000000023'
\set another_learner '95200000-0000-4000-8000-000000000024'
\set another_org '95200000-0000-4000-8000-000000000025'
\set unanswered '95200000-0000-4000-8000-000000000026'
\set response_request_1 '95200000-0000-4000-8000-000000000031'
\set response_request_2 '95200000-0000-4000-8000-000000000032'
\set response_request_3 '95200000-0000-4000-8000-000000000033'
\set response_request_4 '95200000-0000-4000-8000-000000000034'

INSERT INTO venture_data.organizations(org_id,approval_state) VALUES(:'org','approved'),(:'other_org','approved');
INSERT INTO venture_data.people(person_id,auth_subject,eligible_until) VALUES
 (:'learner',:'learner',clock_timestamp()+interval '1 day'),
 (:'other_learner',:'other_learner',clock_timestamp()+interval '1 day'),
 (:'admin',:'admin',clock_timestamp()+interval '1 day');
INSERT INTO venture_data.platform_admins(person_id,active) VALUES(:'admin',true);
INSERT INTO venture_data.courses(org_id,course_id,title) VALUES
 (:'org',:'course','Support notification course'),(:'other_org',:'other_course','Other organisation course');
INSERT INTO venture_data.enrollments(org_id,course_id,person_id) VALUES
 (:'org',:'course',:'learner'),(:'org',:'course',:'other_learner'),(:'other_org',:'other_course',:'learner');
INSERT INTO venture_data.org_members(org_id,person_id,can_author) VALUES(:'org',:'learner',false);
INSERT INTO venture_data.support_requests(ticket_id,requester_id,org_id,workspace,category,title,details,state,staff_response,response_by,version,created_at,updated_at,staff_response_at) VALUES
 (:'own_newer',:'learner',:'org','student','support','PRIVATE REQUEST TITLE','PRIVATE REQUEST BODY','resolved','PRIVATE RESPONSE BODY',:'admin',2,clock_timestamp()-interval '1 minute',clock_timestamp()-interval '10 seconds',clock_timestamp()-interval '10 seconds'),
 (:'own_older',:'learner',:'org','student','complaint','OLDER PRIVATE TITLE','OLDER PRIVATE BODY','in_progress','OLDER PRIVATE RESPONSE',:'admin',2,clock_timestamp()-interval '2 minutes',clock_timestamp()-interval '20 seconds',clock_timestamp()-interval '20 seconds'),
 (:'own_org_workspace',:'learner',:'org','organisation','support','ORG WORKSPACE PRIVATE TITLE','ORG WORKSPACE PRIVATE BODY','resolved','ORG RESPONSE BODY',:'admin',2,clock_timestamp()-interval '1 minute',clock_timestamp()-interval '9 seconds',clock_timestamp()-interval '9 seconds'),
 (:'another_learner',:'other_learner',:'org','student','support','OTHER LEARNER PRIVATE TITLE','OTHER LEARNER PRIVATE BODY','resolved','OTHER LEARNER RESPONSE',:'admin',2,clock_timestamp()-interval '1 minute',clock_timestamp()-interval '8 seconds',clock_timestamp()-interval '8 seconds'),
 (:'another_org',:'learner',:'other_org','student','support','OTHER ORG PRIVATE TITLE','OTHER ORG PRIVATE BODY','resolved','OTHER ORG RESPONSE',:'admin',2,clock_timestamp()-interval '1 minute',clock_timestamp()-interval '7 seconds',clock_timestamp()-interval '7 seconds'),
 (:'unanswered',:'learner',:'org','student','support','UNANSWERED PRIVATE TITLE','UNANSWERED PRIVATE BODY','open','',NULL,1,clock_timestamp(),clock_timestamp(),NULL);

SET LOCAL ROLE venture_gateway;
SELECT is(jsonb_array_length(venture_cmd.student_notifications_page(:'learner',:'org',NULL,NULL,NULL)->'notifications'),2,'feed includes only two answered requests owned in this tenant and student workspace');
SELECT is(venture_cmd.student_notifications_page(:'learner',:'org',NULL,NULL,NULL)->'notifications'->0->>'type','support_response','support response has a distinct generic event type');
SELECT is(venture_cmd.student_notifications_page(:'learner',:'org',NULL,NULL,NULL)->'notifications'->0->>'id',:'own_newer','event id is the newest eligible ticket id for cursor use');
SELECT is(venture_cmd.student_notifications_page(:'learner',:'org',NULL,NULL,NULL)->'notifications'->1->>'id',:'own_older','older owned response remains in the feed');
SELECT ok(NOT((venture_cmd.student_notifications_page(:'learner',:'org',NULL,NULL,NULL)->'notifications'->0)?|ARRAY['title','details','staffResponse','response','requesterId','responseBy']),'notification contains no ticket title, body, response text, requester or responder identity');
SELECT ok((venture_cmd.student_notifications_page(:'learner',:'org',NULL,NULL,NULL)->'notifications'->0)->>'courseId' IS NULL,'support notification exposes no unrelated course metadata');
SELECT ok(NOT EXISTS(SELECT FROM jsonb_array_elements(venture_cmd.student_notifications_page(:'learner',:'org',NULL,NULL,NULL)->'notifications') item WHERE item->>'id' IN(:'own_org_workspace',:'another_learner',:'another_org',:'unanswered')),'organisation, other learner, other tenant and unanswered tickets are excluded');
SELECT is(jsonb_array_length(venture_cmd.student_notifications_page(:'learner',:'org',((venture_cmd.student_notifications_page(:'learner',:'org',NULL,NULL,NULL)->'notifications'->0->>'occurredAt')::timestamptz),:'own_newer','support_response')->'notifications'),1,'exclusive keyset cursor continues after the newest support notification');
SELECT is(venture_cmd.student_notifications_page(:'learner',:'org',((venture_cmd.student_notifications_page(:'learner',:'org',NULL,NULL,NULL)->'notifications'->0->>'occurredAt')::timestamptz),:'own_newer','support_response')->'notifications'->0->>'id',:'own_older','support cursor returns only the older eligible ticket');
SELECT lives_ok(format('SELECT venture_cmd.mark_student_notifications_read(%L,%L)',:'learner',:'org'),'learner marks the combined organisation feed read');
SELECT is(venture_cmd.student_notifications_page(:'learner',:'org',NULL,NULL,NULL)->>'unreadCount','0','watermark marks existing support responses read');
SELECT is(venture_cmd.student_notifications_page(:'learner',:'org',NULL,NULL,NULL)->'notifications'->0->>'read','true','read state is reflected on support notification');
SELECT is((venture_cmd.respond_support_request(:'admin',:'unanswered',1,:'response_request_1','in_progress','First private staff reply')->>'replayed')::boolean,false,'first non-empty response applies');
SELECT is(venture_cmd.student_notifications_page(:'learner',:'org',NULL,NULL,NULL)->>'unreadCount','1','response after watermark becomes unread');
SELECT is(venture_cmd.student_notifications_page(:'learner',:'org',NULL,NULL,NULL)->'notifications'->0->>'id',:'unanswered','new response is the newest support notification');
SELECT is(venture_cmd.student_notifications_page(:'learner',:'org',NULL,NULL,NULL)->'notifications'->0->>'read','false','new response is not hidden by the old watermark');
SELECT lives_ok(format('SELECT venture_cmd.mark_student_notifications_read(%L,%L)',:'learner',:'org'),'learner marks first reply read before a status-only change');
SELECT pg_sleep(0.01);
SELECT is((venture_cmd.respond_support_request(:'admin',:'unanswered',2,:'response_request_2','resolved','First private staff reply')->>'state'),'resolved','same-text status update applies');
RESET ROLE;
SELECT ok((SELECT staff_response_at<=last_read_at FROM venture_data.support_requests r CROSS JOIN venture_data.student_notification_reads n WHERE r.ticket_id=:'unanswered' AND n.org_id=:'org' AND n.person_id=:'learner'),'same response text preserves its original notification timestamp');
SET LOCAL ROLE venture_gateway;
SELECT is(venture_cmd.student_notifications_page(:'learner',:'org',NULL,NULL,NULL)->>'unreadCount','0','same-text status-only update does not create a new notification');
SELECT is((venture_cmd.respond_support_request(:'admin',:'unanswered',3,:'response_request_3','in_progress','Changed private staff reply')->>'state'),'in_progress','changed response text applies');
RESET ROLE;
SELECT ok((SELECT staff_response_at>last_read_at FROM venture_data.support_requests r CROSS JOIN venture_data.student_notification_reads n WHERE r.ticket_id=:'unanswered' AND n.org_id=:'org' AND n.person_id=:'learner'),'changed response gets a new timestamp after the read watermark');
SET LOCAL ROLE venture_gateway;
SELECT is(venture_cmd.student_notifications_page(:'learner',:'org',NULL,NULL,NULL)->>'unreadCount','1','changed response becomes unread');
SELECT is((venture_cmd.respond_support_request(:'admin',:'unanswered',4,:'response_request_4','resolved','')->>'state'),'resolved','clearing a response applies');
SELECT is((SELECT item->>'staffResponse' FROM jsonb_array_elements(venture_cmd.support_request_page(:'learner',:'org','student',NULL,NULL)->'requests') item WHERE item->>'ticketId'=:'unanswered'),'','requester sees that the cleared response is empty');
SELECT is(venture_cmd.student_notifications_page(:'learner',:'org',NULL,NULL,NULL)->>'unreadCount','0','cleared response is no longer a notification');
SELECT ok(NOT EXISTS(SELECT FROM jsonb_array_elements(venture_cmd.student_notifications_page(:'learner',:'org',NULL,NULL,NULL)->'notifications') item WHERE item->>'id'=:'unanswered'),'cleared response disappears from the student feed');
RESET ROLE;

SELECT ok(NOT has_table_privilege('venture_gateway','venture_data.support_requests','SELECT'),'gateway retains no direct support table read');
SELECT ok(NOT has_column_privilege('venture_lab_student','venture_data.support_requests','staff_response','SELECT'),'notification owner cannot read response body');
SELECT ok(NOT has_column_privilege('venture_lab_student','venture_data.support_requests','details','SELECT'),'notification owner cannot read ticket body');
SELECT ok(NOT has_column_privilege('venture_lab_student','venture_data.support_requests','title','SELECT'),'notification owner cannot read ticket title');
SELECT ok(NOT has_column_privilege('venture_lab_student','venture_data.support_requests','response_by','SELECT'),'notification owner cannot read responder identity');
SELECT ok(has_column_privilege('venture_lab_student','venture_data.support_requests','staff_response_at','SELECT'),'notification owner can read only response event timestamp among response fields');
SELECT ok(NOT has_function_privilege('authenticated','venture_cmd.student_notifications_page(uuid,uuid,timestamptz,uuid,text)','EXECUTE'),'browser SQL role cannot call notification function');
SELECT ok(NOT has_function_privilege('anon','venture_cmd.student_notifications_page(uuid,uuid,timestamptz,uuid,text)','EXECUTE'),'anonymous SQL role cannot call notification function');
SELECT ok(has_function_privilege('venture_gateway','venture_cmd.student_notifications_page(uuid,uuid,timestamptz,uuid,text)','EXECUTE'),'server gateway can call scoped notification function');
SELECT ok((SELECT relrowsecurity AND relforcerowsecurity FROM pg_class WHERE oid='venture_data.support_requests'::regclass),'support request table keeps forced row security');
SELECT ok((SELECT pg_get_expr(polqual,polrelid) LIKE '%workspace%student%' FROM pg_policy WHERE polrelid='venture_data.support_requests'::regclass AND polname='student_notification_support_response_read'),'notification owner RLS policy excludes organisation workspace tickets');
SELECT ok(position('student-notification-read:' IN (SELECT prosrc FROM pg_proc WHERE oid='venture_cmd.mark_student_notifications_read(uuid,uuid)'::regprocedure))>0,'mark-read takes the per-requester notification advisory lock');
SELECT ok(position('student-notification-read:' IN (SELECT prosrc FROM pg_proc WHERE oid='venture_cmd.respond_support_request(uuid,uuid,integer,uuid,text,text)'::regprocedure))>0,'admin response takes the matching per-requester notification advisory lock');
SELECT is(obj_description(to_regprocedure('venture_cmd.student_notifications_page(uuid,uuid,timestamptz,uuid,text)'),'pg_proc'),'venture synthetic student support response notifications 20270113000000','notification function records migration marker');
SELECT * FROM finish();
ROLLBACK;
