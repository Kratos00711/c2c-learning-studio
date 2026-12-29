BEGIN;
SET LOCAL search_path=pg_catalog,pg_temp;
ALTER TABLE venture_data.course_lessons ADD COLUMN outline_position integer CHECK (outline_position BETWEEN 1 AND 100);
GRANT UPDATE(outline_position) ON venture_data.course_lessons TO venture_author;
CREATE POLICY author_order_lessons ON venture_data.course_lessons FOR UPDATE TO venture_author USING(true) WITH CHECK(true);
GRANT venture_author,venture_lab_student TO CURRENT_USER WITH INHERIT FALSE, SET TRUE;
GRANT CREATE ON SCHEMA venture_cmd TO venture_author,venture_lab_student;
SET LOCAL ROLE venture_author;

CREATE OR REPLACE FUNCTION venture_cmd.studio_lessons(p_subject uuid,p_org uuid,p_course uuid) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
 SELECT coalesce(jsonb_agg(item.value ORDER BY item.outline_position NULLS LAST,item.created_at,item.lesson_id),'[]'::jsonb) FROM (
  SELECT l.outline_position,l.created_at,l.lesson_id,jsonb_build_object('lessonId',l.lesson_id,'title',l.title,'content',l.content) AS value
  FROM venture_data.course_lessons l JOIN venture_data.course_staff staff USING(org_id,course_id)
  WHERE l.org_id=p_org AND l.course_id=p_course AND staff.person_id=venture_cmd.studio_author(p_subject,p_org)
  ORDER BY l.outline_position NULLS LAST,l.created_at,l.lesson_id LIMIT 100
 ) item
$$;

