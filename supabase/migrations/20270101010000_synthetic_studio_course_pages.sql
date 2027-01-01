BEGIN;
SET LOCAL search_path=pg_catalog,pg_temp;
GRANT venture_author TO CURRENT_USER WITH INHERIT FALSE,SET TRUE;
GRANT CREATE ON SCHEMA venture_cmd TO venture_author;
SET LOCAL ROLE venture_author;

CREATE FUNCTION venture_cmd.studio_course_page(p_subject uuid,p_org uuid,p_after uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid;
BEGIN
 actor:=venture_cmd.studio_author(p_subject,p_org);
 IF actor IS NULL THEN RAISE EXCEPTION 'not permitted' USING ERRCODE='42501'; END IF;
 RETURN (
  WITH bounded AS MATERIALIZED(
   SELECT c.course_id,c.title FROM venture_data.courses c
   JOIN venture_data.course_staff s USING(org_id,course_id)
   WHERE c.org_id=p_org AND s.person_id=actor AND c.title IS NOT NULL
    AND (p_after IS NULL OR c.course_id>p_after)
   ORDER BY c.course_id LIMIT 26
  ), numbered AS (
   SELECT course_id,title,row_number() OVER(ORDER BY course_id) AS position FROM bounded
  )
  SELECT jsonb_build_object(
   'courses',coalesce(jsonb_agg(jsonb_build_object('courseId',course_id,'title',title) ORDER BY position) FILTER(WHERE position<=25),'[]'::jsonb),
   'nextAfter',CASE WHEN count(*)>25 THEN (SELECT course_id::text FROM numbered WHERE position=25) ELSE NULL END
  ) FROM numbered
 );
END
$$;
REVOKE ALL ON FUNCTION venture_cmd.studio_course_page(uuid,uuid,uuid) FROM PUBLIC,anon,authenticated,venture_worker;
GRANT EXECUTE ON FUNCTION venture_cmd.studio_course_page(uuid,uuid,uuid) TO venture_gateway;
COMMENT ON FUNCTION venture_cmd.studio_course_page(uuid,uuid,uuid) IS 'venture synthetic studio course page 20270101010000';

RESET ROLE;
REVOKE CREATE ON SCHEMA venture_cmd FROM venture_author;
GRANT venture_author TO CURRENT_USER WITH INHERIT FALSE,SET FALSE;
COMMIT;
