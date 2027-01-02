BEGIN;
SET LOCAL search_path=pg_catalog,pg_temp;

GRANT venture_lab_student TO CURRENT_USER WITH INHERIT FALSE,SET TRUE;
GRANT CREATE ON SCHEMA venture_cmd TO venture_lab_student;
SET LOCAL ROLE venture_lab_student;

CREATE OR REPLACE FUNCTION venture_cmd.student_dashboard_lesson_page(p_subject uuid,p_org uuid,p_after_course uuid,p_after_lesson uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE result jsonb; first_unfinished jsonb; cursor_course_title text; cursor_unpositioned boolean; cursor_position integer; cursor_created timestamptz;
BEGIN
 IF (p_after_course IS NULL)<>(p_after_lesson IS NULL) THEN RAISE EXCEPTION 'invalid lesson cursor' USING ERRCODE='22023'; END IF;
 IF p_after_course IS NOT NULL THEN
  SELECT v.v_course_title,(l.outline_position IS NULL),coalesce(l.outline_position,0),v.v_created
   INTO cursor_course_title,cursor_unpositioned,cursor_position,cursor_created
   FROM venture_cmd.visible_lesson_revisions(p_subject,p_org,p_after_course) v
   JOIN venture_data.course_lessons l ON (l.org_id,l.course_id,l.lesson_id)=(p_org,v.v_course,v.v_lesson)
   WHERE v.v_lesson=p_after_lesson;
  IF NOT FOUND THEN RAISE EXCEPTION 'invalid lesson cursor' USING ERRCODE='22023'; END IF;
 ELSE
  SELECT jsonb_build_object('courseId',v.v_course,'courseTitle',v.v_course_title,'lessonId',v.v_lesson,'title',v.v_title)
   INTO first_unfinished
   FROM venture_cmd.visible_lesson_revisions(p_subject,p_org,NULL) v
   JOIN venture_data.course_lessons l ON (l.org_id,l.course_id,l.lesson_id)=(p_org,v.v_course,v.v_lesson)
   WHERE NOT v.v_completed
   ORDER BY v.v_course_title,v.v_course,l.outline_position NULLS LAST,v.v_created,v.v_lesson LIMIT 1;
 END IF;
 WITH bounded AS MATERIALIZED(
  SELECT v.* FROM venture_cmd.visible_lesson_revisions(p_subject,p_org,NULL) v
  JOIN venture_data.course_lessons l ON (l.org_id,l.course_id,l.lesson_id)=(p_org,v.v_course,v.v_lesson)
  WHERE p_after_course IS NULL OR
   (v.v_course_title,v.v_course,(l.outline_position IS NULL),coalesce(l.outline_position,0),v.v_created,v.v_lesson)>
   (cursor_course_title,p_after_course,cursor_unpositioned,cursor_position,cursor_created,p_after_lesson)
  ORDER BY v.v_course_title,v.v_course,l.outline_position NULLS LAST,v.v_created,v.v_lesson LIMIT 26
 ),page AS(
  SELECT *,row_number() OVER(ORDER BY v_course_title,v_course,outline_position NULLS LAST,v_created,v_lesson) AS position
  FROM bounded JOIN venture_data.course_lessons l ON (l.org_id,l.course_id,l.lesson_id)=(p_org,v_course,v_lesson)
 )
 SELECT jsonb_build_object(
  'lessons',coalesce(jsonb_agg(jsonb_build_object('lessonId',v_lesson,'courseId',v_course,'courseTitle',v_course_title,'title',v_title,'completed',v_completed) ORDER BY position) FILTER(WHERE position<=25),'[]'::jsonb),
  'nextAfter',CASE WHEN count(*)>25 THEN (SELECT jsonb_build_object('courseId',v_course,'lessonId',v_lesson) FROM page WHERE position=25) ELSE NULL END,
  'nextUnfinished',first_unfinished
 ) INTO result FROM page;
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION venture_cmd.student_dashboard_lesson_page(uuid,uuid,uuid,uuid) FROM PUBLIC,anon,authenticated,venture_worker;
GRANT EXECUTE ON FUNCTION venture_cmd.student_dashboard_lesson_page(uuid,uuid,uuid,uuid) TO venture_gateway;
COMMENT ON FUNCTION venture_cmd.student_dashboard_lesson_page(uuid,uuid,uuid,uuid) IS 'venture synthetic student dashboard authored outline order 20270104010000';

RESET ROLE;
REVOKE CREATE ON SCHEMA venture_cmd FROM venture_lab_student;
GRANT venture_lab_student TO CURRENT_USER WITH INHERIT FALSE,SET FALSE;
COMMIT;
