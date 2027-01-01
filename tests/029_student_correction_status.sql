BEGIN;
SELECT plan(17);
INSERT INTO venture_data.organizations(org_id) VALUES
 ('91000000-0000-4000-8000-000000000001'),('91000000-0000-4000-8000-000000000002');
INSERT INTO venture_data.people(person_id,auth_subject,eligible_until) VALUES
 ('91000000-0000-4000-8000-000000000011','91000000-0000-4000-8000-000000000021',now()+interval '1 day'),
 ('91000000-0000-4000-8000-000000000012','91000000-0000-4000-8000-000000000022',now()+interval '1 day'),
 ('91000000-0000-4000-8000-000000000013','91000000-0000-4000-8000-000000000023',now()+interval '1 day');
INSERT INTO venture_data.org_members(org_id,person_id,can_author) VALUES
 ('91000000-0000-4000-8000-000000000001','91000000-0000-4000-8000-000000000011',true),
 ('91000000-0000-4000-8000-000000000001','91000000-0000-4000-8000-000000000013',false);
INSERT INTO venture_data.courses(org_id,course_id,title) VALUES
 ('91000000-0000-4000-8000-000000000001','91000000-0000-4000-8000-000000000031','Correction status course');
INSERT INTO venture_data.course_staff(org_id,course_id,person_id,can_grade) VALUES
 ('91000000-0000-4000-8000-000000000001','91000000-0000-4000-8000-000000000031','91000000-0000-4000-8000-000000000011',true),
 ('91000000-0000-4000-8000-000000000001','91000000-0000-4000-8000-000000000031','91000000-0000-4000-8000-000000000013',true);
INSERT INTO venture_data.enrollments(org_id,course_id,person_id) VALUES
 ('91000000-0000-4000-8000-000000000001','91000000-0000-4000-8000-000000000031','91000000-0000-4000-8000-000000000012');
INSERT INTO venture_data.text_labs(org_id,course_id,lab_id,title,instructions) VALUES
 ('91000000-0000-4000-8000-000000000001','91000000-0000-4000-8000-000000000031','91000000-0000-4000-8000-000000000041','No correction','Instructions'),
 ('91000000-0000-4000-8000-000000000001','91000000-0000-4000-8000-000000000031','91000000-0000-4000-8000-000000000042','Pending','Instructions'),
 ('91000000-0000-4000-8000-000000000001','91000000-0000-4000-8000-000000000031','91000000-0000-4000-8000-000000000043','Approved then pending','Instructions'),
 ('91000000-0000-4000-8000-000000000001','91000000-0000-4000-8000-000000000031','91000000-0000-4000-8000-000000000044','Rejected','Instructions');
INSERT INTO venture_data.text_lab_submissions(org_id,course_id,lab_id,person_id,submission_id,content) VALUES
 ('91000000-0000-4000-8000-000000000001','91000000-0000-4000-8000-000000000031','91000000-0000-4000-8000-000000000041','91000000-0000-4000-8000-000000000012','91000000-0000-4000-8000-000000000051','source'),
 ('91000000-0000-4000-8000-000000000001','91000000-0000-4000-8000-000000000031','91000000-0000-4000-8000-000000000042','91000000-0000-4000-8000-000000000012','91000000-0000-4000-8000-000000000052','source'),
 ('91000000-0000-4000-8000-000000000001','91000000-0000-4000-8000-000000000031','91000000-0000-4000-8000-000000000043','91000000-0000-4000-8000-000000000012','91000000-0000-4000-8000-000000000053','source'),
 ('91000000-0000-4000-8000-000000000001','91000000-0000-4000-8000-000000000031','91000000-0000-4000-8000-000000000044','91000000-0000-4000-8000-000000000012','91000000-0000-4000-8000-000000000054','source');
INSERT INTO venture_data.lab_reviews(org_id,submission_id,reviewer,score,feedback) VALUES
 ('91000000-0000-4000-8000-000000000001','91000000-0000-4000-8000-000000000051','91000000-0000-4000-8000-000000000011',70,'Original feedback'),
 ('91000000-0000-4000-8000-000000000001','91000000-0000-4000-8000-000000000052','91000000-0000-4000-8000-000000000011',70,'Original feedback'),
 ('91000000-0000-4000-8000-000000000001','91000000-0000-4000-8000-000000000053','91000000-0000-4000-8000-000000000011',70,'Original feedback'),
 ('91000000-0000-4000-8000-000000000001','91000000-0000-4000-8000-000000000054','91000000-0000-4000-8000-000000000011',70,'Original feedback');
INSERT INTO venture_data.lab_grade_releases(org_id,submission_id,released_by)
SELECT org_id,submission_id,'91000000-0000-4000-8000-000000000011' FROM venture_data.text_lab_submissions WHERE org_id='91000000-0000-4000-8000-000000000001';
INSERT INTO venture_data.lab_corrections(org_id,submission_id,correction_id,proposed_by,score,feedback,reason,created_at) VALUES
 ('91000000-0000-4000-8000-000000000001','91000000-0000-4000-8000-000000000052','91000000-0000-4000-8000-000000000062','91000000-0000-4000-8000-000000000011',98,'PRIVATE proposed feedback','PRIVATE proposal reason','2026-01-01T00:00:00Z'),
 ('91000000-0000-4000-8000-000000000001','91000000-0000-4000-8000-000000000053','91000000-0000-4000-8000-000000000063','91000000-0000-4000-8000-000000000011',81,'Approved feedback','Approved reason','2026-01-01T00:00:00Z'),
 ('91000000-0000-4000-8000-000000000001','91000000-0000-4000-8000-000000000053','91000000-0000-4000-8000-000000000064','91000000-0000-4000-8000-000000000011',99,'PRIVATE newer feedback','PRIVATE newer reason','2026-01-02T00:00:00Z'),
 ('91000000-0000-4000-8000-000000000001','91000000-0000-4000-8000-000000000054','91000000-0000-4000-8000-000000000065','91000000-0000-4000-8000-000000000011',96,'PRIVATE rejected feedback','PRIVATE rejected proposal','2026-01-01T00:00:00Z');
