BEGIN;
SELECT plan(13);

INSERT INTO venture_data.organizations(org_id) VALUES('94100000-0000-4000-8000-000000000001');
INSERT INTO venture_data.people(person_id,auth_subject,eligible_until) VALUES
 ('94100000-0000-4000-8000-000000000011','94100000-0000-4000-8000-000000000021',now()+interval '1 day'),
 ('94100000-0000-4000-8000-000000000012','94100000-0000-4000-8000-000000000022',now()+interval '1 day'),
 ('94100000-0000-4000-8000-000000000013','94100000-0000-4000-8000-000000000023',now()+interval '1 day');
INSERT INTO venture_data.org_members(org_id,person_id,can_author) VALUES
 ('94100000-0000-4000-8000-000000000001','94100000-0000-4000-8000-000000000011',true);
INSERT INTO venture_data.courses(org_id,course_id,title)
 VALUES('94100000-0000-4000-8000-000000000001','94100000-0000-4000-8000-000000000031','Correction history');
INSERT INTO venture_data.course_staff(org_id,course_id,person_id,can_grade)
 VALUES('94100000-0000-4000-8000-000000000001','94100000-0000-4000-8000-000000000031','94100000-0000-4000-8000-000000000011',true);
INSERT INTO venture_data.enrollments(org_id,course_id,person_id)
 VALUES('94100000-0000-4000-8000-000000000001','94100000-0000-4000-8000-000000000031','94100000-0000-4000-8000-000000000012');
INSERT INTO venture_data.text_labs(org_id,course_id,lab_id,title,instructions)
 VALUES('94100000-0000-4000-8000-000000000001','94100000-0000-4000-8000-000000000031','94100000-0000-4000-8000-000000000041','Correction history','Instructions');
INSERT INTO venture_data.text_lab_submissions(org_id,course_id,lab_id,person_id,submission_id,content)
 VALUES('94100000-0000-4000-8000-000000000001','94100000-0000-4000-8000-000000000031','94100000-0000-4000-8000-000000000041','94100000-0000-4000-8000-000000000012','94100000-0000-4000-8000-000000000051','source');
INSERT INTO venture_data.lab_reviews(org_id,submission_id,reviewer,score,feedback)
 VALUES('94100000-0000-4000-8000-000000000001','94100000-0000-4000-8000-000000000051','94100000-0000-4000-8000-000000000011',70,'Original');
INSERT INTO venture_data.lab_grade_releases(org_id,submission_id,released_by)
 VALUES('94100000-0000-4000-8000-000000000001','94100000-0000-4000-8000-000000000051','94100000-0000-4000-8000-000000000011');
