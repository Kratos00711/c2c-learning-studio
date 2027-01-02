BEGIN;
SET LOCAL search_path=pg_catalog,pg_temp;

CREATE TABLE venture_audit.person_access_events (
 request_id uuid PRIMARY KEY,
 target_person uuid NOT NULL REFERENCES venture_data.people(person_id),
 actor uuid NOT NULL REFERENCES venture_data.people(person_id),
 previous_active boolean NOT NULL,
 target_active boolean NOT NULL,
 previous_platform_admin_active boolean NOT NULL,
 target_platform_admin_active boolean NOT NULL,
 reason text NOT NULL CHECK(char_length(btrim(reason)) BETWEEN 1 AND 500),
 changed boolean NOT NULL,
 occurred_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
ALTER TABLE venture_audit.person_access_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE venture_audit.person_access_events FORCE ROW LEVEL SECURITY;
REVOKE ALL ON venture_audit.person_access_events FROM PUBLIC,anon,authenticated,venture_gateway,venture_worker;
GRANT USAGE ON SCHEMA venture_data,venture_audit TO venture_admin_operator;
GRANT SELECT(person_id,auth_subject,active,eligible_until),UPDATE(active) ON venture_data.people TO venture_admin_operator;
GRANT SELECT(person_id,active),UPDATE(active) ON venture_data.platform_admins TO venture_admin_operator;
GRANT SELECT,INSERT ON venture_audit.person_access_events TO venture_admin_operator;
CREATE POLICY admin_person_access_people_read ON venture_data.people FOR SELECT TO venture_admin_operator USING(true);
CREATE POLICY admin_person_access_people_update ON venture_data.people FOR UPDATE TO venture_admin_operator USING(true) WITH CHECK(true);
CREATE POLICY admin_person_access_admin_read ON venture_data.platform_admins FOR SELECT TO venture_admin_operator USING(true);
CREATE POLICY admin_person_access_admin_update ON venture_data.platform_admins FOR UPDATE TO venture_admin_operator USING(true) WITH CHECK(true);
CREATE POLICY admin_person_access_event_read ON venture_audit.person_access_events FOR SELECT TO venture_admin_operator USING(true);
CREATE POLICY admin_person_access_event_insert ON venture_audit.person_access_events FOR INSERT TO venture_admin_operator WITH CHECK(true);

GRANT venture_admin_operator TO CURRENT_USER WITH INHERIT FALSE,SET TRUE;
GRANT USAGE,CREATE ON SCHEMA venture_cmd TO venture_admin_operator;
SET LOCAL ROLE venture_admin_operator;

CREATE FUNCTION venture_cmd.admin_person_access_page(p_subject uuid,p_after uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid;
BEGIN
 SELECT p.person_id INTO actor FROM venture_data.people p JOIN venture_data.platform_admins a USING(person_id)
  WHERE p.auth_subject=p_subject AND p.active AND p.eligible_until>clock_timestamp() AND a.active;
 IF actor IS NULL THEN RAISE EXCEPTION 'not permitted' USING ERRCODE='42501'; END IF;
 RETURN (
  WITH bounded AS MATERIALIZED (
   SELECT p.person_id,p.active,p.eligible_until,coalesce(a.active,false) AS platform_admin,p.person_id=actor AS is_self
   FROM venture_data.people p LEFT JOIN venture_data.platform_admins a USING(person_id)
   WHERE p_after IS NULL OR p.person_id>p_after
   ORDER BY p.person_id LIMIT 26
  ), numbered AS (
   SELECT person_id,active,eligible_until,platform_admin,is_self,row_number() OVER(ORDER BY person_id) AS position FROM bounded
  )
  SELECT jsonb_build_object(
   'accounts',coalesce(jsonb_agg(jsonb_build_object('accountId',person_id,'active',active,
   'eligibleUntil',eligible_until,'platformAdmin',platform_admin,'isSelf',is_self) ORDER BY position) FILTER(WHERE position<=25),'[]'::jsonb),
   'nextAfter',CASE WHEN count(*)>25 THEN (SELECT person_id::text FROM numbered WHERE position=25) ELSE NULL END
  ) FROM numbered
 );
END $$;

CREATE FUNCTION venture_cmd.admin_revoke_person_access(p_subject uuid,p_person uuid,p_request uuid,p_reason text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid; previous_active boolean; previous_admin boolean; changed boolean; normalized_reason text; existing record;
BEGIN
 IF p_subject IS NULL OR p_person IS NULL OR p_request IS NULL OR p_reason IS NULL OR
    char_length(btrim(p_reason)) NOT BETWEEN 1 AND 500 THEN
  RAISE EXCEPTION 'invalid input' USING ERRCODE='22023';
 END IF;
 normalized_reason:=btrim(p_reason);
 SELECT p.person_id INTO actor FROM venture_data.people p JOIN venture_data.platform_admins a USING(person_id)
  WHERE p.auth_subject=p_subject AND p.active AND p.eligible_until>clock_timestamp() AND a.active;
 IF actor IS NULL OR actor=p_person THEN RAISE EXCEPTION 'not permitted' USING ERRCODE='42501'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('venture-admin-person:'||p_request::text,0));
 SELECT p.active,coalesce(a.active,false) INTO previous_active,previous_admin
  FROM venture_data.people p LEFT JOIN venture_data.platform_admins a USING(person_id)
  WHERE p.person_id=p_person FOR UPDATE OF p;
 IF NOT FOUND THEN RAISE EXCEPTION 'not permitted' USING ERRCODE='42501'; END IF;
 PERFORM 1 FROM venture_data.people WHERE person_id=actor FOR SHARE;
 PERFORM 1 FROM venture_data.platform_admins WHERE person_id=actor FOR SHARE;
 IF NOT EXISTS(SELECT FROM venture_data.people p JOIN venture_data.platform_admins a USING(person_id)
  WHERE p.person_id=actor AND p.auth_subject=p_subject AND p.active AND p.eligible_until>clock_timestamp() AND a.active)
 THEN RAISE EXCEPTION 'not permitted' USING ERRCODE='42501'; END IF;
 SELECT e.target_person,e.actor,e.reason,e.changed INTO existing
  FROM venture_audit.person_access_events e WHERE e.request_id=p_request;
 IF FOUND THEN
  IF existing.target_person IS DISTINCT FROM p_person OR existing.actor IS DISTINCT FROM actor OR existing.reason IS DISTINCT FROM normalized_reason
  THEN RAISE EXCEPTION 'request conflict' USING ERRCODE='55000'; END IF;
  RETURN jsonb_build_object('accountId',p_person,'active',false,'platformAdmin',false,'changed',existing.changed,'replayed',true);
 END IF;
 changed:=previous_active OR previous_admin;
 IF previous_active THEN UPDATE venture_data.people SET active=false WHERE person_id=p_person; END IF;
 IF previous_admin THEN UPDATE venture_data.platform_admins SET active=false WHERE person_id=p_person; END IF;
 INSERT INTO venture_audit.person_access_events(request_id,target_person,actor,previous_active,target_active,
  previous_platform_admin_active,target_platform_admin_active,reason,changed)
 VALUES(p_request,p_person,actor,previous_active,false,previous_admin,false,normalized_reason,changed);
 RETURN jsonb_build_object('accountId',p_person,'active',false,'platformAdmin',false,'changed',changed,'replayed',false);
END $$;

REVOKE ALL ON FUNCTION venture_cmd.admin_person_access_page(uuid,uuid) FROM PUBLIC,anon,authenticated,venture_worker;
REVOKE ALL ON FUNCTION venture_cmd.admin_revoke_person_access(uuid,uuid,uuid,text) FROM PUBLIC,anon,authenticated,venture_worker;
GRANT EXECUTE ON FUNCTION venture_cmd.admin_person_access_page(uuid,uuid) TO venture_gateway;
GRANT EXECUTE ON FUNCTION venture_cmd.admin_revoke_person_access(uuid,uuid,uuid,text) TO venture_gateway;
COMMENT ON FUNCTION venture_cmd.admin_person_access_page(uuid,uuid) IS 'venture synthetic admin person access page 20270102000000';
COMMENT ON FUNCTION venture_cmd.admin_revoke_person_access(uuid,uuid,uuid,text) IS 'venture synthetic admin person access revocation 20270102000000';
RESET ROLE;
COMMENT ON TABLE venture_audit.person_access_events IS 'venture synthetic platform account revocation 20270102000000';
REVOKE CREATE ON SCHEMA venture_cmd FROM venture_admin_operator;
GRANT venture_admin_operator TO CURRENT_USER WITH INHERIT FALSE,SET FALSE;
COMMIT;
