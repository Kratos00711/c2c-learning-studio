BEGIN;
SET LOCAL search_path=pg_catalog,pg_temp;
GRANT SELECT ON venture_data.course_lessons TO venture_author;
CREATE POLICY author_read_lessons ON venture_data.course_lessons FOR SELECT TO venture_author USING(true);
GRANT venture_author TO CURRENT_USER WITH INHERIT FALSE, SET TRUE;
GRANT CREATE ON SCHEMA venture_cmd TO venture_author;
SET LOCAL ROLE venture_author;
CREATE FUNCTION venture_cmd.studio_lessons(p_subject uuid,p_org uuid,p_course uuid) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
 SELECT coalesce(jsonb_agg(to_jsonb(item)),'[]'::jsonb) FROM (
  SELECT l.lesson_id AS "lessonId",l.title,l.content
  FROM venture_data.course_lessons l JOIN venture_data.course_staff staff USING(org_id,course_id)
  WHERE l.org_id=p_org AND l.course_id=p_course
   AND staff.person_id=venture_cmd.studio_author(p_subject,p_org)
  ORDER BY l.created_at,l.lesson_id LIMIT 100
 ) item
$$;
REVOKE ALL ON FUNCTION venture_cmd.studio_lessons(uuid,uuid,uuid) FROM PUBLIC,anon,authenticated,venture_worker;
GRANT EXECUTE ON FUNCTION venture_cmd.studio_lessons(uuid,uuid,uuid) TO venture_gateway;
COMMENT ON FUNCTION venture_cmd.studio_lessons(uuid,uuid,uuid) IS 'venture synthetic studio lessons 20261217184800';
RESET ROLE;
REVOKE CREATE ON SCHEMA venture_cmd FROM venture_author;
GRANT venture_author TO CURRENT_USER WITH INHERIT FALSE, SET FALSE;
COMMIT;
