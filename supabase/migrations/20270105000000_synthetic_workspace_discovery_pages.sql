BEGIN;
SET LOCAL search_path=pg_catalog,pg_temp;

GRANT venture_access_reader TO CURRENT_USER WITH INHERIT FALSE,SET TRUE;
GRANT USAGE,CREATE ON SCHEMA venture_cmd TO venture_access_reader;
SET LOCAL ROLE venture_access_reader;

CREATE FUNCTION venture_cmd.list_workspaces_page(p_subject uuid,p_workspace text,p_after uuid) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
 WITH actor AS MATERIALIZED (
  SELECT p.person_id FROM venture_data.people p
  WHERE p.auth_subject=p_subject AND p.active AND p.eligible_until>statement_timestamp()
 ), bounded AS MATERIALIZED (
  SELECT o.org_id
  FROM venture_data.organizations o CROSS JOIN actor a
  WHERE o.active AND (p_after IS NULL OR o.org_id>p_after)
   AND CASE p_workspace
    WHEN 'student' THEN EXISTS(SELECT FROM venture_data.enrollments e
      WHERE e.org_id=o.org_id AND e.person_id=a.person_id AND e.active)
    WHEN 'organisation' THEN EXISTS(SELECT FROM venture_data.org_members m
      WHERE m.org_id=o.org_id AND m.person_id=a.person_id AND m.active)
    ELSE false END
  ORDER BY o.org_id LIMIT 26
 ), numbered AS (
  SELECT org_id,row_number() OVER(ORDER BY org_id) AS position FROM bounded
 )
 SELECT jsonb_build_object(
  'workspaces',coalesce(jsonb_agg(jsonb_build_object('organisationId',org_id) ORDER BY position)
    FILTER(WHERE position<=25),'[]'::jsonb),
  'nextAfter',CASE WHEN count(*)>25 THEN (SELECT org_id::text FROM numbered WHERE position=25) ELSE NULL END
 )
 FROM numbered
$$;

REVOKE ALL ON FUNCTION venture_cmd.list_workspaces_page(uuid,text,uuid) FROM PUBLIC,anon,authenticated,venture_worker;
GRANT EXECUTE ON FUNCTION venture_cmd.list_workspaces_page(uuid,text,uuid) TO venture_gateway;
COMMENT ON FUNCTION venture_cmd.list_workspaces_page(uuid,text,uuid) IS 'venture synthetic paged workspace discovery 20270105000000';
RESET ROLE;
REVOKE CREATE ON SCHEMA venture_cmd FROM venture_access_reader;
GRANT venture_access_reader TO CURRENT_USER WITH INHERIT FALSE,SET FALSE;
COMMIT;
