BEGIN;
SET LOCAL search_path=pg_catalog,pg_temp;
GRANT venture_lab_reviewer TO CURRENT_USER WITH INHERIT FALSE, SET TRUE;
GRANT CREATE ON SCHEMA venture_cmd TO venture_lab_reviewer;
SET LOCAL ROLE venture_lab_reviewer;
CREATE OR REPLACE FUNCTION venture_cmd.lab_review_queue(p_subject uuid,p_org uuid,p_course uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid;
BEGIN
 SELECT p.person_id INTO actor FROM venture_data.people p
 JOIN venture_data.org_members m USING(person_id) JOIN venture_data.organizations o USING(org_id)
 JOIN venture_data.course_staff s USING(org_id,person_id)
 WHERE p.auth_subject=p_subject AND p.active AND p.eligible_until>clock_timestamp()
 AND m.org_id=p_org AND m.active AND o.active AND s.course_id=p_course AND s.can_grade;
 IF actor IS NULL THEN RAISE EXCEPTION 'not permitted' USING ERRCODE='42501'; END IF;
 RETURN (SELECT coalesce(jsonb_agg(to_jsonb(item)),'[]'::jsonb) FROM (
  SELECT sub.submission_id AS "submissionId",l.title AS "labTitle",sub.person_id AS "studentId",
   sub.content,sub.submitted_at AS "submittedAt",r.score,r.feedback,(rel.submission_id IS NOT NULL) AS released
  FROM venture_data.text_lab_submissions sub JOIN venture_data.text_labs l USING(org_id,lab_id)
  JOIN venture_data.people student ON student.person_id=sub.person_id
  JOIN venture_data.enrollments e ON (e.org_id,e.course_id,e.person_id)=(sub.org_id,sub.course_id,sub.person_id)
  LEFT JOIN venture_data.lab_reviews r ON (r.org_id,r.submission_id)=(sub.org_id,sub.submission_id)
  LEFT JOIN venture_data.lab_grade_releases rel ON (rel.org_id,rel.submission_id)=(sub.org_id,sub.submission_id)
  WHERE sub.org_id=p_org AND sub.course_id=p_course AND sub.person_id<>actor
    AND student.active AND student.eligible_until>clock_timestamp() AND e.active
  ORDER BY sub.submitted_at,sub.submission_id LIMIT 100
 ) item);
END $$;
COMMENT ON FUNCTION venture_cmd.lab_review_queue(uuid,uuid,uuid) IS 'venture synthetic review queue fix 20261217033338';
RESET ROLE;
REVOKE CREATE ON SCHEMA venture_cmd FROM venture_lab_reviewer;
GRANT venture_lab_reviewer TO CURRENT_USER WITH INHERIT FALSE, SET FALSE;
COMMIT;