INSERT INTO venture_data.lab_correction_approvals(org_id,submission_id,correction_id,approved_by,approved_at) VALUES
 ('91000000-0000-4000-8000-000000000001','91000000-0000-4000-8000-000000000053','91000000-0000-4000-8000-000000000063','91000000-0000-4000-8000-000000000013','2026-01-01T01:00:00Z');
INSERT INTO venture_data.lab_correction_rejections(org_id,submission_id,correction_id,rejected_by,reason,rejected_at) VALUES
 ('91000000-0000-4000-8000-000000000001','91000000-0000-4000-8000-000000000054','91000000-0000-4000-8000-000000000065','91000000-0000-4000-8000-000000000013','PRIVATE reviewer rejection reason','2026-01-01T02:00:00Z');

SET LOCAL ROLE venture_gateway;
SELECT is(venture_cmd.student_lab_grade_page('91000000-0000-4000-8000-000000000022','91000000-0000-4000-8000-000000000001',NULL)->'grades'->0->>'correctionStatus','none','released grade without correction reports none');
SELECT is(venture_cmd.student_lab_grade_page('91000000-0000-4000-8000-000000000022','91000000-0000-4000-8000-000000000001',NULL)->'grades'->1->>'correctionStatus','pending','pending correction status is visible to its learner');
SELECT is(venture_cmd.student_lab_grade_page('91000000-0000-4000-8000-000000000022','91000000-0000-4000-8000-000000000001',NULL)->'grades'->1->>'score','70','pending score remains hidden and current release remains in effect');
SELECT is(venture_cmd.student_lab_grade_page('91000000-0000-4000-8000-000000000022','91000000-0000-4000-8000-000000000001',NULL)->'grades'->2->>'correctionStatus','pending','newest proposal status is reported after earlier approval');
SELECT is(venture_cmd.student_lab_grade_page('91000000-0000-4000-8000-000000000022','91000000-0000-4000-8000-000000000001',NULL)->'grades'->2->>'score','81','new pending proposal does not hide the most recently approved grade');
SELECT is(venture_cmd.student_lab_grade_page('91000000-0000-4000-8000-000000000022','91000000-0000-4000-8000-000000000001',NULL)->'grades'->3->>'correctionStatus','rejected','rejected correction status is visible to its learner');
SELECT is(venture_cmd.student_lab_grade_page('91000000-0000-4000-8000-000000000022','91000000-0000-4000-8000-000000000001',NULL)->'grades'->3->>'score','70','rejected correction preserves the released grade');
SELECT ok(NOT((venture_cmd.student_lab_grade_page('91000000-0000-4000-8000-000000000022','91000000-0000-4000-8000-000000000001',NULL)->'grades'->1)?|ARRAY['proposedScore','correctionReason','proposedFeedback']),'pending status exposes none of proposed correction content');
SELECT ok(NOT((venture_cmd.student_lab_grade_page('91000000-0000-4000-8000-000000000022','91000000-0000-4000-8000-000000000001',NULL)->'grades'->3)?|ARRAY['proposedScore','correctionReason','proposedFeedback']),'rejected status exposes no private proposal or reviewer reason');
SELECT is(venture_cmd.student_lab_grade_page('91000000-0000-4000-8000-000000000023','91000000-0000-4000-8000-000000000001',NULL)->'grades','[]'::jsonb,'another learner sees no correction statuses or grades');
SELECT is(venture_cmd.student_lab_grade_page('91000000-0000-4000-8000-000000000022','91000000-0000-4000-8000-000000000002',NULL)->'grades','[]'::jsonb,'another tenant sees no correction statuses or grades');
SELECT is(has_function_privilege('anon','venture_cmd.student_lab_grade_page(uuid,uuid,uuid)','EXECUTE'),false,'anon cannot call student correction status page');
SELECT is(has_function_privilege('authenticated','venture_cmd.student_lab_grade_page(uuid,uuid,uuid)','EXECUTE'),false,'authenticated role cannot call student correction status page directly');
SELECT is(has_function_privilege('venture_gateway','venture_cmd.student_lab_grade_page(uuid,uuid,uuid)','EXECUTE'),true,'gateway can call scoped correction status page');
SELECT is(has_table_privilege('venture_gateway',(SELECT c.oid FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='venture_data' AND c.relname='lab_correction_rejections'),'SELECT'),false,'gateway cannot read raw correction rejection rows');
SELECT is(has_function_privilege('venture_gateway','venture_cmd.student_lab_correction_status(uuid,uuid,uuid)','EXECUTE'),false,'gateway cannot call the internal correction projection directly');
SELECT is(obj_description(to_regprocedure('venture_cmd.student_lab_grade_page(uuid,uuid,uuid)'),'pg_proc'),'venture synthetic student lab correction status page 20270101040000','function records v6.42 migration marker');
RESET ROLE;
SELECT * FROM finish();
ROLLBACK;
