BEGIN;
SET LOCAL search_path=pg_catalog,pg_temp;
GRANT venture_author TO CURRENT_USER WITH INHERIT FALSE, SET TRUE;
GRANT CREATE ON SCHEMA venture_cmd TO venture_author;
SET LOCAL ROLE venture_author;

CREATE FUNCTION venture_cmd.lesson_revision_history_page(p_subject uuid,p_org uuid,p_lesson uuid,p_before_version int) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE max_version int; result jsonb;
BEGIN
 IF p_before_version < 1 THEN RAISE EXCEPTION 'invalid version cursor' USING ERRCODE='22023'; END IF;
 IF venture_cmd.lock_lesson_revision_author(p_subject,p_org,p_lesson) IS NULL THEN
  RAISE EXCEPTION 'not permitted' USING ERRCODE='42501';
 END IF;
 max_version := coalesce(p_before_version - 1,2147483647);

 -- Read at most one extra row to establish whether another page exists.
 WITH candidates AS (
  (SELECT r.version,r.title,r.content,r.published_at AS "publishedAt"
   FROM venture_data.lesson_published_revisions r
   WHERE r.org_id=p_org AND r.lesson_id=p_lesson AND r.version<=max_version
   ORDER BY r.version DESC LIMIT 21)
  UNION ALL
  SELECT 1,l.title,l.content,l.created_at FROM venture_data.course_lessons l
  WHERE l.org_id=p_org AND l.lesson_id=p_lesson AND max_version>=1
 ), page AS (
  SELECT v.*,row_number() OVER (ORDER BY version DESC) AS position
  FROM candidates v ORDER BY version DESC LIMIT 21
 )
 SELECT jsonb_build_object(
  'versions',coalesce(jsonb_agg(to_jsonb(page)-'position' ORDER BY version DESC) FILTER (WHERE position<=20),'[]'::jsonb),
  'nextBeforeVersion',CASE WHEN count(*)>20 THEN min(version) FILTER (WHERE position<=20) END
 ) INTO result FROM page;
 RETURN result;
END $$;

REVOKE ALL ON FUNCTION venture_cmd.lesson_revision_history_page(uuid,uuid,uuid,int) FROM PUBLIC,anon,authenticated,venture_worker;
GRANT EXECUTE ON FUNCTION venture_cmd.lesson_revision_history_page(uuid,uuid,uuid,int) TO venture_gateway;
COMMENT ON FUNCTION venture_cmd.lesson_revision_history_page(uuid,uuid,uuid,int) IS 'venture synthetic lesson history pagination 20261226193810';
RESET ROLE;
REVOKE CREATE ON SCHEMA venture_cmd FROM venture_author;
GRANT venture_author TO CURRENT_USER WITH INHERIT FALSE, SET FALSE;
COMMIT;
