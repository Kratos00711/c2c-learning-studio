BEGIN;
SELECT plan(26);
INSERT INTO venture_data.organizations(org_id) VALUES('93000000-0000-4000-8000-000000000001'),('93000000-0000-4000-8000-000000000002');
INSERT INTO venture_data.people(person_id,auth_subject,eligible_until) VALUES
 ('93000000-0000-4000-8000-000000000011','93000000-0000-4000-8000-000000000021',now()+interval '1 day'),
 ('93000000-0000-4000-8000-000000000012','93000000-0000-4000-8000-000000000022',now()+interval '1 day');
INSERT INTO venture_data.courses(org_id,course_id,title) VALUES('93000000-0000-4000-8000-000000000001','93000000-0000-4000-8000-000000000031','Notifications course');
INSERT INTO venture_data.enrollments(org_id,course_id,person_id) VALUES('93000000-0000-4000-8000-000000000001','93000000-0000-4000-8000-000000000031','93000000-0000-4000-8000-000000000011');
INSERT INTO venture_data.text_labs(org_id,course_id,lab_id,title,instructions) VALUES('93000000-0000-4000-8000-000000000001','93000000-0000-4000-8000-000000000031','93000000-0000-4000-8000-000000000041','Student lab','Private instructions');
INSERT INTO venture_data.text_lab_submissions(org_id,course_id,lab_id,person_id,submission_id,content) VALUES('93000000-0000-4000-8000-000000000001','93000000-0000-4000-8000-000000000031','93000000-0000-4000-8000-000000000041','93000000-0000-4000-8000-000000000011','93000000-0000-4000-8000-000000000051','code');
INSERT INTO venture_data.lab_reviews(org_id,submission_id,reviewer,score,feedback) VALUES('93000000-0000-4000-8000-000000000001','93000000-0000-4000-8000-000000000051','93000000-0000-4000-8000-000000000012',77,'Private reviewer feedback');
INSERT INTO venture_data.lab_grade_releases(org_id,submission_id,released_by) VALUES('93000000-0000-4000-8000-000000000001','93000000-0000-4000-8000-000000000051','93000000-0000-4000-8000-000000000012');
INSERT INTO venture_data.lab_corrections(org_id,submission_id,correction_id,proposed_by,score,feedback,reason) VALUES('93000000-0000-4000-8000-000000000001','93000000-0000-4000-8000-000000000051','93000000-0000-4000-8000-000000000061','93000000-0000-4000-8000-000000000012',99,'Private correction feedback','Private correction reason');
INSERT INTO venture_data.lab_correction_approvals(org_id,submission_id,correction_id,approved_by) VALUES('93000000-0000-4000-8000-000000000001','93000000-0000-4000-8000-000000000051','93000000-0000-4000-8000-000000000061','93000000-0000-4000-8000-000000000012');

