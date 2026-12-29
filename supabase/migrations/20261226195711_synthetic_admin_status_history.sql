BEGIN;
SET LOCAL search_path=pg_catalog,pg_temp;
CREATE INDEX organisation_status_events_history_idx ON venture_audit.organisation_status_events(org_id,occurred_at DESC,request_id DESC);
GRANT USAGE ON SCHEMA venture_audit TO venture_access_reader;
GRANT SELECT(request_id,org_id,actor,previous_active,target_active,reason,changed,occurred_at)
 ON venture_audit.organisation_status_events TO venture_access_reader;
CREATE POLICY admin_status_history_read ON venture_audit.organisation_status_events FOR SELECT TO venture_access_reader USING(true);
GRANT venture_access_reader TO CURRENT_USER WITH INHERIT FALSE, SET TRUE;
GRANT CREATE ON SCHEMA venture_cmd TO venture_access_reader;
SET LOCAL ROLE venture_access_reader;

CREATE FUNCTION venture_cmd.admin_status_history(p_subject uuid,p_org uuid,p_before_request uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE boundary_time timestamptz := 'infinity'; boundary_id uuid := 'ffffffff-ffff-ffff-ffff-ffffffffffff'; result jsonb;
BEGIN
 IF NOT EXISTS (
  SELECT FROM venture_data.people p JOIN venture_data.platform_admins a USING(person_id)
  WHERE p.auth_subject=p_subject AND p.active AND p.eligible_until>statement_timestamp() AND a.active
 ) OR NOT EXISTS (SELECT FROM venture_data.organizations o WHERE o.org_id=p_org) THEN
  RAISE EXCEPTION 'not permitted' USING ERRCODE='42501';
 END IF;
 IF p_before_request IS NOT NULL THEN
  SELECT e.occurred_at,e.request_id INTO boundary_time,boundary_id FROM venture_audit.organisation_status_events e
  WHERE e.org_id=p_org AND e.request_id=p_before_request;
  IF NOT FOUND THEN RAISE EXCEPTION 'invalid history cursor' USING ERRCODE='22023'; END IF;
 END IF;

 WITH bounded AS (
  SELECT e.request_id,e.actor,e.previous_active,e.target_active,e.reason,e.changed,e.occurred_at
  FROM venture_audit.organisation_status_events e WHERE e.org_id=p_org
   AND (e.occurred_at,e.request_id)<(boundary_time,boundary_id)
  ORDER BY e.occurred_at DESC,e.request_id DESC LIMIT 21
 ), page AS (
  SELECT b.*,row_number() OVER (ORDER BY occurred_at DESC,request_id DESC) AS position FROM bounded b
 )
 SELECT jsonb_build_object('events',coalesce(jsonb_agg(jsonb_build_object(
  'requestId',request_id,'actorId',actor,'previousActive',previous_active,'targetActive',target_active,
  'reason',reason,'changed',changed,'occurredAt',occurred_at) ORDER BY position) FILTER (WHERE position<=20),'[]'::jsonb),
  'nextBeforeRequest',CASE WHEN count(*)>20 THEN max(request_id::text) FILTER (WHERE position=20) END)
 INTO result FROM page;
 RETURN result;
END $$;

REVOKE ALL ON FUNCTION venture_cmd.admin_status_history(uuid,uuid,uuid) FROM PUBLIC,anon,authenticated,venture_worker;
GRANT EXECUTE ON FUNCTION venture_cmd.admin_status_history(uuid,uuid,uuid) TO venture_gateway;
COMMENT ON FUNCTION venture_cmd.admin_status_history(uuid,uuid,uuid) IS 'venture synthetic admin status history 20261226195711';
RESET ROLE;
REVOKE CREATE ON SCHEMA venture_cmd FROM venture_access_reader;
GRANT venture_access_reader TO CURRENT_USER WITH INHERIT FALSE, SET FALSE;
COMMIT;
