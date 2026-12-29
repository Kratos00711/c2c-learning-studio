BEGIN;
SET LOCAL search_path=pg_catalog,pg_temp;

CREATE ROLE venture_admin_operator NOLOGIN NOINHERIT NOBYPASSRLS;
CREATE TABLE venture_audit.organisation_status_events (
 request_id uuid PRIMARY KEY,
 org_id uuid NOT NULL REFERENCES venture_data.organizations(org_id),
 actor uuid NOT NULL REFERENCES venture_data.people(person_id),
 previous_active boolean NOT NULL,
 target_active boolean NOT NULL,
 reason text NOT NULL CHECK(char_length(btrim(reason)) BETWEEN 1 AND 500),
 changed boolean NOT NULL,
 occurred_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
ALTER TABLE venture_audit.organisation_status_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE venture_audit.organisation_status_events FORCE ROW LEVEL SECURITY;
REVOKE ALL ON venture_audit.organisation_status_events FROM PUBLIC,anon,authenticated,venture_gateway,venture_worker;
GRANT USAGE ON SCHEMA venture_data,venture_audit TO venture_admin_operator;
GRANT SELECT(person_id,auth_subject,active,eligible_until),UPDATE(active) ON venture_data.people TO venture_admin_operator;
GRANT SELECT(person_id,active),UPDATE(active) ON venture_data.platform_admins TO venture_admin_operator;
GRANT SELECT(org_id,active),UPDATE(active) ON venture_data.organizations TO venture_admin_operator;
GRANT SELECT,INSERT ON venture_audit.organisation_status_events TO venture_admin_operator;
CREATE POLICY admin_operator_people_read ON venture_data.people FOR SELECT TO venture_admin_operator USING(true);
CREATE POLICY admin_operator_people_lock ON venture_data.people FOR UPDATE TO venture_admin_operator USING(true) WITH CHECK(false);
CREATE POLICY admin_operator_admin_read ON venture_data.platform_admins FOR SELECT TO venture_admin_operator USING(true);
CREATE POLICY admin_operator_admin_lock ON venture_data.platform_admins FOR UPDATE TO venture_admin_operator USING(true) WITH CHECK(false);
CREATE POLICY admin_operator_org_read ON venture_data.organizations FOR SELECT TO venture_admin_operator USING(true);
CREATE POLICY admin_operator_org_update ON venture_data.organizations FOR UPDATE TO venture_admin_operator USING(true) WITH CHECK(true);
CREATE POLICY admin_operator_event_read ON venture_audit.organisation_status_events FOR SELECT TO venture_admin_operator USING(true);
CREATE POLICY admin_operator_event_insert ON venture_audit.organisation_status_events FOR INSERT TO venture_admin_operator WITH CHECK(true);

GRANT venture_admin_operator TO CURRENT_USER WITH INHERIT FALSE, SET TRUE;
GRANT USAGE,CREATE ON SCHEMA venture_cmd TO venture_admin_operator;
SET LOCAL ROLE venture_admin_operator;
CREATE FUNCTION venture_cmd.admin_set_organisation_status(p_subject uuid,p_org uuid,p_active boolean,p_request uuid,p_reason text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid; existing record; current_active boolean; changed boolean; normalized_reason text;
BEGIN
 IF p_subject IS NULL OR p_org IS NULL OR p_active IS NULL OR p_request IS NULL OR p_reason IS NULL
    OR char_length(btrim(p_reason)) NOT BETWEEN 1 AND 500 THEN
  RAISE EXCEPTION 'invalid input' USING ERRCODE='22023';
 END IF;
 normalized_reason := btrim(p_reason);
 SELECT p.person_id INTO actor FROM venture_data.people p JOIN venture_data.platform_admins a USING(person_id)
  WHERE p.auth_subject=p_subject AND p.active AND p.eligible_until>clock_timestamp() AND a.active;
 IF actor IS NULL THEN RAISE EXCEPTION 'not permitted' USING ERRCODE='42501'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('venture-admin-org:'||p_request::text,0));
 SELECT o.active INTO current_active FROM venture_data.organizations o WHERE o.org_id=p_org FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'not permitted' USING ERRCODE='42501'; END IF;
 PERFORM 1 FROM venture_data.people WHERE person_id=actor FOR SHARE;
 PERFORM 1 FROM venture_data.platform_admins WHERE person_id=actor FOR SHARE;
 IF NOT EXISTS (SELECT FROM venture_data.people p JOIN venture_data.platform_admins a USING(person_id)
  WHERE p.person_id=actor AND p.auth_subject=p_subject AND p.active AND p.eligible_until>clock_timestamp() AND a.active)
 THEN RAISE EXCEPTION 'not permitted' USING ERRCODE='42501'; END IF;
 SELECT e.org_id,e.actor,e.target_active,e.reason,e.changed INTO existing
  FROM venture_audit.organisation_status_events e WHERE e.request_id=p_request;
 IF FOUND THEN
  IF existing.org_id IS DISTINCT FROM p_org OR existing.actor IS DISTINCT FROM actor OR
     existing.target_active IS DISTINCT FROM p_active OR existing.reason IS DISTINCT FROM normalized_reason
  THEN RAISE EXCEPTION 'request conflict' USING ERRCODE='55000'; END IF;
  RETURN jsonb_build_object('organisationId',p_org,'active',current_active,'changed',existing.changed,'replayed',true);
 END IF;
 changed := current_active IS DISTINCT FROM p_active;
 IF changed THEN UPDATE venture_data.organizations SET active=p_active WHERE org_id=p_org; END IF;
 INSERT INTO venture_audit.organisation_status_events(request_id,org_id,actor,previous_active,target_active,reason,changed)
 VALUES(p_request,p_org,actor,current_active,p_active,normalized_reason,changed);
 RETURN jsonb_build_object('organisationId',p_org,'active',p_active,'changed',changed,'replayed',false);
END $$;
REVOKE ALL ON FUNCTION venture_cmd.admin_set_organisation_status(uuid,uuid,boolean,uuid,text) FROM PUBLIC,anon,authenticated,venture_worker;
GRANT EXECUTE ON FUNCTION venture_cmd.admin_set_organisation_status(uuid,uuid,boolean,uuid,text) TO venture_gateway;
RESET ROLE;
COMMENT ON TABLE venture_audit.organisation_status_events IS 'venture synthetic admin organisation suspension 20261221061435';
REVOKE CREATE ON SCHEMA venture_cmd FROM venture_admin_operator;
GRANT venture_admin_operator TO CURRENT_USER WITH INHERIT FALSE, SET FALSE;
COMMIT;
