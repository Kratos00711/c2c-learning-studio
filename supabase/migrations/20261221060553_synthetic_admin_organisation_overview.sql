BEGIN;
SET LOCAL search_path=pg_catalog,pg_temp;
GRANT venture_access_reader TO CURRENT_USER WITH INHERIT FALSE, SET TRUE;
GRANT CREATE ON SCHEMA venture_cmd TO venture_access_reader;
SET LOCAL ROLE venture_access_reader;

-- Platform administration is explicit and does not grant tenant membership.
CREATE FUNCTION venture_cmd.admin_organisations(p_subject uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
BEGIN
 IF NOT EXISTS (
  SELECT 1 FROM venture_data.people p JOIN venture_data.platform_admins a USING(person_id)
  WHERE p.auth_subject=p_subject AND p.active AND p.eligible_until>clock_timestamp() AND a.active
 ) THEN RAISE EXCEPTION 'not permitted' USING ERRCODE='42501'; END IF;
 RETURN (SELECT coalesce(jsonb_agg(item.value ORDER BY item.org_id),'[]'::jsonb) FROM (
  SELECT o.org_id,jsonb_build_object('organisationId',o.org_id,'active',o.active) AS value
  FROM venture_data.organizations o ORDER BY o.org_id LIMIT 100
 ) item);
END
$$;
REVOKE ALL ON FUNCTION venture_cmd.admin_organisations(uuid) FROM PUBLIC,anon,authenticated,venture_worker;
GRANT EXECUTE ON FUNCTION venture_cmd.admin_organisations(uuid) TO venture_gateway;
COMMENT ON FUNCTION venture_cmd.admin_organisations(uuid) IS 'venture synthetic admin organisations 20261221060553';
RESET ROLE;
REVOKE CREATE ON SCHEMA venture_cmd FROM venture_access_reader;
GRANT venture_access_reader TO CURRENT_USER WITH INHERIT FALSE, SET FALSE;
COMMIT;
