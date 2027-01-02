BEGIN;
SET LOCAL search_path=pg_catalog,pg_temp;

-- Track when the latest visible response text changed. A status-only update
-- must not create another student notification. Historical response text is
-- not kept in support_request_events, so notifications represent only the
-- current visible response and never include its content.
ALTER TABLE venture_data.support_requests
 ADD COLUMN staff_response_at timestamptz;
UPDATE venture_data.support_requests
 SET staff_response_at=updated_at
 WHERE response_by IS NOT NULL AND staff_response<>'';
ALTER TABLE venture_data.support_requests
 ADD CONSTRAINT support_response_timestamp_consistency CHECK(
  (staff_response='' AND response_by IS NULL AND staff_response_at IS NULL)
  OR (staff_response<>'' AND response_by IS NOT NULL AND staff_response_at IS NOT NULL)
 );
GRANT UPDATE(staff_response_at) ON venture_data.support_requests TO venture_support_admin;

-- The student notification function owner may inspect only the minimum
-- columns needed to project a generic event, and RLS excludes org workspace
-- tickets even if an owner query is accidentally broadened.
GRANT SELECT(ticket_id,requester_id,org_id,workspace,response_by,staff_response_at)
 ON venture_data.support_requests TO venture_lab_student;
DROP POLICY IF EXISTS student_notification_support_response_read ON venture_data.support_requests;
CREATE POLICY student_notification_support_response_read ON venture_data.support_requests
 FOR SELECT TO venture_lab_student USING(workspace='student');

GRANT venture_lab_student TO CURRENT_USER WITH INHERIT FALSE,SET TRUE;
GRANT CREATE ON SCHEMA venture_cmd TO venture_lab_student;
SET LOCAL ROLE venture_lab_student;

