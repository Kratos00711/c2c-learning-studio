BEGIN;
SET LOCAL search_path=pg_catalog,pg_temp;
GRANT SELECT(org_id,course_id,quiz_id,published) ON venture_data.quizzes TO venture_author;
GRANT SELECT(org_id,quiz_id,title) ON venture_data.studio_quizzes TO venture_author;
GRANT SELECT(org_id,course_id,lab_id,title,instructions) ON venture_data.text_labs TO venture_author;
CREATE POLICY author_read_quizzes ON venture_data.quizzes FOR SELECT TO venture_author USING(true);
CREATE POLICY author_read_studio_quizzes ON venture_data.studio_quizzes FOR SELECT TO venture_author USING(true);
CREATE POLICY author_read_text_labs ON venture_data.text_labs FOR SELECT TO venture_author USING(true);
GRANT venture_author TO CURRENT_USER WITH INHERIT FALSE, SET TRUE;
GRANT CREATE ON SCHEMA venture_cmd TO venture_author;
SET LOCAL ROLE venture_author;
CREATE FUNCTION venture_cmd.studio_quiz_catalog(p_subject uuid,p_org uuid,p_course uuid) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
 SELECT coalesce(jsonb_agg(to_jsonb(item)),'[]'::jsonb) FROM (
  SELECT q.quiz_id AS "quizId",sq.title,q.published
  FROM venture_data.quizzes q JOIN venture_data.studio_quizzes sq USING(org_id,quiz_id)
  JOIN venture_data.course_staff staff USING(org_id,course_id)
  WHERE q.org_id=p_org AND q.course_id=p_course AND staff.person_id=venture_cmd.studio_author(p_subject,p_org)
  ORDER BY sq.title,q.quiz_id LIMIT 100
 ) item
$$;
CREATE FUNCTION venture_cmd.studio_lab_catalog(p_subject uuid,p_org uuid,p_course uuid) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
 SELECT coalesce(jsonb_agg(to_jsonb(item)),'[]'::jsonb) FROM (
  SELECT l.lab_id AS "labId",l.title,l.instructions
  FROM venture_data.text_labs l JOIN venture_data.course_staff staff USING(org_id,course_id)
  WHERE l.org_id=p_org AND l.course_id=p_course AND staff.person_id=venture_cmd.studio_author(p_subject,p_org)
  ORDER BY l.title,l.lab_id LIMIT 100
 ) item
$$;
REVOKE ALL ON FUNCTION venture_cmd.studio_quiz_catalog(uuid,uuid,uuid),venture_cmd.studio_lab_catalog(uuid,uuid,uuid) FROM PUBLIC,anon,authenticated,venture_worker;
GRANT EXECUTE ON FUNCTION venture_cmd.studio_quiz_catalog(uuid,uuid,uuid),venture_cmd.studio_lab_catalog(uuid,uuid,uuid) TO venture_gateway;
COMMENT ON FUNCTION venture_cmd.studio_quiz_catalog(uuid,uuid,uuid) IS 'venture synthetic studio assessments 20261217190529';
RESET ROLE;
REVOKE CREATE ON SCHEMA venture_cmd FROM venture_author;
GRANT venture_author TO CURRENT_USER WITH INHERIT FALSE, SET FALSE;
COMMIT;
