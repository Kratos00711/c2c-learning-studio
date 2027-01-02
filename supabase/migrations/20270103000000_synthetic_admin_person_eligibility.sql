BEGIN;
SET LOCAL search_path=pg_catalog,pg_temp;

CREATE TABLE venture_audit.person_eligibility_events (
 request_id uuid PRIMARY KEY,
 target_person uuid NOT NULL REFERENCES venture_data.people(person_id),
 actor uuid NOT NULL REFERENCES venture_data.people(person_id),
 previous_eligible_until timestamptz NOT NULL,
 target_eligible_until timestamptz NOT NULL,
 requested_days integer NOT NULL CHECK(requested_days BETWEEN 1 AND 365),
 reason text NOT NULL CHECK(char_length(btrim(reason)) BETWEEN 1 AND 500),
 changed boolean NOT NULL,
 occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 CHECK(target_eligible_until>=previous_eligible_until)
);
ALTER TABLE venture_audit.person_eligibility_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE venture_audit.person_eligibility_events FORCE ROW LEVEL SECURITY;
REVOKE ALL ON venture_audit.person_eligibility_events FROM PUBLIC,anon,authenticated,venture_gateway,venture_worker;
GRANT USAGE ON SCHEMA venture_data,venture_audit TO venture_admin_operator;
GRANT SELECT(person_id,auth_subject,active,eligible_until),UPDATE(eligible_until) ON venture_data.people TO venture_admin_operator;
GRANT SELECT,INSERT ON venture_audit.person_eligibility_events TO venture_admin_operator;
CREATE POLICY admin_person_eligibility_people_read ON venture_data.people FOR SELECT TO venture_admin_operator USING(true);
CREATE POLICY admin_person_eligibility_people_update ON venture_data.people FOR UPDATE TO venture_admin_operator USING(true) WITH CHECK(true);
CREATE POLICY admin_person_eligibility_event_read ON venture_audit.person_eligibility_events FOR SELECT TO venture_admin_operator USING(true);
CREATE POLICY admin_person_eligibility_event_insert ON venture_audit.person_eligibility_events FOR INSERT TO venture_admin_operator WITH CHECK(true);

GRANT venture_admin_operator TO CURRENT_USER WITH INHERIT FALSE,SET TRUE;
GRANT USAGE,CREATE ON SCHEMA venture_cmd TO venture_admin_operator;
SET LOCAL ROLE venture_admin_operator;

CREATE FUNCTION venture_cmd.admin_renew_person_eligibility(p_subject uuid,p_person uuid,p_request uuid,p_days integer,p_reason text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid; previous_until timestamptz; current_active boolean; target_until timestamptz; changed boolean; normalized_reason text; existing record;
BEGIN
 IF p_subject IS NULL OR p_person IS NULL OR p_request IS NULL OR p_days IS NULL OR p_days NOT BETWEEN 1 AND 365 OR
    p_reason IS NULL OR char_length(btrim(p_reason)) NOT BETWEEN 1 AND 500 THEN
  RAISE EXCEPTION 'invalid input' USING ERRCODE='22023';
 END IF;
 normalized_reason:=btrim(p_reason);
 SELECT p.person_id INTO actor FROM venture_data.people p JOIN venture_data.platform_admins a USING(person_id)
  WHERE p.auth_subject=p_subject AND p.active AND p.eligible_until>clock_timestamp() AND a.active;
 IF actor IS NULL OR actor=p_person THEN RAISE EXCEPTION 'not permitted' USING ERRCODE='42501'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('venture-admin-eligibility-request:'||p_request::text,0));
 SELECT p.active,p.eligible_until INTO current_active,previous_until
  FROM venture_data.people p WHERE p.person_id=p_person FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'not permitted' USING ERRCODE='42501'; END IF;
 PERFORM 1 FROM venture_data.people WHERE person_id=actor FOR SHARE;
 PERFORM 1 FROM venture_data.platform_admins WHERE person_id=actor FOR SHARE;
 IF NOT EXISTS(SELECT FROM venture_data.people p JOIN venture_data.platform_admins a USING(person_id)
  WHERE p.person_id=actor AND p.auth_subject=p_subject AND p.active AND p.eligible_until>clock_timestamp() AND a.active)
 THEN RAISE EXCEPTION 'not permitted' USING ERRCODE='42501'; END IF;
 SELECT e.target_person,e.actor,e.reason,e.requested_days,e.target_eligible_until,e.changed INTO existing
  FROM venture_audit.person_eligibility_events e WHERE e.request_id=p_request;
 IF FOUND THEN
  IF existing.target_person IS DISTINCT FROM p_person OR existing.actor IS DISTINCT FROM actor OR
     existing.reason IS DISTINCT FROM normalized_reason OR existing.requested_days IS DISTINCT FROM p_days THEN
   RAISE EXCEPTION 'request conflict' USING ERRCODE='55000';
  END IF;
  RETURN jsonb_build_object('accountId',p_person,'eligibleUntil',to_char(existing.target_eligible_until AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),'changed',existing.changed,'replayed',true);
 END IF;
 IF NOT current_active THEN RAISE EXCEPTION 'not permitted' USING ERRCODE='42501'; END IF;
 target_until:=GREATEST(previous_until,clock_timestamp()+make_interval(days=>p_days));
 changed:=target_until IS DISTINCT FROM previous_until;
 IF changed THEN UPDATE venture_data.people SET eligible_until=target_until WHERE person_id=p_person; END IF;
 INSERT INTO venture_audit.person_eligibility_events(request_id,target_person,actor,previous_eligible_until,target_eligible_until,requested_days,reason,changed)
 VALUES(p_request,p_person,actor,previous_until,target_until,p_days,normalized_reason,changed);
 RETURN jsonb_build_object('accountId',p_person,'eligibleUntil',to_char(target_until AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),'changed',changed,'replayed',false);
END $$;

REVOKE ALL ON FUNCTION venture_cmd.admin_renew_person_eligibility(uuid,uuid,uuid,integer,text) FROM PUBLIC,anon,authenticated,venture_worker;
GRANT EXECUTE ON FUNCTION venture_cmd.admin_renew_person_eligibility(uuid,uuid,uuid,integer,text) TO venture_gateway;
COMMENT ON FUNCTION venture_cmd.admin_renew_person_eligibility(uuid,uuid,uuid,integer,text) IS 'venture synthetic admin person eligibility renewal 20270103000000';
RESET ROLE;
COMMENT ON TABLE venture_audit.person_eligibility_events IS 'venture synthetic platform account eligibility renewal 20270103000000';
REVOKE CREATE ON SCHEMA venture_cmd FROM venture_admin_operator;
GRANT venture_admin_operator TO CURRENT_USER WITH INHERIT FALSE,SET FALSE;
COMMIT;
