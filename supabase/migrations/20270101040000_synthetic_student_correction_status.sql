BEGIN;
SET LOCAL search_path=pg_catalog,pg_temp;

-- Keep rejection-table access in the reviewer role. This narrow projection
-- returns only the learner's current correction state and decision timestamp.
GRANT venture_lab_reviewer TO CURRENT_USER WITH INHERIT FALSE, SET TRUE;
GRANT CREATE ON SCHEMA venture_cmd TO venture_lab_reviewer;
SET LOCAL ROLE venture_lab_reviewer;
CREATE OR REPLACE FUNCTION venture_cmd.student_lab_correction_status(p_subject uuid,p_org uuid,p_submission uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE result jsonb;
BEGIN
 IF NOT EXISTS(
  SELECT FROM venture_data.text_lab_submissions s
  JOIN venture_data.people p ON p.person_id=s.person_id
  JOIN venture_data.enrollments e ON (e.org_id,e.course_id,e.person_id)=(s.org_id,s.course_id,s.person_id)
  JOIN venture_data.organizations o ON o.org_id=s.org_id
  JOIN venture_data.lab_grade_releases release ON (release.org_id,release.submission_id)=(s.org_id,s.submission_id)
  WHERE s.org_id=p_org AND s.submission_id=p_submission AND p.auth_subject=p_subject
   AND p.active AND p.eligible_until>clock_timestamp() AND e.active AND o.active
 ) THEN RAISE EXCEPTION 'not permitted' USING ERRCODE='42501'; END IF;
 SELECT jsonb_build_object(
  'status',CASE WHEN latest.approved_at IS NOT NULL THEN 'approved' WHEN latest.rejected_at IS NOT NULL THEN 'rejected' ELSE 'pending' END,
  'updatedAt',coalesce(latest.rejected_at,latest.approved_at,latest.created_at)
 ) INTO result
 FROM (
  SELECT correction.created_at,approval.approved_at,rejection.rejected_at
  FROM venture_data.lab_corrections correction
  LEFT JOIN venture_data.lab_correction_approvals approval ON (approval.org_id,approval.correction_id)=(correction.org_id,correction.correction_id)
  LEFT JOIN venture_data.lab_correction_rejections rejection ON (rejection.org_id,rejection.correction_id)=(correction.org_id,correction.correction_id)
  WHERE correction.org_id=p_org AND correction.submission_id=p_submission
  ORDER BY correction.created_at DESC,correction.correction_id DESC LIMIT 1
 ) latest;
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION venture_cmd.student_lab_correction_status(uuid,uuid,uuid) FROM PUBLIC,anon,authenticated,venture_worker,venture_gateway;
GRANT EXECUTE ON FUNCTION venture_cmd.student_lab_correction_status(uuid,uuid,uuid) TO venture_lab_student;
COMMENT ON FUNCTION venture_cmd.student_lab_correction_status(uuid,uuid,uuid) IS 'venture synthetic learner correction status projection 20270101040000';
RESET ROLE;
REVOKE CREATE ON SCHEMA venture_cmd FROM venture_lab_reviewer;
GRANT venture_lab_reviewer TO CURRENT_USER WITH INHERIT FALSE, SET FALSE;

GRANT venture_lab_student TO CURRENT_USER WITH INHERIT FALSE, SET TRUE;
GRANT CREATE ON SCHEMA venture_cmd TO venture_lab_student;
SET LOCAL ROLE venture_lab_student;
CREATE OR REPLACE FUNCTION venture_cmd.student_lab_grade_page(p_subject uuid,p_org uuid,p_after uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE result jsonb;
BEGIN
 WITH bounded AS MATERIALIZED(
  SELECT l.lab_id,l.title,c.title AS course_title,r.version AS edition,
   coalesce(approved.score,review.score) AS score,
   coalesce(approved.feedback,review.feedback) AS feedback,
   coalesce(approved.approved_at,released.released_at) AS released_at,
   coalesce(correction_status.result->>'status','none') AS correction_status,
   (correction_status.result->>'updatedAt')::timestamptz AS correction_updated_at
  FROM venture_data.people p JOIN venture_data.enrollments e USING(person_id)
  JOIN venture_data.organizations o USING(org_id) JOIN venture_data.courses c USING(org_id,course_id)
  JOIN venture_data.text_labs l USING(org_id,course_id)
  JOIN venture_data.text_lab_submissions submission ON (submission.org_id,submission.course_id,submission.lab_id,submission.person_id)=(e.org_id,e.course_id,l.lab_id,p.person_id)
  JOIN venture_data.lab_grade_releases released ON released.org_id=submission.org_id AND released.submission_id=submission.submission_id
  JOIN venture_data.lab_reviews review ON review.org_id=submission.org_id AND review.submission_id=submission.submission_id
  LEFT JOIN LATERAL(
   SELECT correction.score,correction.feedback,approval.approved_at
   FROM venture_data.lab_corrections correction
   JOIN venture_data.lab_correction_approvals approval ON (approval.org_id,approval.correction_id)=(correction.org_id,correction.correction_id)
   WHERE correction.org_id=submission.org_id AND correction.submission_id=submission.submission_id
   ORDER BY approval.approved_at DESC,correction.correction_id DESC LIMIT 1
  ) approved ON true
  LEFT JOIN LATERAL(SELECT venture_cmd.student_lab_correction_status(p_subject,p_org,submission.submission_id) AS result) correction_status ON true
  LEFT JOIN venture_data.lab_published_revisions r ON r.org_id=l.org_id AND r.edition_lab_id=l.lab_id
  WHERE p.auth_subject=p_subject AND p.active AND p.eligible_until>clock_timestamp()
   AND e.org_id=p_org AND e.active AND o.active AND (p_after IS NULL OR l.lab_id>p_after)
  ORDER BY l.lab_id LIMIT 26
 ),page AS(SELECT *,row_number() OVER(ORDER BY lab_id) AS position FROM bounded)
 SELECT jsonb_build_object(
  'grades',coalesce(jsonb_agg(jsonb_build_object('labId',lab_id,'title',title,'courseTitle',course_title,'edition',coalesce(edition,1),'score',score,'feedback',feedback,'releasedAt',released_at,'correctionStatus',correction_status,'correctionUpdatedAt',correction_updated_at) ORDER BY position) FILTER(WHERE position<=25),'[]'::jsonb),
  'nextAfter',CASE WHEN count(*)>25 THEN (SELECT lab_id::text FROM page WHERE position=25) ELSE NULL END
 ) INTO result FROM page;
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION venture_cmd.student_lab_grade_page(uuid,uuid,uuid) FROM PUBLIC,anon,authenticated,venture_worker;
GRANT EXECUTE ON FUNCTION venture_cmd.student_lab_grade_page(uuid,uuid,uuid) TO venture_gateway;
COMMENT ON FUNCTION venture_cmd.student_lab_grade_page(uuid,uuid,uuid) IS 'venture synthetic student lab correction status page 20270101040000';
RESET ROLE;
REVOKE CREATE ON SCHEMA venture_cmd FROM venture_lab_student;
GRANT venture_lab_student TO CURRENT_USER WITH INHERIT FALSE, SET FALSE;
COMMIT;