CREATE OR REPLACE FUNCTION venture_cmd.student_notifications_page(p_subject uuid,p_org uuid,p_after_at timestamptz,p_after_id uuid,p_after_type text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid; last_read timestamptz; result jsonb;
BEGIN
 PERFORM venture_cmd.require_approved_org(p_org);
 SELECT p.person_id INTO actor
 FROM venture_data.people p JOIN venture_data.organizations o ON o.org_id=p_org
 WHERE p.auth_subject=p_subject AND p.active AND p.eligible_until>clock_timestamp() AND o.active
  AND EXISTS(SELECT FROM venture_data.enrollments e WHERE e.org_id=p_org AND e.person_id=p.person_id AND e.active);
 IF actor IS NULL THEN RAISE EXCEPTION 'not permitted' USING ERRCODE='42501'; END IF;
 IF (p_after_at IS NULL)<>(p_after_id IS NULL) OR (p_after_at IS NULL)<>(p_after_type IS NULL)
  OR (p_after_type IS NOT NULL AND p_after_type NOT IN('lab_grade_released','lab_grade_corrected','quiz_grade_released','support_response')) THEN
  RAISE EXCEPTION 'invalid cursor' USING ERRCODE='22023';
 END IF;
 SELECT r.last_read_at INTO last_read FROM venture_data.student_notification_reads r WHERE r.org_id=p_org AND r.person_id=actor;
 WITH events AS MATERIALIZED(
  SELECT release.submission_id AS source_id,'lab_grade_released'::text AS kind,release.released_at AS occurred_at,
   course.course_id,course.title AS course_title,lab.title AS lab_title,NULL::text AS quiz_title
  FROM venture_data.enrollments enrollment
  JOIN venture_data.text_lab_submissions submission ON (submission.org_id,submission.course_id,submission.person_id)=(enrollment.org_id,enrollment.course_id,enrollment.person_id)
  JOIN venture_data.lab_grade_releases release ON (release.org_id,release.submission_id)=(submission.org_id,submission.submission_id)
  JOIN venture_data.courses course ON (course.org_id,course.course_id)=(submission.org_id,submission.course_id)
  JOIN venture_data.text_labs lab ON (lab.org_id,lab.course_id,lab.lab_id)=(submission.org_id,submission.course_id,submission.lab_id)
  WHERE enrollment.org_id=p_org AND enrollment.person_id=actor AND enrollment.active
  UNION ALL
  SELECT approval.correction_id,'lab_grade_corrected'::text,approval.approved_at,course.course_id,course.title,lab.title,NULL::text
  FROM venture_data.enrollments enrollment
  JOIN venture_data.text_lab_submissions submission ON (submission.org_id,submission.course_id,submission.person_id)=(enrollment.org_id,enrollment.course_id,enrollment.person_id)
  JOIN venture_data.lab_grade_releases release ON (release.org_id,release.submission_id)=(submission.org_id,submission.submission_id)
  JOIN venture_data.lab_correction_approvals approval ON (approval.org_id,approval.submission_id)=(submission.org_id,submission.submission_id)
  JOIN venture_data.courses course ON (course.org_id,course.course_id)=(submission.org_id,submission.course_id)
  JOIN venture_data.text_labs lab ON (lab.org_id,lab.course_id,lab.lab_id)=(submission.org_id,submission.course_id,submission.lab_id)
  WHERE enrollment.org_id=p_org AND enrollment.person_id=actor AND enrollment.active
  UNION ALL
  SELECT release.attempt_id,'quiz_grade_released'::text,release.released_at,course.course_id,course.title,NULL::text,quiz.title
  FROM venture_data.enrollments enrollment
  JOIN venture_data.attempts attempt ON (attempt.org_id,attempt.course_id,attempt.person_id)=(enrollment.org_id,enrollment.course_id,enrollment.person_id)
  JOIN venture_data.quiz_grade_releases release ON (release.org_id,release.attempt_id)=(attempt.org_id,attempt.attempt_id)
  JOIN venture_data.courses course ON (course.org_id,course.course_id)=(attempt.org_id,attempt.course_id)
  JOIN venture_data.studio_quizzes quiz ON (quiz.org_id,quiz.quiz_id)=(attempt.org_id,attempt.quiz_id)
  WHERE enrollment.org_id=p_org AND enrollment.person_id=actor AND enrollment.active
   AND attempt.workflow_attempt AND attempt.submitted_at IS NOT NULL
  UNION ALL
  SELECT request.ticket_id,'support_response'::text,request.staff_response_at,NULL::uuid,NULL::text,NULL::text,NULL::text
  FROM venture_data.support_requests request
  WHERE request.requester_id=actor AND request.org_id=p_org AND request.workspace='student'
   AND request.response_by IS NOT NULL AND request.staff_response_at IS NOT NULL
 ), visible AS MATERIALIZED(
  SELECT * FROM events WHERE p_after_at IS NULL OR (occurred_at,source_id,kind)<(p_after_at,p_after_id,p_after_type)
 ), numbered AS(
  SELECT visible.*,row_number() OVER(ORDER BY occurred_at DESC,source_id DESC,kind DESC) AS position FROM visible
 ), unread AS(SELECT count(*)::int AS total FROM events WHERE last_read IS NULL OR occurred_at>last_read)
 SELECT jsonb_build_object(
  'notifications',coalesce(jsonb_agg(jsonb_build_object('id',source_id,'type',kind,'courseId',course_id,'courseTitle',course_title,'labTitle',lab_title,'quizTitle',quiz_title,'occurredAt',to_char(occurred_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),'read',last_read IS NOT NULL AND occurred_at<=last_read) ORDER BY occurred_at DESC,source_id DESC,kind DESC) FILTER(WHERE position<=25),'[]'::jsonb),
  'nextAfter',CASE WHEN count(*)>25 THEN (SELECT jsonb_build_object('occurredAt',to_char(occurred_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),'id',source_id,'type',kind) FROM numbered WHERE position=25) ELSE NULL END,
  'unreadCount',(SELECT total FROM unread)
 ) INTO result FROM numbered;
 RETURN result;
END $$;

CREATE OR REPLACE FUNCTION venture_cmd.mark_student_notifications_read(p_subject uuid,p_org uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid; marked_at timestamptz;
BEGIN
 PERFORM venture_cmd.require_approved_org(p_org);
 SELECT p.person_id INTO actor FROM venture_data.people p JOIN venture_data.organizations o ON o.org_id=p_org
 WHERE p.auth_subject=p_subject AND p.active AND p.eligible_until>clock_timestamp() AND o.active
  AND EXISTS(SELECT FROM venture_data.enrollments e WHERE e.org_id=p_org AND e.person_id=p.person_id AND e.active);
 IF actor IS NULL THEN RAISE EXCEPTION 'not permitted' USING ERRCODE='42501'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('student-notification-read:'||p_org::text||':'||actor::text,0));
 marked_at:=clock_timestamp();
 INSERT INTO venture_data.student_notification_reads(org_id,person_id,last_read_at) VALUES(p_org,actor,marked_at)
 ON CONFLICT(org_id,person_id) DO UPDATE SET last_read_at=GREATEST(venture_data.student_notification_reads.last_read_at,EXCLUDED.last_read_at);
 RETURN jsonb_build_object('markedAt',marked_at);
END $$;
REVOKE ALL ON FUNCTION venture_cmd.student_notifications_page(uuid,uuid,timestamptz,uuid,text),venture_cmd.mark_student_notifications_read(uuid,uuid)
 FROM PUBLIC,anon,authenticated,venture_worker;
GRANT EXECUTE ON FUNCTION venture_cmd.student_notifications_page(uuid,uuid,timestamptz,uuid,text),venture_cmd.mark_student_notifications_read(uuid,uuid)
 TO venture_gateway;
COMMENT ON FUNCTION venture_cmd.student_notifications_page(uuid,uuid,timestamptz,uuid,text)
 IS 'venture synthetic student support response notifications 20270113000000';

RESET ROLE;
REVOKE CREATE ON SCHEMA venture_cmd FROM venture_lab_student;
GRANT venture_lab_student TO CURRENT_USER WITH INHERIT FALSE,SET FALSE;

GRANT venture_support_admin TO CURRENT_USER WITH INHERIT FALSE,SET TRUE;
GRANT CREATE ON SCHEMA venture_cmd TO venture_support_admin;
SET LOCAL ROLE venture_support_admin;

CREATE OR REPLACE FUNCTION venture_cmd.respond_support_request(
 p_subject uuid,p_ticket uuid,p_expected_version int,p_request uuid,p_state text,p_response text
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid; item venture_data.support_requests%ROWTYPE; prior venture_audit.support_request_events%ROWTYPE; fingerprint text;
BEGIN
 IF p_subject IS NULL OR p_ticket IS NULL OR p_expected_version IS NULL OR p_expected_version<1 OR p_request IS NULL
   OR p_state IS NULL OR p_state NOT IN ('in_progress','resolved') OR p_response IS NULL OR char_length(p_response)>2000 THEN
  RAISE EXCEPTION 'invalid support response' USING ERRCODE='22023';
 END IF;
 SELECT p.person_id INTO actor FROM venture_data.people p JOIN venture_data.platform_admins a USING(person_id)
  WHERE p.auth_subject=p_subject AND p.active AND p.eligible_until>clock_timestamp() AND a.active;
 IF actor IS NULL THEN RAISE EXCEPTION 'not permitted' USING ERRCODE='42501'; END IF;
 PERFORM 1 FROM venture_data.people WHERE person_id=actor FOR SHARE;
 PERFORM 1 FROM venture_data.platform_admins WHERE person_id=actor FOR SHARE;
 IF NOT EXISTS(SELECT FROM venture_data.people p JOIN venture_data.platform_admins a USING(person_id)
  WHERE p.person_id=actor AND p.auth_subject=p_subject AND p.active AND p.eligible_until>clock_timestamp() AND a.active) THEN
  RAISE EXCEPTION 'not permitted' USING ERRCODE='42501';
 END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('support-response:'||p_request::text,0));
 SELECT * INTO item FROM venture_data.support_requests WHERE ticket_id=p_ticket FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'not permitted' USING ERRCODE='42501'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('student-notification-read:'||item.org_id::text||':'||item.requester_id::text,0));
 fingerprint:=md5(p_response);
 SELECT * INTO prior FROM venture_audit.support_request_events WHERE request_id=p_request;
 IF FOUND THEN
  IF prior.ticket_id<>p_ticket OR prior.actor<>actor OR prior.action<>'responded' OR prior.expected_version<>p_expected_version
    OR prior.target_state<>p_state OR prior.response_fingerprint<>fingerprint THEN
   RAISE EXCEPTION 'support request changed' USING ERRCODE='55000';
  END IF;
  RETURN jsonb_build_object('ticketId',p_ticket,'state',prior.target_state,'version',prior.result_version,'replayed',true);
 END IF;
 IF item.version<>p_expected_version THEN RAISE EXCEPTION 'support request changed' USING ERRCODE='55000'; END IF;
 UPDATE venture_data.support_requests SET state=p_state,staff_response=btrim(p_response),
  response_by=CASE WHEN btrim(p_response)='' THEN NULL ELSE actor END,
  staff_response_at=CASE WHEN btrim(p_response)='' THEN NULL
   WHEN btrim(p_response) IS DISTINCT FROM item.staff_response THEN clock_timestamp()
   ELSE item.staff_response_at END,
  version=version+1,updated_at=clock_timestamp()
  WHERE ticket_id=p_ticket;
 INSERT INTO venture_audit.support_request_events(request_id,ticket_id,actor,action,previous_state,target_state,expected_version,result_version,response_fingerprint)
  VALUES(p_request,p_ticket,actor,'responded',item.state,p_state,p_expected_version,p_expected_version+1,fingerprint);
 RETURN jsonb_build_object('ticketId',p_ticket,'state',p_state,'version',p_expected_version+1,'replayed',false);
END $$;
REVOKE ALL ON FUNCTION venture_cmd.respond_support_request(uuid,uuid,int,uuid,text,text) FROM PUBLIC,anon,authenticated,venture_gateway,venture_worker;
GRANT EXECUTE ON FUNCTION venture_cmd.respond_support_request(uuid,uuid,int,uuid,text,text) TO venture_gateway;
COMMENT ON FUNCTION venture_cmd.respond_support_request(uuid,uuid,int,uuid,text,text)
 IS 'venture synthetic support response concurrency 20270101110000';

RESET ROLE;
REVOKE CREATE ON SCHEMA venture_cmd FROM venture_support_admin;
GRANT venture_support_admin TO CURRENT_USER WITH INHERIT FALSE,SET FALSE;
COMMIT;
