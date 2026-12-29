BEGIN;
SET LOCAL search_path=pg_catalog,pg_temp;
GRANT venture_author TO CURRENT_USER WITH INHERIT FALSE, SET TRUE;
GRANT CREATE ON SCHEMA venture_cmd TO venture_author;
SET LOCAL ROLE venture_author;

-- Assigned authors may inspect published versions only; private drafts are excluded.
CREATE FUNCTION venture_cmd.lesson_revision_history(p_subject uuid,p_org uuid,p_lesson uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid; result jsonb;
BEGIN
 actor := venture_cmd.lock_lesson_revision_author(p_subject,p_org,p_lesson);
 IF actor IS NULL THEN RAISE EXCEPTION 'not permitted' USING ERRCODE='42501'; END IF;
 SELECT coalesce(jsonb_agg(item.value ORDER BY item.version DESC),'[]'::jsonb) INTO result
 FROM (
  SELECT v.version,jsonb_build_object('version',v.version,'title',v.title,'content',v.content,'publishedAt',v.published_at) AS value
  FROM (
   SELECT 1 AS version,l.title,l.content,l.created_at AS published_at FROM venture_data.course_lessons l
    WHERE l.org_id=p_org AND l.lesson_id=p_lesson
   UNION ALL
   SELECT r.version,r.title,r.content,r.published_at FROM venture_data.lesson_published_revisions r
    WHERE r.org_id=p_org AND r.lesson_id=p_lesson
  ) v ORDER BY v.version DESC LIMIT 100
 ) item;
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION venture_cmd.lesson_revision_history(uuid,uuid,uuid) FROM PUBLIC,anon,authenticated,venture_worker;
GRANT EXECUTE ON FUNCTION venture_cmd.lesson_revision_history(uuid,uuid,uuid) TO venture_gateway;
COMMENT ON FUNCTION venture_cmd.lesson_revision_history(uuid,uuid,uuid) IS 'venture synthetic lesson revision history 20261221120000';
RESET ROLE;
REVOKE CREATE ON SCHEMA venture_cmd FROM venture_author;
GRANT venture_author TO CURRENT_USER WITH INHERIT FALSE, SET FALSE;
COMMIT;
