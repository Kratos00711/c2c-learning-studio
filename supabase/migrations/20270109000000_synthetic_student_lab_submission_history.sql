BEGIN;
SET LOCAL search_path=pg_catalog,pg_temp;

-- Stable, bounded keyset access for a learner's own final lab submissions.
CREATE INDEX text_lab_submission_student_history_idx
 ON venture_data.text_lab_submissions(org_id,person_id,submitted_at DESC,submission_id DESC);

GRANT venture_lab_student TO CURRENT_USER WITH INHERIT FALSE,SET TRUE;
GRANT CREATE ON SCHEMA venture_cmd TO venture_lab_student;
SET LOCAL ROLE venture_lab_student;
CREATE FUNCTION venture_cmd.lock_student_lab_history(p_subject uuid,p_org uuid) RETURNS uuid
LANGUAGE plpgsql VOLATILE SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid;
BEGIN
 SELECT person_id INTO actor FROM venture_data.people WHERE auth_subject=p_subject;
 IF actor IS NULL THEN RETURN NULL; END IF;
 PERFORM 1 FROM venture_data.organizations WHERE org_id=p_org FOR SHARE;
 PERFORM 1 FROM venture_data.people WHERE person_id=actor FOR SHARE;
 PERFORM 1 FROM venture_data.enrollments WHERE org_id=p_org AND person_id=actor FOR SHARE;
 IF NOT EXISTS(
   SELECT FROM venture_data.people person JOIN venture_data.organizations organisation ON organisation.org_id=p_org
   WHERE person.person_id=actor AND person.auth_subject=p_subject AND person.active
    AND person.eligible_until>clock_timestamp() AND organisation.active
  ) THEN RETURN NULL; END IF;
 RETURN actor;
END $$;
REVOKE ALL ON FUNCTION venture_cmd.lock_student_lab_history(uuid,uuid) FROM PUBLIC,anon,authenticated,venture_gateway,venture_worker;
COMMENT ON FUNCTION venture_cmd.lock_student_lab_history(uuid,uuid)
 IS 'venture synthetic internal student lab history lifecycle lock 20270109000000';

CREATE FUNCTION venture_cmd.student_lab_submission_history_page(
 p_subject uuid,p_org uuid,p_after_submitted_at timestamptz,p_after_submission_id uuid
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE result jsonb; actor uuid;
BEGIN
 IF (p_after_submitted_at IS NULL)<>(p_after_submission_id IS NULL) THEN
  RAISE EXCEPTION 'invalid lab submission cursor' USING ERRCODE='22023';
 END IF;
 actor:=venture_cmd.lock_student_lab_history(p_subject,p_org);
 IF actor IS NULL THEN RETURN jsonb_build_object('submissions','[]'::jsonb,'nextAfter',NULL); END IF;
 WITH bounded AS MATERIALIZED(
  SELECT submission.submission_id,submission.lab_id,submission.submitted_at,
   coalesce(revision.lab_id,submission.lab_id) AS root_lab_id,
   coalesce(revision.version,1) AS edition,lab.title,course.title AS course_title
  FROM venture_data.people person
  JOIN venture_data.enrollments enrollment ON enrollment.person_id=person.person_id AND enrollment.org_id=p_org
  JOIN venture_data.organizations organisation ON organisation.org_id=enrollment.org_id
  JOIN venture_data.courses course ON (course.org_id,course.course_id)=(enrollment.org_id,enrollment.course_id)
  JOIN venture_data.text_labs lab ON (lab.org_id,lab.course_id)=(enrollment.org_id,enrollment.course_id)
  JOIN venture_data.text_lab_submissions submission
   ON (submission.org_id,submission.course_id,submission.lab_id,submission.person_id)=
      (enrollment.org_id,enrollment.course_id,lab.lab_id,person.person_id)
  LEFT JOIN venture_data.lab_published_revisions revision
   ON revision.org_id=submission.org_id AND revision.edition_lab_id=submission.lab_id
  WHERE person.person_id=actor AND person.auth_subject=p_subject AND person.active AND person.eligible_until>clock_timestamp()
   AND enrollment.active AND organisation.active
   AND (p_after_submitted_at IS NULL OR
     (submission.submitted_at,submission.submission_id)<(p_after_submitted_at,p_after_submission_id))
  ORDER BY submission.submitted_at DESC,submission.submission_id DESC LIMIT 26
 ), page AS (
  SELECT *,row_number() OVER(ORDER BY submitted_at DESC,submission_id DESC) AS position FROM bounded
 )
 SELECT jsonb_build_object(
  'submissions',coalesce(jsonb_agg(jsonb_build_object(
    'submissionId',submission_id,'labId',lab_id,'rootLabId',root_lab_id,'edition',edition,
    'title',title,'courseTitle',course_title,'submittedAt',submitted_at
   ) ORDER BY position) FILTER(WHERE position<=25),'[]'::jsonb),
  'nextAfter',CASE WHEN count(*)>25 THEN (
   SELECT jsonb_build_object(
    'submittedAt',to_char(submitted_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
    'submissionId',submission_id
   ) FROM page WHERE position=25
  ) ELSE NULL END
 ) INTO result FROM page;
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION venture_cmd.student_lab_submission_history_page(uuid,uuid,timestamptz,uuid)
 FROM PUBLIC,anon,authenticated,venture_worker;
GRANT EXECUTE ON FUNCTION venture_cmd.student_lab_submission_history_page(uuid,uuid,timestamptz,uuid) TO venture_gateway;
COMMENT ON FUNCTION venture_cmd.student_lab_submission_history_page(uuid,uuid,timestamptz,uuid)
 IS 'venture synthetic student own lab submission history page 20270109000000';
RESET ROLE;
REVOKE CREATE ON SCHEMA venture_cmd FROM venture_lab_student;
GRANT venture_lab_student TO CURRENT_USER WITH INHERIT FALSE,SET FALSE;
COMMIT;
