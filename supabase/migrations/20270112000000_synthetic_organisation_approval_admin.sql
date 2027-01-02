BEGIN;
SET LOCAL search_path=pg_catalog,pg_temp;

-- Approval decisions are append-only and separately auditable from
-- suspend/reactivate status. This control applies only to internal synthetic
-- operator decisions; it does not assert identity or documentary verification.
CREATE TABLE venture_audit.organisation_approval_events (
 request_id uuid PRIMARY KEY,
 org_id uuid NOT NULL REFERENCES venture_data.organizations(org_id),
 actor uuid NOT NULL REFERENCES venture_data.people(person_id),
 previous_state text NOT NULL CHECK(previous_state IN ('pending','approved','rejected')),
 target_state text NOT NULL CHECK(target_state IN ('pending','approved','rejected')),
 reason text NOT NULL CHECK(char_length(btrim(reason)) BETWEEN 1 AND 500),
 changed boolean NOT NULL,
 occurred_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX organisation_approval_events_history_idx
 ON venture_audit.organisation_approval_events(org_id,occurred_at DESC,request_id DESC);
ALTER TABLE venture_audit.organisation_approval_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE venture_audit.organisation_approval_events FORCE ROW LEVEL SECURITY;
REVOKE ALL ON venture_audit.organisation_approval_events
 FROM PUBLIC,anon,authenticated,venture_gateway,venture_worker;

GRANT SELECT(org_id,approval_state),UPDATE(approval_state)
 ON venture_data.organizations TO venture_admin_operator;
GRANT SELECT,INSERT ON venture_audit.organisation_approval_events TO venture_admin_operator;
GRANT USAGE ON SCHEMA venture_audit TO venture_access_reader;
GRANT SELECT(request_id,org_id,actor,previous_state,target_state,reason,changed,occurred_at)
 ON venture_audit.organisation_approval_events TO venture_access_reader;

CREATE POLICY admin_approval_operator_event_read ON venture_audit.organisation_approval_events
 FOR SELECT TO venture_admin_operator USING(true);
CREATE POLICY admin_approval_operator_event_insert ON venture_audit.organisation_approval_events
 FOR INSERT TO venture_admin_operator WITH CHECK(true);
CREATE POLICY admin_approval_history_read ON venture_audit.organisation_approval_events
 FOR SELECT TO venture_access_reader USING(true);

GRANT venture_admin_operator TO CURRENT_USER WITH INHERIT FALSE,SET TRUE;
GRANT USAGE,CREATE ON SCHEMA venture_cmd TO venture_admin_operator;
SET LOCAL ROLE venture_admin_operator;

CREATE FUNCTION venture_cmd.admin_set_organisation_approval(
 p_subject uuid,p_org uuid,p_state text,p_request uuid,p_reason text
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid; existing record; current_state text; changed boolean; normalized_reason text;
BEGIN
 IF p_subject IS NULL OR p_org IS NULL OR p_state IS NULL OR p_request IS NULL OR p_reason IS NULL
    OR p_state NOT IN ('pending','approved','rejected')
    OR char_length(btrim(p_reason)) NOT BETWEEN 1 AND 500 THEN
  RAISE EXCEPTION 'invalid input' USING ERRCODE='22023';
 END IF;
 normalized_reason:=btrim(p_reason);
 SELECT person.person_id INTO actor
 FROM venture_data.people person JOIN venture_data.platform_admins admin USING(person_id)
 WHERE person.auth_subject=p_subject AND person.active
   AND person.eligible_until>clock_timestamp() AND admin.active;
 IF actor IS NULL THEN RAISE EXCEPTION 'not permitted' USING ERRCODE='42501'; END IF;

 -- The organisation row lock serializes decisions and waits for every
 -- approved tenant workflow's require_approved_org FOR SHARE lock to finish.
 PERFORM pg_advisory_xact_lock(hashtextextended('venture-admin-org-approval:'||p_request::text,0));
 SELECT organisation.approval_state INTO current_state
 FROM venture_data.organizations organisation
 WHERE organisation.org_id=p_org FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'not permitted' USING ERRCODE='42501'; END IF;

 PERFORM 1 FROM venture_data.people WHERE person_id=actor FOR SHARE;
 PERFORM 1 FROM venture_data.platform_admins WHERE person_id=actor FOR SHARE;
 IF NOT EXISTS(
  SELECT FROM venture_data.people person JOIN venture_data.platform_admins admin USING(person_id)
  WHERE person.person_id=actor AND person.auth_subject=p_subject AND person.active
    AND person.eligible_until>clock_timestamp() AND admin.active
 ) THEN RAISE EXCEPTION 'not permitted' USING ERRCODE='42501'; END IF;

 SELECT event.org_id,event.actor,event.previous_state,event.target_state,event.reason,event.changed
 INTO existing FROM venture_audit.organisation_approval_events event
 WHERE event.request_id=p_request;
 IF FOUND THEN
  IF existing.org_id IS DISTINCT FROM p_org OR existing.actor IS DISTINCT FROM actor
     OR existing.target_state IS DISTINCT FROM p_state
     OR existing.reason IS DISTINCT FROM normalized_reason THEN
   RAISE EXCEPTION 'request conflict' USING ERRCODE='55000';
  END IF;
  RETURN jsonb_build_object(
   'organisationId',p_org,'previousState',existing.previous_state,
   'state',current_state,'changed',existing.changed,'replayed',true
  );
 END IF;

 changed:=current_state IS DISTINCT FROM p_state;
 IF changed THEN
  UPDATE venture_data.organizations SET approval_state=p_state WHERE org_id=p_org;
 END IF;
 INSERT INTO venture_audit.organisation_approval_events(
  request_id,org_id,actor,previous_state,target_state,reason,changed
 ) VALUES(p_request,p_org,actor,current_state,p_state,normalized_reason,changed);
 RETURN jsonb_build_object(
  'organisationId',p_org,'previousState',current_state,
  'state',p_state,'changed',changed,'replayed',false
 );
END $$;
REVOKE ALL ON FUNCTION venture_cmd.admin_set_organisation_approval(uuid,uuid,text,uuid,text)
 FROM PUBLIC,anon,authenticated,venture_worker;
GRANT EXECUTE ON FUNCTION venture_cmd.admin_set_organisation_approval(uuid,uuid,text,uuid,text)
 TO venture_gateway;
COMMENT ON FUNCTION venture_cmd.admin_set_organisation_approval(uuid,uuid,text,uuid,text)
 IS 'venture synthetic admin organisation approval decision 20270112000000';
RESET ROLE;

GRANT venture_access_reader TO CURRENT_USER WITH INHERIT FALSE,SET TRUE;
GRANT CREATE ON SCHEMA venture_cmd TO venture_access_reader;
SET LOCAL ROLE venture_access_reader;

-- Preserve platform-admin visibility of every organisation state while
-- exposing the separate approval status in the existing paginated directory.
CREATE OR REPLACE FUNCTION venture_cmd.admin_organisation_page(p_subject uuid,p_after uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
BEGIN
 IF NOT EXISTS(
  SELECT 1 FROM venture_data.people person JOIN venture_data.platform_admins admin USING(person_id)
  WHERE person.auth_subject=p_subject AND person.active
    AND person.eligible_until>clock_timestamp() AND admin.active
 ) THEN RAISE EXCEPTION 'not permitted' USING ERRCODE='42501'; END IF;
 RETURN (
  WITH bounded AS MATERIALIZED (
   SELECT organisation.org_id,organisation.active,organisation.approval_state
   FROM venture_data.organizations organisation
   WHERE p_after IS NULL OR organisation.org_id>p_after
   ORDER BY organisation.org_id LIMIT 26
  ), numbered AS (
   SELECT org_id,active,approval_state,row_number() OVER(ORDER BY org_id) AS position
   FROM bounded
  )
  SELECT jsonb_build_object(
   'organisations',coalesce(jsonb_agg(jsonb_build_object(
    'organisationId',org_id,'active',active,'approvalState',approval_state
   ) ORDER BY position) FILTER(WHERE position<=25),'[]'::jsonb),
   'nextAfter',CASE WHEN count(*)>25 THEN (SELECT org_id::text FROM numbered WHERE position=25) ELSE NULL END
  ) FROM numbered
 );
END $$;

CREATE FUNCTION venture_cmd.admin_organisation_approval_history_page(
 p_subject uuid,p_org uuid,p_before_occurred_at timestamptz,p_before_request uuid
) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE result jsonb;
BEGIN
 IF (p_before_occurred_at IS NULL) IS DISTINCT FROM (p_before_request IS NULL) THEN
  RAISE EXCEPTION 'invalid history cursor' USING ERRCODE='22023';
 END IF;
 IF NOT EXISTS(
  SELECT FROM venture_data.people person JOIN venture_data.platform_admins admin USING(person_id)
  WHERE person.auth_subject=p_subject AND person.active
    AND person.eligible_until>statement_timestamp() AND admin.active
 ) OR NOT EXISTS(SELECT FROM venture_data.organizations organisation WHERE organisation.org_id=p_org) THEN
  RAISE EXCEPTION 'not permitted' USING ERRCODE='42501';
 END IF;

 WITH bounded AS MATERIALIZED (
  SELECT event.request_id,event.actor,event.previous_state,event.target_state,
         event.reason,event.changed,event.occurred_at
  FROM venture_audit.organisation_approval_events event
  WHERE event.org_id=p_org
    AND (p_before_occurred_at IS NULL OR
         (event.occurred_at,event.request_id)<(p_before_occurred_at,p_before_request))
  ORDER BY event.occurred_at DESC,event.request_id DESC LIMIT 21
 ), page AS (
  SELECT bounded.*,row_number() OVER(ORDER BY occurred_at DESC,request_id DESC) AS position
  FROM bounded
 )
 SELECT jsonb_build_object(
  'events',coalesce(jsonb_agg(jsonb_build_object(
   'requestId',request_id,'actorId',actor,'previousState',previous_state,
   'targetState',target_state,'reason',reason,'changed',changed,
   'occurredAt',to_char(occurred_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')
  ) ORDER BY position) FILTER(WHERE position<=20),'[]'::jsonb),
  'nextBefore',CASE WHEN count(*)>20 THEN (
   SELECT jsonb_build_object(
    'occurredAt',to_char(occurred_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
    'requestId',request_id
   ) FROM page WHERE position=20
  ) ELSE NULL END
 ) INTO result FROM page;
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION venture_cmd.admin_organisation_approval_history_page(uuid,uuid,timestamptz,uuid)
 FROM PUBLIC,anon,authenticated,venture_worker;
GRANT EXECUTE ON FUNCTION venture_cmd.admin_organisation_approval_history_page(uuid,uuid,timestamptz,uuid)
 TO venture_gateway;
COMMENT ON FUNCTION venture_cmd.admin_organisation_approval_history_page(uuid,uuid,timestamptz,uuid)
 IS 'venture synthetic admin organisation approval history 20270112000000';

REVOKE CREATE ON SCHEMA venture_cmd FROM venture_access_reader;
RESET ROLE;
GRANT venture_access_reader TO CURRENT_USER WITH INHERIT FALSE,SET FALSE;
COMMENT ON TABLE venture_audit.organisation_approval_events
 IS 'venture synthetic admin organisation approval history 20270112000000';
COMMIT;
