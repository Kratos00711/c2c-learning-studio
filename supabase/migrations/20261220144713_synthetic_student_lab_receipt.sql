BEGIN;
SET LOCAL search_path=pg_catalog,pg_temp;
-- The subject is supplied only by the authenticated server gateway. The gateway
-- has no table access, and this private command is not granted to Data API roles.
GRANT venture_lab_student TO CURRENT_USER WITH INHERIT FALSE, SET TRUE;
GRANT CREATE ON SCHEMA venture_cmd TO venture_lab_student;
SET LOCAL ROLE venture_lab_student;
CREATE FUNCTION venture_cmd.student_lab_submission(p_subject uuid,p_org uuid,p_lab uuid) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
 SELECT jsonb_build_object('submissionId',s.submission_id,'content',s.content,'submittedAt',s.submitted_at)
 FROM venture_data.people p
 JOIN venture_data.enrollments e ON e.person_id=p.person_id
 JOIN venture_data.organizations o ON o.org_id=e.org_id
 JOIN venture_data.text_lab_submissions s ON (s.org_id,s.course_id,s.person_id)=(e.org_id,e.course_id,p.person_id)
 WHERE p.auth_subject=p_subject AND p.active AND p.eligible_until>clock_timestamp()
   AND e.active AND o.active AND s.org_id=p_org AND s.lab_id=p_lab
$$;
REVOKE ALL ON FUNCTION venture_cmd.student_lab_submission(uuid,uuid,uuid) FROM PUBLIC,anon,authenticated,venture_worker;
GRANT EXECUTE ON FUNCTION venture_cmd.student_lab_submission(uuid,uuid,uuid) TO venture_gateway;
COMMENT ON FUNCTION venture_cmd.student_lab_submission(uuid,uuid,uuid) IS 'venture synthetic student lab submission 20261220144713';
RESET ROLE;
REVOKE CREATE ON SCHEMA venture_cmd FROM venture_lab_student;
GRANT venture_lab_student TO CURRENT_USER WITH INHERIT FALSE, SET FALSE;
COMMIT;
