BEGIN;
SET LOCAL search_path=pg_catalog,pg_temp;

GRANT venture_lab_student TO CURRENT_USER WITH INHERIT FALSE,SET TRUE;
GRANT CREATE ON SCHEMA venture_cmd TO venture_lab_student;
SET LOCAL ROLE venture_lab_student;

CREATE FUNCTION venture_cmd.student_dashboard_lesson_page(p_subject uuid,p_org uuid,p_after_course uuid,p_after_lesson uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE result jsonb;
BEGIN
 IF (p_after_course IS NULL)<>(p_after_lesson IS NULL) THEN RAISE EXCEPTION 'invalid lesson cursor' USING ERRCODE='22023'; END IF;
 WITH bounded AS MATERIALIZED(
  SELECT v.* FROM venture_cmd.visible_lesson_revisions(p_subject,p_org,NULL) v
  WHERE p_after_course IS NULL OR (v.v_course,v.v_lesson)>(p_after_course,p_after_lesson)
  ORDER BY v.v_course,v.v_lesson LIMIT 26
 ),page AS(SELECT *,row_number() OVER(ORDER BY v_course,v_lesson) AS position FROM bounded)
 SELECT jsonb_build_object(
  'lessons',coalesce(jsonb_agg(jsonb_build_object('lessonId',v_lesson,'courseId',v_course,'courseTitle',v_course_title,'title',v_title,'completed',v_completed) ORDER BY position) FILTER(WHERE position<=25),'[]'::jsonb),
  'nextAfter',CASE WHEN count(*)>25 THEN (SELECT jsonb_build_object('courseId',v_course,'lessonId',v_lesson) FROM page WHERE position=25) ELSE NULL END
 ) INTO result FROM page;
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION venture_cmd.student_dashboard_lesson_page(uuid,uuid,uuid,uuid) FROM PUBLIC,anon,authenticated,venture_worker;
GRANT EXECUTE ON FUNCTION venture_cmd.student_dashboard_lesson_page(uuid,uuid,uuid,uuid) TO venture_gateway;
COMMENT ON FUNCTION venture_cmd.student_dashboard_lesson_page(uuid,uuid,uuid,uuid) IS 'venture synthetic student dashboard lesson page 20270101020000';

CREATE FUNCTION venture_cmd.student_lab_page(p_subject uuid,p_org uuid,p_after uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE result jsonb;
BEGIN
 WITH bounded AS MATERIALIZED(
  SELECT l.lab_id,l.title,l.instructions,c.title AS course_title,s.submission_id,
   coalesce(revision.lab_id,l.lab_id) AS root_lab_id,coalesce(revision.version,1) AS edition
  FROM venture_data.people p JOIN venture_data.enrollments e USING(person_id)
  JOIN venture_data.organizations o USING(org_id) JOIN venture_data.courses c USING(org_id,course_id)
  JOIN venture_data.text_labs l USING(org_id,course_id)
  LEFT JOIN venture_data.text_lab_submissions s ON (s.org_id,s.lab_id,s.person_id)=(l.org_id,l.lab_id,p.person_id)
  LEFT JOIN venture_data.lab_published_revisions revision ON revision.org_id=l.org_id AND revision.edition_lab_id=l.lab_id
  WHERE p.auth_subject=p_subject AND p.active AND p.eligible_until>clock_timestamp()
   AND e.org_id=p_org AND e.active AND o.active AND (p_after IS NULL OR l.lab_id>p_after)
  ORDER BY l.lab_id LIMIT 26
 ),page AS(SELECT *,row_number() OVER(ORDER BY lab_id) AS position FROM bounded)
 SELECT jsonb_build_object(
  'labs',coalesce(jsonb_agg(jsonb_build_object('labId',lab_id,'title',title,'instructions',instructions,'courseTitle',course_title,'submitted',submission_id IS NOT NULL,'rootLabId',root_lab_id,'edition',edition) ORDER BY position) FILTER(WHERE position<=25),'[]'::jsonb),
  'nextAfter',CASE WHEN count(*)>25 THEN (SELECT lab_id::text FROM page WHERE position=25) ELSE NULL END
 ) INTO result FROM page;
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION venture_cmd.student_lab_page(uuid,uuid,uuid) FROM PUBLIC,anon,authenticated,venture_worker;
GRANT EXECUTE ON FUNCTION venture_cmd.student_lab_page(uuid,uuid,uuid) TO venture_gateway;
COMMENT ON FUNCTION venture_cmd.student_lab_page(uuid,uuid,uuid) IS 'venture synthetic student lab page 20270101020000';

CREATE FUNCTION venture_cmd.student_lab_grade_page(p_subject uuid,p_org uuid,p_after uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE result jsonb;
BEGIN
 WITH bounded AS MATERIALIZED(
  SELECT l.lab_id,l.title,c.title AS course_title,r.version AS edition,review.score,review.feedback,released.released_at
  FROM venture_data.people p JOIN venture_data.enrollments e USING(person_id)
  JOIN venture_data.organizations o USING(org_id) JOIN venture_data.courses c USING(org_id,course_id)
  JOIN venture_data.text_labs l USING(org_id,course_id)
  JOIN venture_data.text_lab_submissions submission ON (submission.org_id,submission.course_id,submission.lab_id,submission.person_id)=(e.org_id,e.course_id,l.lab_id,p.person_id)
  JOIN venture_data.lab_grade_releases released ON released.org_id=submission.org_id AND released.submission_id=submission.submission_id
  JOIN venture_data.lab_reviews review ON review.org_id=submission.org_id AND review.submission_id=submission.submission_id
  LEFT JOIN venture_data.lab_published_revisions r ON r.org_id=l.org_id AND r.edition_lab_id=l.lab_id
  WHERE p.auth_subject=p_subject AND p.active AND p.eligible_until>clock_timestamp()
   AND e.org_id=p_org AND e.active AND o.active AND (p_after IS NULL OR l.lab_id>p_after)
  ORDER BY l.lab_id LIMIT 26
 ),page AS(SELECT *,row_number() OVER(ORDER BY lab_id) AS position FROM bounded)
 SELECT jsonb_build_object(
  'grades',coalesce(jsonb_agg(jsonb_build_object('labId',lab_id,'title',title,'courseTitle',course_title,'edition',coalesce(edition,1),'score',score,'feedback',feedback,'releasedAt',released_at) ORDER BY position) FILTER(WHERE position<=25),'[]'::jsonb),
  'nextAfter',CASE WHEN count(*)>25 THEN (SELECT lab_id::text FROM page WHERE position=25) ELSE NULL END
 ) INTO result FROM page;
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION venture_cmd.student_lab_grade_page(uuid,uuid,uuid) FROM PUBLIC,anon,authenticated,venture_worker;
GRANT EXECUTE ON FUNCTION venture_cmd.student_lab_grade_page(uuid,uuid,uuid) TO venture_gateway;
COMMENT ON FUNCTION venture_cmd.student_lab_grade_page(uuid,uuid,uuid) IS 'venture synthetic student lab grade page 20270101020000';

RESET ROLE;
REVOKE CREATE ON SCHEMA venture_cmd FROM venture_lab_student;
GRANT venture_lab_student TO CURRENT_USER WITH INHERIT FALSE,SET FALSE;

GRANT venture_attempt_starter TO CURRENT_USER WITH INHERIT FALSE,SET TRUE;
GRANT CREATE ON SCHEMA venture_cmd TO venture_attempt_starter;
SET LOCAL ROLE venture_attempt_starter;
CREATE FUNCTION venture_cmd.student_quiz_page(p_subject uuid,p_org uuid,p_after uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE result jsonb;
BEGIN
 WITH snapshot AS MATERIALIZED(SELECT clock_timestamp() AS now_at),bounded AS MATERIALIZED(
  SELECT q.quiz_id,sq.title,c.title AS course_title,a.attempt_id,a.deadline,a.submitted_at,snapshot.now_at,
   coalesce(revision.quiz_id,q.quiz_id) AS root_quiz_id,coalesce(revision.version,1) AS edition
  FROM venture_data.people p JOIN venture_data.enrollments e USING(person_id)
  JOIN venture_data.organizations o USING(org_id) JOIN venture_data.courses c USING(org_id,course_id)
  JOIN venture_data.quizzes q USING(org_id,course_id) JOIN venture_data.studio_quizzes sq USING(org_id,quiz_id)
  LEFT JOIN venture_data.attempts a ON (a.org_id,a.quiz_id,a.person_id)=(q.org_id,q.quiz_id,p.person_id) AND a.workflow_attempt
  LEFT JOIN venture_data.quiz_published_revisions revision ON revision.org_id=q.org_id AND revision.edition_quiz_id=q.quiz_id
  CROSS JOIN snapshot
  WHERE p.auth_subject=p_subject AND p.active AND p.eligible_until>snapshot.now_at
   AND e.org_id=p_org AND e.active AND o.active AND q.published AND (p_after IS NULL OR q.quiz_id>p_after)
  ORDER BY q.quiz_id LIMIT 26
 ),page AS(SELECT *,row_number() OVER(ORDER BY quiz_id) AS position FROM bounded)
 SELECT jsonb_build_object(
  'quizzes',coalesce(jsonb_agg(jsonb_build_object('quizId',quiz_id,'title',title,'courseTitle',course_title,
   'status',CASE WHEN submitted_at IS NOT NULL THEN 'submitted' WHEN attempt_id IS NULL THEN 'not_started' WHEN deadline<=now_at THEN 'closed' ELSE 'in_progress' END,
   'deadline',deadline,'submittedAt',submitted_at,'receipt',CASE WHEN submitted_at IS NOT NULL THEN attempt_id ELSE NULL END,
   'serverTime',now_at,'rootQuizId',root_quiz_id,'edition',edition) ORDER BY position) FILTER(WHERE position<=25),'[]'::jsonb),
  'nextAfter',CASE WHEN count(*)>25 THEN (SELECT quiz_id::text FROM page WHERE position=25) ELSE NULL END
 ) INTO result FROM page;
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION venture_cmd.student_quiz_page(uuid,uuid,uuid) FROM PUBLIC,anon,authenticated,venture_worker;
GRANT EXECUTE ON FUNCTION venture_cmd.student_quiz_page(uuid,uuid,uuid) TO venture_gateway;
COMMENT ON FUNCTION venture_cmd.student_quiz_page(uuid,uuid,uuid) IS 'venture synthetic student quiz page 20270101020000';
RESET ROLE;
REVOKE CREATE ON SCHEMA venture_cmd FROM venture_attempt_starter;
GRANT venture_attempt_starter TO CURRENT_USER WITH INHERIT FALSE,SET FALSE;
COMMIT;