CREATE FUNCTION venture_cmd.swap_course_lessons(p_subject uuid,p_org uuid,p_course uuid,p_earlier uuid,p_later uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE ids uuid[]; earlier_position int; later_position int;
BEGIN
 IF p_earlier IS NULL OR p_later IS NULL OR p_earlier=p_later THEN RAISE EXCEPTION 'invalid lesson pair' USING ERRCODE='22023'; END IF;
 IF venture_cmd.lock_lesson_revision_author(p_subject,p_org,p_earlier) IS NULL OR NOT EXISTS (
  SELECT 1 FROM venture_data.course_lessons l WHERE (l.org_id,l.course_id,l.lesson_id)=(p_org,p_course,p_earlier)
 ) THEN RAISE EXCEPTION 'not permitted' USING ERRCODE='42501'; END IF;

 -- Serialize edits to a single outline and reject a pair from a stale view.
 PERFORM pg_advisory_xact_lock(hashtextextended('lesson-order:'||p_org::text||':'||p_course::text,0));
 ids := ARRAY(SELECT l.lesson_id FROM venture_data.course_lessons l
  WHERE l.org_id=p_org AND l.course_id=p_course ORDER BY l.outline_position NULLS LAST,l.created_at,l.lesson_id LIMIT 100);
 earlier_position := array_position(ids,p_earlier);
 later_position := array_position(ids,p_later);
 IF earlier_position IS NULL OR later_position IS DISTINCT FROM earlier_position+1 THEN
  RAISE EXCEPTION 'lesson order changed' USING ERRCODE='55000';
 END IF;
 UPDATE venture_data.course_lessons l SET outline_position=next.position
 FROM (SELECT lesson_id,(CASE WHEN lesson_id=p_earlier THEN later_position WHEN lesson_id=p_later THEN earlier_position ELSE ord END)::int AS position
       FROM unnest(ids) WITH ORDINALITY AS item(lesson_id,ord)) next
 WHERE l.org_id=p_org AND l.course_id=p_course AND l.lesson_id=next.lesson_id
  AND l.outline_position IS DISTINCT FROM next.position;
 RETURN venture_cmd.studio_lessons(p_subject,p_org,p_course);
END $$;
REVOKE ALL ON FUNCTION venture_cmd.swap_course_lessons(uuid,uuid,uuid,uuid,uuid) FROM PUBLIC,anon,authenticated,venture_worker;
GRANT EXECUTE ON FUNCTION venture_cmd.swap_course_lessons(uuid,uuid,uuid,uuid,uuid) TO venture_gateway;
COMMENT ON FUNCTION venture_cmd.swap_course_lessons(uuid,uuid,uuid,uuid,uuid) IS 'venture synthetic course lesson order 20261226194806';
RESET ROLE;
SET LOCAL ROLE venture_lab_student;

CREATE OR REPLACE FUNCTION venture_cmd.student_course_lessons(p_subject uuid,p_org uuid,p_course uuid) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
 SELECT coalesce(jsonb_agg(item.value ORDER BY item.outline_position NULLS LAST,item.created_at,item.lesson_id),'[]'::jsonb) FROM (
  SELECT l.outline_position,l.created_at,l.lesson_id,
   jsonb_build_object('lessonId',l.lesson_id,'title',l.title,'content',l.content,'completed',progress.person_id IS NOT NULL) AS value
  FROM venture_data.people p JOIN venture_data.enrollments e USING(person_id)
  JOIN venture_data.organizations o USING(org_id) JOIN venture_data.course_lessons l USING(org_id,course_id)
  LEFT JOIN venture_data.lesson_progress progress
   ON (progress.org_id,progress.lesson_id,progress.person_id)=(l.org_id,l.lesson_id,p.person_id)
  WHERE p.auth_subject=p_subject AND p.active AND p.eligible_until>clock_timestamp()
   AND e.org_id=p_org AND e.course_id=p_course AND e.active AND o.active
  ORDER BY l.outline_position NULLS LAST,l.created_at,l.lesson_id LIMIT 100
 ) item
$$;
CREATE OR REPLACE FUNCTION venture_cmd.student_course_lessons_v2(p_subject uuid,p_org uuid,p_course uuid) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
 SELECT coalesce(jsonb_agg(item.value ORDER BY item.outline_position NULLS LAST,item.v_created,item.v_lesson),'[]'::jsonb) FROM (
  SELECT l.outline_position,v.v_created,v.v_lesson,jsonb_build_object('lessonId',v.v_lesson,'title',v.v_title,'content',v.v_content,'version',v.v_version,'completed',v.v_completed) AS value
  FROM venture_cmd.visible_lesson_revisions(p_subject,p_org,p_course) v
  JOIN venture_data.course_lessons l ON (l.org_id,l.course_id,l.lesson_id)=(p_org,v.v_course,v.v_lesson)
  WHERE p_course IS NOT NULL ORDER BY l.outline_position NULLS LAST,v.v_created,v.v_lesson LIMIT 100
 ) item
$$;
CREATE OR REPLACE FUNCTION venture_cmd.student_lessons_v2(p_subject uuid,p_org uuid) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
 SELECT coalesce(jsonb_agg(item.value ORDER BY item.v_course_title,item.v_course,item.outline_position NULLS LAST,item.v_created,item.v_lesson),'[]'::jsonb) FROM (
  SELECT v.v_course_title,v.v_course,l.outline_position,v.v_created,v.v_lesson,jsonb_build_object('lessonId',v.v_lesson,'courseId',v.v_course,'courseTitle',v.v_course_title,
   'title',v.v_title,'content',v.v_content,'version',v.v_version,'completed',v.v_completed) AS value
  FROM venture_cmd.visible_lesson_revisions(p_subject,p_org,NULL) v
  JOIN venture_data.course_lessons l ON (l.org_id,l.course_id,l.lesson_id)=(p_org,v.v_course,v.v_lesson)
  ORDER BY v.v_course_title,v.v_course,l.outline_position NULLS LAST,v.v_created,v.v_lesson LIMIT 100
 ) item
$$;
CREATE OR REPLACE FUNCTION venture_cmd.enrolled_lessons(p_subject uuid,p_org uuid) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
 SELECT coalesce(jsonb_agg(item.value ORDER BY item.course_title,item.course_id,item.outline_position NULLS LAST,item.created_at,item.lesson_id),'[]'::jsonb) FROM (
  SELECT c.title AS course_title,c.course_id,l.outline_position,l.created_at,l.lesson_id,
   jsonb_build_object('lessonId',l.lesson_id,'title',l.title,'content',l.content,'courseTitle',c.title,'completed',progress.person_id IS NOT NULL) AS value
  FROM venture_data.people p JOIN venture_data.enrollments e USING(person_id)
  JOIN venture_data.organizations o USING(org_id) JOIN venture_data.courses c USING(org_id,course_id)
  JOIN venture_data.course_lessons l USING(org_id,course_id)
  LEFT JOIN venture_data.lesson_progress progress ON (progress.org_id,progress.lesson_id,progress.person_id)=(l.org_id,l.lesson_id,p.person_id)
  WHERE p.auth_subject=p_subject AND p.active AND p.eligible_until>clock_timestamp() AND e.org_id=p_org AND e.active AND o.active
  ORDER BY c.title,c.course_id,l.outline_position NULLS LAST,l.created_at,l.lesson_id LIMIT 100
 ) item
$$;
RESET ROLE;
REVOKE CREATE ON SCHEMA venture_cmd FROM venture_author,venture_lab_student;
GRANT venture_author,venture_lab_student TO CURRENT_USER WITH INHERIT FALSE, SET FALSE;
COMMIT;
