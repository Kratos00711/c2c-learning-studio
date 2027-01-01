BEGIN;
SET LOCAL search_path=pg_catalog,pg_temp;
GRANT venture_author TO CURRENT_USER WITH INHERIT FALSE,SET TRUE;
GRANT CREATE ON SCHEMA venture_cmd TO venture_author;
ALTER TABLE venture_data.course_lessons DROP CONSTRAINT course_lessons_outline_position_check;
ALTER TABLE venture_data.course_lessons ADD CONSTRAINT course_lessons_outline_position_positive CHECK (outline_position IS NULL OR outline_position>0);
SET LOCAL ROLE venture_author;

CREATE FUNCTION venture_cmd.studio_lesson_page(
 p_subject uuid,p_org uuid,p_course uuid,p_after_unpositioned boolean,p_after_position integer,p_after_created_at timestamptz,p_after_lesson uuid
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid;
BEGIN
 IF (p_after_unpositioned IS NULL AND (p_after_position IS NOT NULL OR p_after_created_at IS NOT NULL OR p_after_lesson IS NOT NULL))
  OR (p_after_unpositioned IS NOT NULL AND (p_after_created_at IS NULL OR p_after_lesson IS NULL))
  OR (p_after_unpositioned IS NOT NULL AND p_after_unpositioned AND p_after_position IS NOT NULL)
  OR (p_after_unpositioned IS NOT NULL AND NOT p_after_unpositioned AND (p_after_position IS NULL OR p_after_position<=0))
 THEN RAISE EXCEPTION 'invalid lesson cursor' USING ERRCODE='22023'; END IF;
 actor:=venture_cmd.studio_author(p_subject,p_org);
 IF actor IS NULL OR NOT EXISTS(SELECT 1 FROM venture_data.course_staff WHERE org_id=p_org AND course_id=p_course AND person_id=actor)
 THEN RAISE EXCEPTION 'not permitted' USING ERRCODE='42501'; END IF;
 RETURN (
  WITH bounded AS MATERIALIZED(
   SELECT l.lesson_id,l.title,l.content,l.outline_position,l.created_at,
    (l.outline_position IS NULL) AS unpositioned
   FROM venture_data.course_lessons l
   WHERE l.org_id=p_org AND l.course_id=p_course
    AND (p_after_unpositioned IS NULL OR
     ((l.outline_position IS NULL),coalesce(l.outline_position,0),l.created_at,l.lesson_id)>
     (p_after_unpositioned,coalesce(p_after_position,0),p_after_created_at,p_after_lesson))
   ORDER BY l.outline_position IS NULL,coalesce(l.outline_position,0),l.created_at,l.lesson_id LIMIT 26
  ), numbered AS(
   SELECT *,row_number() OVER(ORDER BY unpositioned,coalesce(outline_position,0),created_at,lesson_id) AS item_position FROM bounded
  )
  SELECT jsonb_build_object(
   'lessons',coalesce(jsonb_agg(jsonb_build_object('lessonId',lesson_id,'title',title,'content',content) ORDER BY item_position) FILTER(WHERE item_position<=25),'[]'::jsonb),
   'nextAfter',CASE WHEN count(*)>25 THEN (SELECT jsonb_build_object('unpositioned',unpositioned,'outlinePosition',outline_position,
     'createdAt',to_char(created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),'lessonId',lesson_id) FROM numbered WHERE item_position=25) ELSE NULL END
  ) FROM numbered
 );
END
$$;

CREATE FUNCTION venture_cmd.swap_course_lesson_pair_v2(p_subject uuid,p_org uuid,p_course uuid,p_earlier uuid,p_later uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE earlier_position bigint; later_position bigint;
BEGIN
 IF p_earlier IS NULL OR p_later IS NULL OR p_earlier=p_later THEN RAISE EXCEPTION 'invalid lesson pair' USING ERRCODE='22023'; END IF;
 IF venture_cmd.lock_lesson_revision_author(p_subject,p_org,p_earlier) IS NULL OR NOT EXISTS(
  SELECT 1 FROM venture_data.course_lessons WHERE org_id=p_org AND course_id=p_course AND lesson_id=p_earlier
 ) THEN RAISE EXCEPTION 'not permitted' USING ERRCODE='42501'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('lesson-order:'||p_org::text||':'||p_course::text,0));
 WITH ranked AS(
  SELECT lesson_id,row_number() OVER(ORDER BY outline_position NULLS LAST,created_at,lesson_id) AS position
  FROM venture_data.course_lessons WHERE org_id=p_org AND course_id=p_course
 )
 SELECT max(position) FILTER(WHERE lesson_id=p_earlier),max(position) FILTER(WHERE lesson_id=p_later)
 INTO earlier_position,later_position FROM ranked;
 IF earlier_position IS NULL OR later_position IS DISTINCT FROM earlier_position+1 THEN
  RAISE EXCEPTION 'lesson order changed' USING ERRCODE='55000';
 END IF;
 WITH ranked AS(
  SELECT lesson_id,row_number() OVER(ORDER BY outline_position NULLS LAST,created_at,lesson_id) AS position
  FROM venture_data.course_lessons WHERE org_id=p_org AND course_id=p_course
 ), moved AS(
  SELECT lesson_id,(CASE WHEN lesson_id=p_earlier THEN later_position WHEN lesson_id=p_later THEN earlier_position ELSE position END)::integer AS position FROM ranked
 )
 UPDATE venture_data.course_lessons l SET outline_position=m.position FROM moved m
 WHERE l.org_id=p_org AND l.course_id=p_course AND l.lesson_id=m.lesson_id AND l.outline_position IS DISTINCT FROM m.position;
 RETURN venture_cmd.studio_lesson_page(p_subject,p_org,p_course,NULL,NULL,NULL,NULL);
END
$$;

REVOKE ALL ON FUNCTION venture_cmd.studio_lesson_page(uuid,uuid,uuid,boolean,integer,timestamptz,uuid),venture_cmd.swap_course_lesson_pair_v2(uuid,uuid,uuid,uuid,uuid)
 FROM PUBLIC,anon,authenticated,venture_worker;
GRANT EXECUTE ON FUNCTION venture_cmd.studio_lesson_page(uuid,uuid,uuid,boolean,integer,timestamptz,uuid),venture_cmd.swap_course_lesson_pair_v2(uuid,uuid,uuid,uuid,uuid) TO venture_gateway;
COMMENT ON FUNCTION venture_cmd.studio_lesson_page(uuid,uuid,uuid,boolean,integer,timestamptz,uuid) IS 'venture synthetic studio lesson cursor page 20270101080000';
COMMENT ON FUNCTION venture_cmd.swap_course_lesson_pair_v2(uuid,uuid,uuid,uuid,uuid) IS 'venture synthetic studio lesson ordering v2 20270101080000';
RESET ROLE;
REVOKE CREATE ON SCHEMA venture_cmd FROM venture_author;
GRANT venture_author TO CURRENT_USER WITH INHERIT FALSE,SET FALSE;
COMMIT;
