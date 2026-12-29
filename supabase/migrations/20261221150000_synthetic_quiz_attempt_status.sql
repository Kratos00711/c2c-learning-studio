BEGIN;
SET LOCAL search_path=pg_catalog,pg_temp;
GRANT venture_attempt_starter TO CURRENT_USER WITH INHERIT FALSE, SET TRUE;
GRANT CREATE ON SCHEMA venture_cmd TO venture_attempt_starter;
SET LOCAL ROLE venture_attempt_starter;

-- Metadata only: no option, answer, score or other learner data is selected.
CREATE FUNCTION venture_cmd.student_quiz_attempt_status(p_subject uuid,p_org uuid) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
 WITH snapshot AS MATERIALIZED (SELECT clock_timestamp() AS now_at)
 SELECT coalesce(jsonb_agg(item.value ORDER BY item.course_title NULLS LAST,item.quiz_title,item.quiz_id),'[]'::jsonb)
 FROM (
  SELECT c.title AS course_title,sq.title AS quiz_title,q.quiz_id,
   jsonb_build_object('quizId',q.quiz_id,'title',sq.title,'courseTitle',c.title,
    'status',CASE WHEN a.submitted_at IS NOT NULL THEN 'submitted' WHEN a.attempt_id IS NULL THEN 'not_started'
      WHEN a.deadline<=snapshot.now_at THEN 'closed' ELSE 'in_progress' END,
    'deadline',a.deadline,'submittedAt',a.submitted_at,
    'receipt',CASE WHEN a.submitted_at IS NOT NULL THEN a.attempt_id ELSE NULL END,
    'serverTime',snapshot.now_at) AS value
  FROM venture_data.people p JOIN venture_data.enrollments e USING(person_id)
  JOIN venture_data.organizations o USING(org_id) JOIN venture_data.courses c USING(org_id,course_id)
  JOIN venture_data.quizzes q USING(org_id,course_id) JOIN venture_data.studio_quizzes sq USING(org_id,quiz_id)
  CROSS JOIN snapshot
  LEFT JOIN venture_data.attempts a ON (a.org_id,a.quiz_id,a.person_id)=(q.org_id,q.quiz_id,p.person_id) AND a.workflow_attempt
  WHERE p.auth_subject=p_subject AND p.active AND p.eligible_until>clock_timestamp()
   AND e.org_id=p_org AND e.active AND o.active AND q.published
  ORDER BY c.title NULLS LAST,sq.title,q.quiz_id LIMIT 100
 ) item
$$;
-- Preserve the existing one-attempt operation and attach server time for the UI.
CREATE FUNCTION venture_cmd.start_studio_quiz_v2(p_subject uuid,p_org uuid,p_quiz uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE attempt jsonb;
BEGIN
 attempt := venture_cmd.start_studio_quiz(p_subject,p_org,p_quiz);
 RETURN attempt || jsonb_build_object('serverTime',clock_timestamp());
END $$;
REVOKE ALL ON FUNCTION venture_cmd.student_quiz_attempt_status(uuid,uuid),venture_cmd.start_studio_quiz_v2(uuid,uuid,uuid) FROM PUBLIC,anon,authenticated,venture_worker;
GRANT EXECUTE ON FUNCTION venture_cmd.student_quiz_attempt_status(uuid,uuid),venture_cmd.start_studio_quiz_v2(uuid,uuid,uuid) TO venture_gateway;
COMMENT ON FUNCTION venture_cmd.student_quiz_attempt_status(uuid,uuid) IS 'venture synthetic quiz attempt status 20261221150000';
RESET ROLE;
REVOKE CREATE ON SCHEMA venture_cmd FROM venture_attempt_starter;
GRANT venture_attempt_starter TO CURRENT_USER WITH INHERIT FALSE, SET FALSE;
COMMIT;
