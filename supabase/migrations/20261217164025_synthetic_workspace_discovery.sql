BEGIN;
SET LOCAL search_path=pg_catalog,pg_temp;
GRANT venture_access_reader TO CURRENT_USER WITH INHERIT FALSE, SET TRUE;
GRANT CREATE ON SCHEMA venture_cmd TO venture_access_reader;
SET LOCAL ROLE venture_access_reader;
CREATE FUNCTION venture_cmd.list_workspaces(p_subject uuid,p_workspace text) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
 SELECT coalesce(jsonb_agg(to_jsonb(item)),'[]'::jsonb) FROM (
  SELECT DISTINCT org.org_id AS "organisationId"
  FROM venture_data.people person JOIN venture_data.organizations org ON org.active
  WHERE person.auth_subject=p_subject AND person.active AND person.eligible_until>statement_timestamp()
   AND CASE p_workspace
    WHEN 'student' THEN EXISTS(SELECT FROM venture_data.enrollments e WHERE e.person_id=person.person_id AND e.org_id=org.org_id AND e.active)
    WHEN 'organisation' THEN EXISTS(SELECT FROM venture_data.org_members m WHERE m.person_id=person.person_id AND m.org_id=org.org_id AND m.active)
    ELSE false END
  ORDER BY "organisationId" LIMIT 100
 ) item
$$;
REVOKE ALL ON FUNCTION venture_cmd.list_workspaces(uuid,text) FROM PUBLIC,anon,authenticated,venture_worker;
GRANT EXECUTE ON FUNCTION venture_cmd.list_workspaces(uuid,text) TO venture_gateway;
COMMENT ON FUNCTION venture_cmd.list_workspaces(uuid,text) IS 'venture synthetic workspace discovery 20261217164025';
RESET ROLE;
REVOKE CREATE ON SCHEMA venture_cmd FROM venture_access_reader;
GRANT venture_access_reader TO CURRENT_USER WITH INHERIT FALSE, SET FALSE;
COMMIT;
