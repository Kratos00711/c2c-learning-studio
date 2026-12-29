BEGIN;
SET LOCAL search_path=pg_catalog,pg_temp;
GRANT venture_lab_student TO CURRENT_USER WITH INHERIT FALSE, SET TRUE;
GRANT CREATE ON SCHEMA venture_cmd TO venture_lab_student;
SET LOCAL ROLE venture_lab_student;
CREATE FUNCTION venture_cmd.student_course_progress(p_subject uuid,p_org uuid) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
 SELECT coalesce(jsonb_agg(to_jsonb(item)), '[]'::jsonb) FROM (
  SELECT c.course_id AS "courseId", c.title AS "courseTitle",
   (SELECT count(*) FROM venture_data.course_lessons l WHERE (l.org_id,l.course_id)=(c.org_id,c.course_id)) AS "lessonCount",
   (SELECT count(*) FROM venture_data.lesson_progress progress WHERE (progress.org_id,progress.course_id,progress.person_id)=(c.org_id,c.course_id,p.person_id)) AS "completedCount"
  FROM venture_data.people p JOIN venture_data.enrollments e USING(person_id)
  JOIN venture_data.organizations o USING(org_id) JOIN venture_data.courses c USING(org_id,course_id)
  WHERE p.auth_subject=p_subject AND p.active AND p.eligible_until>statement_timestamp()
   AND e.org_id=p_org AND e.active AND o.active
  ORDER BY c.title NULLS LAST,c.course_id LIMIT 100
 ) item
$$;
REVOKE ALL ON FUNCTION venture_cmd.student_course_progress(uuid,uuid) FROM PUBLIC,anon,authenticated,venture_worker;
GRANT EXECUTE ON FUNCTION venture_cmd.student_course_progress(uuid,uuid) TO venture_gateway;
COMMENT ON FUNCTION venture_cmd.student_course_progress(uuid,uuid) IS 'venture synthetic course progress 20261217174423';
RESET ROLE;
REVOKE CREATE ON SCHEMA venture_cmd FROM venture_lab_student;
GRANT venture_lab_student TO CURRENT_USER WITH INHERIT FALSE, SET FALSE;
COMMIT;
