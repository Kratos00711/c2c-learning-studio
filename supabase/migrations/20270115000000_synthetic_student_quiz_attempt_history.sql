BEGIN;
SET LOCAL search_path=pg_catalog,pg_temp;

CREATE INDEX student_quiz_attempt_history_idx
 ON venture_data.attempts(org_id,person_id,deadline DESC,attempt_id DESC)
 WHERE workflow_attempt;

GRANT venture_attempt_starter TO CURRENT_USER WITH INHERIT FALSE,SET TRUE;
GRANT CREATE ON SCHEMA venture_cmd TO venture_attempt_starter;
SET LOCAL ROLE venture_attempt_starter;

CREATE FUNCTION venture_cmd.student_quiz_attempt_history_page(
 p_subject uuid,p_org uuid,p_after_deadline timestamptz,p_after_attempt_id uuid
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE result jsonb; actor uuid;
BEGIN
 IF p_subject IS NULL OR p_org IS NULL OR
   ((p_after_deadline IS NULL)<>(p_after_attempt_id IS NULL)) THEN
  RAISE EXCEPTION 'invalid quiz attempt history cursor' USING ERRCODE='22023';
 END IF;
 PERFORM venture_cmd.require_approved_org(p_org);
 SELECT person_id INTO actor FROM venture_data.people
  WHERE auth_subject=p_subject AND active AND eligible_until>clock_timestamp();
 IF actor IS NULL THEN
  RETURN jsonb_build_object('attempts','[]'::jsonb,'nextAfter',NULL);
 END IF;
 PERFORM 1 FROM venture_data.organizations WHERE org_id=p_org FOR SHARE;
 PERFORM 1 FROM venture_data.people WHERE person_id=actor FOR SHARE;
 PERFORM 1 FROM venture_data.enrollments WHERE org_id=p_org AND person_id=actor FOR SHARE;
 IF NOT EXISTS(SELECT FROM venture_data.people person
   JOIN venture_data.organizations organisation ON organisation.org_id=p_org
   JOIN venture_data.enrollments enrollment ON enrollment.org_id=organisation.org_id AND enrollment.person_id=person.person_id
   WHERE person.person_id=actor AND person.auth_subject=p_subject AND person.active
    AND person.eligible_until>clock_timestamp() AND organisation.active AND enrollment.active) THEN
  RETURN jsonb_build_object('attempts','[]'::jsonb,'nextAfter',NULL);
 END IF;

 WITH bounded AS MATERIALIZED(
  SELECT attempt.attempt_id,attempt.quiz_id,attempt.deadline,attempt.submitted_at,
   quiz.title,course.title AS course_title
  FROM venture_data.attempts attempt
  JOIN venture_data.enrollments enrollment
   ON (enrollment.org_id,enrollment.course_id,enrollment.person_id)=
      (attempt.org_id,attempt.course_id,attempt.person_id)
  JOIN venture_data.organizations organisation ON organisation.org_id=attempt.org_id
  JOIN venture_data.quizzes assessment
   ON (assessment.org_id,assessment.course_id,assessment.quiz_id)=
      (attempt.org_id,attempt.course_id,attempt.quiz_id)
  JOIN venture_data.studio_quizzes quiz ON (quiz.org_id,quiz.quiz_id)=(attempt.org_id,attempt.quiz_id)
  JOIN venture_data.courses course ON (course.org_id,course.course_id)=(attempt.org_id,attempt.course_id)
  WHERE attempt.org_id=p_org AND attempt.person_id=actor AND attempt.workflow_attempt
   AND enrollment.active AND organisation.active
   AND (p_after_deadline IS NULL OR (attempt.deadline,attempt.attempt_id)<(p_after_deadline,p_after_attempt_id))
  ORDER BY attempt.deadline DESC,attempt.attempt_id DESC LIMIT 26
 ), page AS(
  SELECT *,row_number() OVER(ORDER BY deadline DESC,attempt_id DESC) AS position FROM bounded
 )
 SELECT jsonb_build_object(
  'attempts',coalesce(jsonb_agg(jsonb_build_object(
   'attemptId',attempt_id,'quizId',quiz_id,'title',title,'courseTitle',course_title,
   'deadline',deadline,'submittedAt',submitted_at,
   'status',CASE WHEN submitted_at IS NOT NULL THEN 'submitted'
    WHEN deadline<=clock_timestamp() THEN 'closed' ELSE 'in_progress' END,
   'receipt',CASE WHEN submitted_at IS NOT NULL THEN attempt_id ELSE NULL END
  ) ORDER BY position) FILTER(WHERE position<=25),'[]'::jsonb),
  'nextAfter',CASE WHEN count(*)>25 THEN (
   SELECT jsonb_build_object(
    'deadline',to_char(deadline AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
    'attemptId',attempt_id
   ) FROM page WHERE position=25
  ) ELSE NULL END
 ) INTO result FROM page;
 RETURN result;
END $$;

REVOKE ALL ON FUNCTION venture_cmd.student_quiz_attempt_history_page(uuid,uuid,timestamptz,uuid)
 FROM PUBLIC,anon,authenticated,venture_worker;
GRANT EXECUTE ON FUNCTION venture_cmd.student_quiz_attempt_history_page(uuid,uuid,timestamptz,uuid)
 TO venture_gateway;
COMMENT ON FUNCTION venture_cmd.student_quiz_attempt_history_page(uuid,uuid,timestamptz,uuid)
 IS 'venture synthetic private paged student quiz attempt history 20270115000000';

RESET ROLE;
REVOKE CREATE ON SCHEMA venture_cmd FROM venture_attempt_starter;
GRANT venture_attempt_starter TO CURRENT_USER WITH INHERIT FALSE,SET FALSE;
COMMIT;
