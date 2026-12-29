BEGIN;
SET LOCAL search_path=pg_catalog,pg_temp;
GRANT venture_lab_student TO CURRENT_USER WITH INHERIT FALSE,SET TRUE;
GRANT CREATE ON SCHEMA venture_cmd TO venture_lab_student;
SET LOCAL ROLE venture_lab_student;
CREATE FUNCTION venture_cmd.student_course_progress_page(p_subject uuid,p_org uuid,p_after uuid,p_query text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid; result jsonb;
BEGIN
 IF p_query IS NULL OR char_length(p_query)>120 THEN RAISE EXCEPTION 'invalid course search' USING ERRCODE='22023'; END IF;
 SELECT person_id INTO actor FROM venture_data.people WHERE auth_subject=p_subject;
 IF actor IS NULL THEN RAISE EXCEPTION 'not permitted' USING ERRCODE='42501'; END IF;
 PERFORM 1 FROM venture_data.organizations WHERE org_id=p_org FOR SHARE;
 PERFORM 1 FROM venture_data.people WHERE person_id=actor FOR SHARE;
 IF NOT EXISTS(SELECT FROM venture_data.people p JOIN venture_data.enrollments e USING(person_id) JOIN venture_data.organizations o USING(org_id)
  WHERE p.person_id=actor AND p.active AND p.eligible_until>clock_timestamp() AND e.org_id=p_org AND e.active AND o.active)
 THEN RAISE EXCEPTION 'not permitted' USING ERRCODE='42501'; END IF;
 WITH bounded AS MATERIALIZED(
  SELECT c.course_id,c.title FROM venture_data.enrollments e JOIN venture_data.courses c USING(org_id,course_id)
  WHERE e.org_id=p_org AND e.person_id=actor AND e.active AND (p_after IS NULL OR c.course_id>p_after)
   AND position(lower(btrim(p_query)) IN lower(coalesce(c.title,'Untitled course')||' '||c.course_id::text))>0
  ORDER BY c.course_id LIMIT 26 FOR SHARE OF e
 ),page AS(SELECT *,row_number() OVER(ORDER BY course_id) AS position FROM bounded)
 SELECT jsonb_build_object('courses',coalesce(jsonb_agg(jsonb_build_object('courseId',page.course_id,'courseTitle',page.title,
  'lessonCount',summary.lesson_count,'completedCount',summary.completed_count) ORDER BY page.position) FILTER(WHERE page.position<=25),'[]'::jsonb),
  'nextAfter',max(page.course_id::text) FILTER(WHERE page.position=25 AND (SELECT count(*) FROM page)>25)) INTO result
 FROM page CROSS JOIN LATERAL(SELECT count(*) AS lesson_count,count(*) FILTER(WHERE v.v_completed) AS completed_count
  FROM venture_cmd.visible_lesson_revisions(p_subject,p_org,page.course_id) v) summary;
 IF NOT EXISTS(SELECT FROM venture_data.people p JOIN venture_data.organizations o ON o.org_id=p_org
  WHERE p.person_id=actor AND p.active AND p.eligible_until>clock_timestamp() AND o.active)
 THEN RAISE EXCEPTION 'not permitted' USING ERRCODE='42501'; END IF;
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION venture_cmd.student_course_progress_page(uuid,uuid,uuid,text) FROM PUBLIC,anon,authenticated,venture_worker;
GRANT EXECUTE ON FUNCTION venture_cmd.student_course_progress_page(uuid,uuid,uuid,text) TO venture_gateway;
COMMENT ON FUNCTION venture_cmd.student_course_progress_page(uuid,uuid,uuid,text) IS 'venture synthetic student course pages 20261229010000';
RESET ROLE;
REVOKE CREATE ON SCHEMA venture_cmd FROM venture_lab_student;
GRANT venture_lab_student TO CURRENT_USER WITH INHERIT FALSE,SET FALSE;
COMMIT;
