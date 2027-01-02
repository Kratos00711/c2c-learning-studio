BEGIN;
SET LOCAL search_path=pg_catalog,pg_temp;
GRANT venture_lab_student TO CURRENT_USER WITH INHERIT FALSE,SET TRUE;
GRANT CREATE ON SCHEMA venture_cmd TO venture_lab_student;
SET LOCAL ROLE venture_lab_student;

CREATE OR REPLACE FUNCTION venture_cmd.student_notifications_page(p_subject uuid,p_org uuid,p_after_at timestamptz,p_after_id uuid,p_after_type text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid; last_read timestamptz; result jsonb;
BEGIN
 SELECT p.person_id INTO actor
 FROM venture_data.people p JOIN venture_data.organizations o ON o.org_id=p_org
 WHERE p.auth_subject=p_subject AND p.active AND p.eligible_until>clock_timestamp() AND o.active
  AND EXISTS(SELECT FROM venture_data.enrollments e WHERE e.org_id=p_org AND e.person_id=p.person_id AND e.active);
 IF actor IS NULL THEN RAISE EXCEPTION 'not permitted' USING ERRCODE='42501'; END IF;
 IF (p_after_at IS NULL)<>(p_after_id IS NULL) OR (p_after_at IS NULL)<>(p_after_type IS NULL)
  OR (p_after_type IS NOT NULL AND p_after_type NOT IN('lab_grade_released','lab_grade_corrected')) THEN
  RAISE EXCEPTION 'invalid cursor' USING ERRCODE='22023';
 END IF;
 SELECT r.last_read_at INTO last_read FROM venture_data.student_notification_reads r WHERE r.org_id=p_org AND r.person_id=actor;
 WITH events AS MATERIALIZED(
  SELECT release.submission_id AS source_id,'lab_grade_released'::text AS kind,release.released_at AS occurred_at,
   course.course_id,course.title AS course_title,lab.title AS lab_title
  FROM venture_data.enrollments enrollment
  JOIN venture_data.text_lab_submissions submission ON (submission.org_id,submission.course_id,submission.person_id)=(enrollment.org_id,enrollment.course_id,enrollment.person_id)
  JOIN venture_data.lab_grade_releases release ON (release.org_id,release.submission_id)=(submission.org_id,submission.submission_id)
  JOIN venture_data.courses course ON (course.org_id,course.course_id)=(submission.org_id,submission.course_id)
  JOIN venture_data.text_labs lab ON (lab.org_id,lab.course_id,lab.lab_id)=(submission.org_id,submission.course_id,submission.lab_id)
  WHERE enrollment.org_id=p_org AND enrollment.person_id=actor AND enrollment.active
  UNION ALL
  SELECT approval.correction_id,'lab_grade_corrected'::text,approval.approved_at,course.course_id,course.title,lab.title
  FROM venture_data.enrollments enrollment
  JOIN venture_data.text_lab_submissions submission ON (submission.org_id,submission.course_id,submission.person_id)=(enrollment.org_id,enrollment.course_id,enrollment.person_id)
  JOIN venture_data.lab_grade_releases release ON (release.org_id,release.submission_id)=(submission.org_id,submission.submission_id)
  JOIN venture_data.lab_correction_approvals approval ON (approval.org_id,approval.submission_id)=(submission.org_id,submission.submission_id)
  JOIN venture_data.courses course ON (course.org_id,course.course_id)=(submission.org_id,submission.course_id)
  JOIN venture_data.text_labs lab ON (lab.org_id,lab.course_id,lab.lab_id)=(submission.org_id,submission.course_id,submission.lab_id)
  WHERE enrollment.org_id=p_org AND enrollment.person_id=actor AND enrollment.active
 ), visible AS MATERIALIZED(
  SELECT * FROM events WHERE p_after_at IS NULL OR (occurred_at,source_id,kind)<(p_after_at,p_after_id,p_after_type)
 ), numbered AS(
  SELECT visible.*,row_number() OVER(ORDER BY occurred_at DESC,source_id DESC,kind DESC) AS position FROM visible
 ), unread AS(SELECT count(*)::int AS total FROM events WHERE last_read IS NULL OR occurred_at>last_read)
 SELECT jsonb_build_object(
  'notifications',coalesce(jsonb_agg(jsonb_build_object('id',source_id,'type',kind,'courseId',course_id,'courseTitle',course_title,'labTitle',lab_title,'occurredAt',to_char(occurred_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),'read',last_read IS NOT NULL AND occurred_at<=last_read) ORDER BY occurred_at DESC,source_id DESC,kind DESC) FILTER(WHERE position<=25),'[]'::jsonb),
  'nextAfter',CASE WHEN count(*)>25 THEN (SELECT jsonb_build_object('occurredAt',to_char(occurred_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),'id',source_id,'type',kind) FROM numbered WHERE position=25) ELSE NULL END,
  'unreadCount',(SELECT total FROM unread)
 ) INTO result FROM numbered;
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION venture_cmd.student_notifications_page(uuid,uuid,timestamptz,uuid,text) FROM PUBLIC,anon,authenticated,venture_worker;
GRANT EXECUTE ON FUNCTION venture_cmd.student_notifications_page(uuid,uuid,timestamptz,uuid,text) TO venture_gateway;
COMMENT ON FUNCTION venture_cmd.student_notifications_page(uuid,uuid,timestamptz,uuid,text) IS 'venture synthetic student notification cursor precision 20270101060000';

RESET ROLE;
REVOKE CREATE ON SCHEMA venture_cmd FROM venture_lab_student;
GRANT venture_lab_student TO CURRENT_USER WITH INHERIT FALSE,SET FALSE;
COMMIT;