INSERT INTO venture_data.lab_corrections(org_id,submission_id,correction_id,proposed_by,score,feedback,reason,created_at)
 SELECT '94100000-0000-4000-8000-000000000001','94100000-0000-4000-8000-000000000051',
  ('94100000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,'94100000-0000-4000-8000-000000000011',
  n,'Correction feedback','Correction reason',timestamptz '2026-12-01 00:00:00+00'+(n/2)*interval '1 second'
 FROM generate_series(1,30) n;
INSERT INTO venture_data.lab_correction_approvals(org_id,submission_id,correction_id,approved_by)
 VALUES('94100000-0000-4000-8000-000000000001','94100000-0000-4000-8000-000000000051','94100000-0000-4000-8000-000000000030','94100000-0000-4000-8000-000000000013');
INSERT INTO venture_data.lab_correction_rejections(org_id,submission_id,correction_id,rejected_by,reason)
 VALUES('94100000-0000-4000-8000-000000000001','94100000-0000-4000-8000-000000000051','94100000-0000-4000-8000-000000000029','94100000-0000-4000-8000-000000000013','Rejected reason');

SELECT ok(has_function_privilege('venture_gateway','venture_cmd.lab_correction_page(uuid,uuid,uuid,timestamptz,uuid)','EXECUTE'),'restricted gateway can read correction pages');
SELECT ok(NOT has_function_privilege('anon','venture_cmd.lab_correction_page(uuid,uuid,uuid,timestamptz,uuid)','EXECUTE'),'anonymous role cannot read correction pages');
SELECT ok(NOT has_function_privilege('authenticated','venture_cmd.lab_correction_page(uuid,uuid,uuid,timestamptz,uuid)','EXECUTE'),'authenticated role cannot call correction page directly');
SET LOCAL ROLE venture_gateway;
SELECT is(jsonb_array_length(venture_cmd.lab_correction_page('94100000-0000-4000-8000-000000000021','94100000-0000-4000-8000-000000000001','94100000-0000-4000-8000-000000000051',NULL,NULL)->'corrections'),25,'first correction page is bounded to 25');
SELECT is(venture_cmd.lab_correction_page('94100000-0000-4000-8000-000000000021','94100000-0000-4000-8000-000000000001','94100000-0000-4000-8000-000000000051',NULL,NULL)->'corrections'->0->>'correctionId','94100000-0000-4000-8000-000000000030','first page starts with newest correction including timestamp ties');
SELECT ok(venture_cmd.lab_correction_page('94100000-0000-4000-8000-000000000021','94100000-0000-4000-8000-000000000001','94100000-0000-4000-8000-000000000051',NULL,NULL)->'nextAfter' IS NOT NULL,'first page returns a stable cursor');
SELECT is(jsonb_array_length(venture_cmd.lab_correction_page('94100000-0000-4000-8000-000000000021','94100000-0000-4000-8000-000000000001','94100000-0000-4000-8000-000000000051',
 (venture_cmd.lab_correction_page('94100000-0000-4000-8000-000000000021','94100000-0000-4000-8000-000000000001','94100000-0000-4000-8000-000000000051',NULL,NULL)->'nextAfter'->>'createdAt')::timestamptz,
 (venture_cmd.lab_correction_page('94100000-0000-4000-8000-000000000021','94100000-0000-4000-8000-000000000001','94100000-0000-4000-8000-000000000051',NULL,NULL)->'nextAfter'->>'correctionId')::uuid)->'corrections'),5,'continuation returns exactly the five older corrections');
SELECT is(venture_cmd.lab_correction_page('94100000-0000-4000-8000-000000000021','94100000-0000-4000-8000-000000000001','94100000-0000-4000-8000-000000000051',
 (venture_cmd.lab_correction_page('94100000-0000-4000-8000-000000000021','94100000-0000-4000-8000-000000000001','94100000-0000-4000-8000-000000000051',NULL,NULL)->'nextAfter'->>'createdAt')::timestamptz,
 (venture_cmd.lab_correction_page('94100000-0000-4000-8000-000000000021','94100000-0000-4000-8000-000000000001','94100000-0000-4000-8000-000000000051',NULL,NULL)->'nextAfter'->>'correctionId')::uuid)->'nextAfter','null'::jsonb,'last correction page has no following cursor');
SELECT is(venture_cmd.lab_correction_page('94100000-0000-4000-8000-000000000021','94100000-0000-4000-8000-000000000001','94100000-0000-4000-8000-000000000051',NULL,NULL)->'corrections'->0->>'approvedAt' IS NOT NULL,true,'approval state remains present in correction page');
SELECT is(venture_cmd.lab_correction_page('94100000-0000-4000-8000-000000000021','94100000-0000-4000-8000-000000000001','94100000-0000-4000-8000-000000000051',NULL,NULL)->'corrections'->1->>'rejectionReason','Rejected reason','rejection details remain present in correction page');
SELECT throws_ok($$SELECT venture_cmd.lab_correction_page('94100000-0000-4000-8000-000000000021','94100000-0000-4000-8000-000000000001','94100000-0000-4000-8000-000000000051',now(),NULL)$$,'22023','invalid correction cursor','partial cursor is rejected');
SELECT throws_ok($$SELECT venture_cmd.lab_correction_page('94100000-0000-4000-8000-000000000023','94100000-0000-4000-8000-000000000001','94100000-0000-4000-8000-000000000051',NULL,NULL)$$,'42501','not permitted','non-reviewer cannot inspect correction history');
SELECT throws_ok($$SELECT venture_cmd.lab_correction_page('94100000-0000-4000-8000-000000000021','94100000-0000-4000-8000-000000000002','94100000-0000-4000-8000-000000000051',NULL,NULL)$$,'42501','not permitted','other organisation is denied correction history');
RESET ROLE;
SELECT * FROM finish();
ROLLBACK;
