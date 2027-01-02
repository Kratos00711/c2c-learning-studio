BEGIN;
SET LOCAL search_path=pg_catalog,pg_temp;

GRANT venture_lab_student TO CURRENT_USER WITH INHERIT FALSE,SET TRUE;
GRANT CREATE ON SCHEMA venture_cmd TO venture_lab_student;
SET LOCAL ROLE venture_lab_student;

CREATE OR REPLACE FUNCTION venture_cmd.student_dashboard_lesson_page(p_subject uuid,p_org uuid,p_after_course uuid,p_after_lesson uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE result jsonb; first_unfinished jsonb;
BEGIN
 IF (p_after_course IS NULL)<>(p_after_lesson IS NULL) THEN RAISE EXCEPTION 'invalid lesson cursor' USING ERRCODE='22023'; END IF;
 IF p_after_course IS NULL THEN
  SELECT jsonb_build_object('courseId',v.v_course,'courseTitle',v.v_course_title,'lessonId',v.v_lesson,'title',v.v_title)
   INTO first_unfinished
   FROM venture_cmd.visible_lesson_revisions(p_subject,p_org,NULL) v
   WHERE NOT v.v_completed ORDER BY v.v_course,v.v_lesson LIMIT 1;
 END IF;
 WITH bounded AS MATERIALIZED(
  SELECT v.* FROM venture_cmd.visible_lesson_revisions(p_subject,p_org,NULL) v
  WHERE p_after_course IS NULL OR (v.v_course,v.v_lesson)>(p_after_course,p_after_lesson)
  ORDER BY v.v_course,v.v_lesson LIMIT 26
 ),page AS(SELECT *,row_number() OVER(ORDER BY v_course,v_lesson) AS position FROM bounded)
 SELECT jsonb_build_object(
  'lessons',coalesce(jsonb_agg(jsonb_build_object('lessonId',v_lesson,'courseId',v_course,'courseTitle',v_course_title,'title',v_title,'completed',v_completed) ORDER BY position) FILTER(WHERE position<=25),'[]'::jsonb),
  'nextAfter',CASE WHEN count(*)>25 THEN (SELECT jsonb_build_object('courseId',v_course,'lessonId',v_lesson) FROM page WHERE position=25) ELSE NULL END,
  'nextUnfinished',first_unfinished
 ) INTO result FROM page;
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION venture_cmd.student_dashboard_lesson_page(uuid,uuid,uuid,uuid) FROM PUBLIC,anon,authenticated,venture_worker;
GRANT EXECUTE ON FUNCTION venture_cmd.student_dashboard_lesson_page(uuid,uuid,uuid,uuid) TO venture_gateway;
COMMENT ON FUNCTION venture_cmd.student_dashboard_lesson_page(uuid,uuid,uuid,uuid) IS 'venture synthetic student dashboard next unfinished lesson 20270104000000';

RESET ROLE;
REVOKE CREATE ON SCHEMA venture_cmd FROM venture_lab_student;
GRANT venture_lab_student TO CURRENT_USER WITH INHERIT FALSE,SET FALSE;
COMMIT;
