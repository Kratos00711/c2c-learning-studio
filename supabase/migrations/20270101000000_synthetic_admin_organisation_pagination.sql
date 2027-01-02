BEGIN;
SET LOCAL search_path=pg_catalog,pg_temp;
GRANT venture_access_reader TO CURRENT_USER WITH INHERIT FALSE,SET TRUE;
GRANT CREATE ON SCHEMA venture_cmd TO venture_access_reader;
SET LOCAL ROLE venture_access_reader;

CREATE FUNCTION venture_cmd.admin_organisation_page(p_subject uuid,p_after uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
BEGIN
 IF NOT EXISTS(
  SELECT 1 FROM venture_data.people p JOIN venture_data.platform_admins a USING(person_id)
  WHERE p.auth_subject=p_subject AND p.active AND p.eligible_until>clock_timestamp() AND a.active
 ) THEN RAISE EXCEPTION 'not permitted' USING ERRCODE='42501'; END IF;
 RETURN (
  WITH bounded AS MATERIALIZED(
   SELECT o.org_id,o.active FROM venture_data.organizations o
   WHERE p_after IS NULL OR o.org_id>p_after
   ORDER BY o.org_id LIMIT 26
  ), numbered AS (
   SELECT org_id,active,row_number() OVER(ORDER BY org_id) AS position FROM bounded
  )
  SELECT jsonb_build_object(
   'organisations',coalesce(jsonb_agg(jsonb_build_object('organisationId',org_id,'active',active) ORDER BY position) FILTER(WHERE position<=25),'[]'::jsonb),
   'nextAfter',CASE WHEN count(*)>25 THEN (SELECT org_id::text FROM numbered WHERE position=25) ELSE NULL END
  ) FROM numbered
 );
END
$$;
REVOKE ALL ON FUNCTION venture_cmd.admin_organisation_page(uuid,uuid) FROM PUBLIC,anon,authenticated,venture_worker;
GRANT EXECUTE ON FUNCTION venture_cmd.admin_organisation_page(uuid,uuid) TO venture_gateway;
COMMENT ON FUNCTION venture_cmd.admin_organisation_page(uuid,uuid) IS 'venture synthetic admin organisation page 20270101000000';

RESET ROLE;
REVOKE CREATE ON SCHEMA venture_cmd FROM venture_access_reader;
GRANT venture_access_reader TO CURRENT_USER WITH INHERIT FALSE,SET FALSE;
COMMIT;
