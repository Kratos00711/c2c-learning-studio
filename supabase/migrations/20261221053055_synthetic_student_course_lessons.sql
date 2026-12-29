BEGIN;
SET LOCAL search_path=pg_catalog,pg_temp;
GRANT venture_lab_student TO CURRENT_USER WITH INHERIT FALSE, SET TRUE;
GRANT CREATE ON SCHEMA venture_cmd TO venture_lab_student;
SET LOCAL ROLE venture_lab_student;

-- The course id is selected by the learner but is not an authorization claim.
-- Membership, eligibility and enrollment are rechecked for every request.
CREATE FUNCTION venture_cmd.student_course_lessons(p_subject uuid,p_org uuid,p_course uuid) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
 SELECT coalesce(jsonb_agg(item.value ORDER BY item.created_at,item.lesson_id),'[]'::jsonb) FROM (
  SELECT l.created_at,l.lesson_id,
   jsonb_build_object('lessonId',l.lesson_id,'title',l.title,'content',l.content,
                      'completed',progress.person_id IS NOT NULL) AS value
  FROM venture_data.people p JOIN venture_data.enrollments e USING(person_id)
  JOIN venture_data.organizations o USING(org_id)
  JOIN venture_data.course_lessons l USING(org_id,course_id)
  LEFT JOIN venture_data.lesson_progress progress
   ON (progress.org_id,progress.lesson_id,progress.person_id)=(l.org_id,l.lesson_id,p.person_id)
  WHERE p.auth_subject=p_subject AND p.active AND p.eligible_until>clock_timestamp()
   AND e.org_id=p_org AND e.course_id=p_course AND e.active AND o.active
  ORDER BY l.created_at,l.lesson_id LIMIT 100
 ) item
$$;
REVOKE ALL ON FUNCTION venture_cmd.student_course_lessons(uuid,uuid,uuid) FROM PUBLIC,anon,authenticated,venture_worker;
GRANT EXECUTE ON FUNCTION venture_cmd.student_course_lessons(uuid,uuid,uuid) TO venture_gateway;
COMMENT ON FUNCTION venture_cmd.student_course_lessons(uuid,uuid,uuid) IS 'venture synthetic student course lessons 20261221053055';
RESET ROLE;
REVOKE CREATE ON SCHEMA venture_cmd FROM venture_lab_student;
GRANT venture_lab_student TO CURRENT_USER WITH INHERIT FALSE, SET FALSE;
COMMIT;
