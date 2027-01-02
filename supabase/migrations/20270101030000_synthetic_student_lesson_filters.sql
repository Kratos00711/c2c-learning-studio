BEGIN;
SET LOCAL search_path=pg_catalog,pg_temp;
GRANT venture_lab_student TO CURRENT_USER WITH INHERIT FALSE,SET TRUE;
GRANT CREATE ON SCHEMA venture_cmd TO venture_lab_student;
SET LOCAL ROLE venture_lab_student;

CREATE FUNCTION venture_cmd.student_course_lesson_search_page(p_subject uuid,p_org uuid,p_course uuid,p_after uuid,p_focus uuid,p_query text,p_progress text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid; cursor_created timestamptz; result jsonb;
BEGIN
 IF p_after IS NOT NULL AND p_focus IS NOT NULL THEN RAISE EXCEPTION 'invalid lesson cursor' USING ERRCODE='22023'; END IF;
 IF p_query IS NULL OR length(p_query)>120 OR p_progress IS NULL OR p_progress NOT IN ('all','unfinished','complete') THEN
  RAISE EXCEPTION 'invalid lesson filter' USING ERRCODE='22023';
 END IF;
 SELECT person_id INTO actor FROM venture_data.people WHERE auth_subject=p_subject;
 IF actor IS NULL THEN RAISE EXCEPTION 'not permitted' USING ERRCODE='42501'; END IF;
 PERFORM 1 FROM venture_data.organizations WHERE org_id=p_org FOR SHARE;
 PERFORM 1 FROM venture_data.people WHERE person_id=actor FOR SHARE;
 PERFORM 1 FROM venture_data.enrollments WHERE org_id=p_org AND course_id=p_course AND person_id=actor FOR SHARE;
 IF NOT EXISTS(SELECT FROM venture_data.people p JOIN venture_data.enrollments e USING(person_id) JOIN venture_data.organizations o USING(org_id)
  WHERE p.person_id=actor AND p.active AND p.eligible_until>clock_timestamp() AND e.org_id=p_org AND e.course_id=p_course AND e.active AND o.active)
 THEN RAISE EXCEPTION 'not permitted' USING ERRCODE='42501'; END IF;
 IF p_after IS NOT NULL THEN
  SELECT created_at INTO cursor_created FROM venture_data.course_lessons WHERE org_id=p_org AND course_id=p_course AND lesson_id=p_after;
  IF NOT FOUND THEN RAISE EXCEPTION 'invalid lesson cursor' USING ERRCODE='22023'; END IF;
 END IF;
 WITH visible AS MATERIALIZED(
  SELECT v.* FROM venture_cmd.visible_lesson_revisions(p_subject,p_org,p_course) v
  WHERE (p_query='' OR strpos(lower(v.v_title),lower(p_query))>0)
   AND (p_progress='all' OR (p_progress='complete' AND v.v_completed) OR (p_progress='unfinished' AND NOT v.v_completed))
 ),bounded AS MATERIALIZED(
  SELECT v.*,jsonb_build_object('lessonId',v.v_lesson,'title',v.v_title,'content',v.v_content,'version',v.v_version,'completed',v.v_completed) AS item
  FROM visible v WHERE p_after IS NULL OR (v.v_created,v.v_lesson)>(cursor_created,p_after)
  ORDER BY v.v_created,v.v_lesson LIMIT 26
 ),page AS(SELECT *,row_number() OVER(ORDER BY v_created,v_lesson) AS position FROM bounded)
 SELECT jsonb_build_object('lessons',coalesce(jsonb_agg(item ORDER BY position) FILTER(WHERE position<=25),'[]'::jsonb),
  'nextAfter',max(v_lesson::text) FILTER(WHERE position=25 AND (SELECT count(*) FROM page)>25),
  'focusedLesson',(SELECT jsonb_build_object('lessonId',v.v_lesson,'title',v.v_title,'content',v.v_content,'version',v.v_version,'completed',v.v_completed)
   FROM venture_cmd.visible_lesson_revisions(p_subject,p_org,p_course) v WHERE v.v_lesson=p_focus)) INTO result FROM page;
 IF NOT EXISTS(SELECT FROM venture_data.people p JOIN venture_data.organizations o ON o.org_id=p_org
  WHERE p.person_id=actor AND p.active AND p.eligible_until>clock_timestamp() AND o.active)
 THEN RAISE EXCEPTION 'not permitted' USING ERRCODE='42501'; END IF;
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION venture_cmd.student_course_lesson_search_page(uuid,uuid,uuid,uuid,uuid,text,text) FROM PUBLIC,anon,authenticated,venture_worker;
GRANT EXECUTE ON FUNCTION venture_cmd.student_course_lesson_search_page(uuid,uuid,uuid,uuid,uuid,text,text) TO venture_gateway;
COMMENT ON FUNCTION venture_cmd.student_course_lesson_search_page(uuid,uuid,uuid,uuid,uuid,text,text) IS 'venture synthetic student lesson search page 20270101030000';

RESET ROLE;
REVOKE CREATE ON SCHEMA venture_cmd FROM venture_lab_student;
GRANT venture_lab_student TO CURRENT_USER WITH INHERIT FALSE,SET FALSE;
COMMIT;