SET LOCAL ROLE venture_gateway;
SELECT is(jsonb_array_length(venture_cmd.student_notifications_page('93000000-0000-4000-8000-000000000021','93000000-0000-4000-8000-000000000001',NULL,NULL,NULL)->'notifications'),2,'page returns only the learner grade release and approved correction');
SELECT is(venture_cmd.student_notifications_page('93000000-0000-4000-8000-000000000021','93000000-0000-4000-8000-000000000001',NULL,NULL,NULL)->'notifications'->0->>'type','lab_grade_corrected','newer approved correction appears first');
SELECT is(venture_cmd.student_notifications_page('93000000-0000-4000-8000-000000000021','93000000-0000-4000-8000-000000000001',NULL,NULL,NULL)->'notifications'->1->>'type','lab_grade_released','released grade event appears in activity');
SELECT is(venture_cmd.student_notifications_page('93000000-0000-4000-8000-000000000021','93000000-0000-4000-8000-000000000001',NULL,NULL,NULL)->'notifications'->0->>'labTitle','Student lab','notification identifies the lab');
SELECT is(venture_cmd.student_notifications_page('93000000-0000-4000-8000-000000000021','93000000-0000-4000-8000-000000000001',NULL,NULL,NULL)->'unreadCount','2','new events start unread');
SELECT is(venture_cmd.student_notifications_page('93000000-0000-4000-8000-000000000021','93000000-0000-4000-8000-000000000001',NULL,NULL,NULL)->'notifications'->0->>'read','false','notification read state starts false');
SELECT ok(NOT((venture_cmd.student_notifications_page('93000000-0000-4000-8000-000000000021','93000000-0000-4000-8000-000000000001',NULL,NULL,NULL)->'notifications'->0)?|ARRAY['score','feedback','reason','proposedScore']),'notification contains no grade or private correction details');
SELECT is(venture_cmd.student_notifications_page('93000000-0000-4000-8000-000000000021','93000000-0000-4000-8000-000000000001',NULL,NULL,NULL)->'nextAfter','null'::jsonb,'short page has no cursor');
SELECT throws_ok($$SELECT venture_cmd.student_notifications_page('93000000-0000-4000-8000-000000000021','93000000-0000-4000-8000-000000000002',NULL,NULL,NULL)$$,'42501',NULL,'another organisation is denied without an enrollment');
SELECT throws_ok($$SELECT venture_cmd.student_notifications_page('93000000-0000-4000-8000-000000000022','93000000-0000-4000-8000-000000000001',NULL,NULL,NULL)$$,'42501',NULL,'another learner is denied without an enrollment');
SELECT throws_ok($$SELECT venture_cmd.student_notifications_page('93000000-0000-4000-8000-000000000022','93000000-0000-4000-8000-000000000001',NULL,NULL,NULL)$$,'42501',NULL,'non-enrolled learner cannot read notifications');
SELECT lives_ok($$SELECT venture_cmd.mark_student_notifications_read('93000000-0000-4000-8000-000000000021','93000000-0000-4000-8000-000000000001')$$,'learner can mark the organisation feed read');
SELECT is(venture_cmd.student_notifications_page('93000000-0000-4000-8000-000000000021','93000000-0000-4000-8000-000000000001',NULL,NULL,NULL)->'unreadCount','0','read watermark clears prior unread notifications');
SELECT is(venture_cmd.student_notifications_page('93000000-0000-4000-8000-000000000021','93000000-0000-4000-8000-000000000001',NULL,NULL,NULL)->'notifications'->0->>'read','true','prior notifications are marked read');
RESET ROLE;
INSERT INTO venture_data.text_labs(org_id,course_id,lab_id,title,instructions) VALUES('93000000-0000-4000-8000-000000000001','93000000-0000-4000-8000-000000000031','93000000-0000-4000-8000-000000000042','Later lab','Instructions');
INSERT INTO venture_data.text_lab_submissions(org_id,course_id,lab_id,person_id,submission_id,content) VALUES('93000000-0000-4000-8000-000000000001','93000000-0000-4000-8000-000000000031','93000000-0000-4000-8000-000000000042','93000000-0000-4000-8000-000000000011','93000000-0000-4000-8000-000000000052','code');
INSERT INTO venture_data.lab_reviews(org_id,submission_id,reviewer,score,feedback) VALUES('93000000-0000-4000-8000-000000000001','93000000-0000-4000-8000-000000000052','93000000-0000-4000-8000-000000000012',60,'Feedback');
INSERT INTO venture_data.lab_grade_releases(org_id,submission_id,released_by) VALUES('93000000-0000-4000-8000-000000000001','93000000-0000-4000-8000-000000000052','93000000-0000-4000-8000-000000000012');
WITH labs AS(
 INSERT INTO venture_data.text_labs(org_id,course_id,lab_id,title,instructions)
 SELECT '93000000-0000-4000-8000-000000000001','93000000-0000-4000-8000-000000000031',gen_random_uuid(),'Paged lab '||n,'Instructions' FROM generate_series(1,25) n
 RETURNING org_id,course_id,lab_id
), submissions AS(
 INSERT INTO venture_data.text_lab_submissions(org_id,course_id,lab_id,person_id,submission_id,content)
 SELECT org_id,course_id,lab_id,'93000000-0000-4000-8000-000000000011',gen_random_uuid(),'code' FROM labs
 RETURNING org_id,submission_id
), reviews AS(
 INSERT INTO venture_data.lab_reviews(org_id,submission_id,reviewer,score,feedback)
 SELECT org_id,submission_id,'93000000-0000-4000-8000-000000000012',60,'Feedback' FROM submissions
 RETURNING org_id,submission_id
)
INSERT INTO venture_data.lab_grade_releases(org_id,submission_id,released_by)
SELECT org_id,submission_id,'93000000-0000-4000-8000-000000000012' FROM reviews;
SET LOCAL ROLE venture_gateway;
SELECT is(venture_cmd.student_notifications_page('93000000-0000-4000-8000-000000000021','93000000-0000-4000-8000-000000000001',NULL,NULL,NULL)->'unreadCount','26','events created after mark-read stay unread');
SELECT is(venture_cmd.student_notifications_page('93000000-0000-4000-8000-000000000021','93000000-0000-4000-8000-000000000001',NULL,NULL,NULL)->'notifications'->0->>'read','false','new event is not hidden by the prior read watermark');
SELECT is(jsonb_array_length(venture_cmd.student_notifications_page('93000000-0000-4000-8000-000000000021','93000000-0000-4000-8000-000000000001',NULL,NULL,NULL)->'notifications'),25,'notification page is bounded to 25 events');
SELECT ok(venture_cmd.student_notifications_page('93000000-0000-4000-8000-000000000021','93000000-0000-4000-8000-000000000001',NULL,NULL,NULL)->'nextAfter' IS NOT NULL,'full page returns a continuation cursor');
SELECT ok(venture_cmd.student_notifications_page('93000000-0000-4000-8000-000000000021','93000000-0000-4000-8000-000000000001',NULL,NULL,NULL)->'nextAfter'->>'occurredAt' ~ '^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$','cursor retains exact microsecond precision');
SELECT is(jsonb_array_length(venture_cmd.student_notifications_page('93000000-0000-4000-8000-000000000021','93000000-0000-4000-8000-000000000001',(venture_cmd.student_notifications_page('93000000-0000-4000-8000-000000000021','93000000-0000-4000-8000-000000000001',NULL,NULL,NULL)->'nextAfter'->>'occurredAt')::timestamptz,(venture_cmd.student_notifications_page('93000000-0000-4000-8000-000000000021','93000000-0000-4000-8000-000000000001',NULL,NULL,NULL)->'nextAfter'->>'id')::uuid,venture_cmd.student_notifications_page('93000000-0000-4000-8000-000000000021','93000000-0000-4000-8000-000000000001',NULL,NULL,NULL)->'nextAfter'->>'type')->'notifications'),3,'exclusive keyset cursor returns the remaining events');
SELECT is((SELECT count(DISTINCT item->>'id') FROM jsonb_array_elements(venture_cmd.student_notifications_page('93000000-0000-4000-8000-000000000021','93000000-0000-4000-8000-000000000001',NULL,NULL,NULL)->'notifications') item),25::bigint,'page results do not repeat a source event');
RESET ROLE;
SELECT is(has_table_privilege('venture_gateway','venture_data.student_notification_reads','SELECT'),false,'gateway has no direct notification read-table access');
SELECT is(has_function_privilege('authenticated','venture_cmd.student_notifications_page(uuid,uuid,timestamptz,uuid,text)','EXECUTE'),false,'authenticated cannot call the notification function directly');
SELECT is(has_function_privilege('anon','venture_cmd.student_notifications_page(uuid,uuid,timestamptz,uuid,text)','EXECUTE'),false,'anonymous cannot call the notification function');
SELECT is(has_function_privilege('venture_gateway','venture_cmd.student_notifications_page(uuid,uuid,timestamptz,uuid,text)','EXECUTE'),true,'server gateway may call the scoped notification page');
SELECT is(obj_description(to_regprocedure('venture_cmd.student_notifications_page(uuid,uuid,timestamptz,uuid,text)'),'pg_proc'),'venture synthetic student notification cursor precision 20270101060000','function records v6.43 migration marker');
SELECT * FROM finish();
ROLLBACK;
