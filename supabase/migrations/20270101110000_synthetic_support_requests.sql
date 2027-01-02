BEGIN;
SET LOCAL search_path=pg_catalog,pg_temp;

-- Authenticated learners and organisation members can open a scoped request.
-- Only an active platform administrator can inspect the global support queue
-- or post a visible response. No email, attachment or external ticket service
-- is involved in this synthetic workflow.
CREATE ROLE venture_support_requester NOLOGIN NOINHERIT NOBYPASSRLS;
CREATE ROLE venture_support_admin NOLOGIN NOINHERIT NOBYPASSRLS;

CREATE TABLE venture_data.support_requests (
 ticket_id uuid PRIMARY KEY,
 requester_id uuid NOT NULL REFERENCES venture_data.people(person_id),
 org_id uuid NOT NULL REFERENCES venture_data.organizations(org_id),
 workspace text NOT NULL CHECK(workspace IN ('student','organisation')),
 category text NOT NULL CHECK(category IN ('support','complaint')),
 title text NOT NULL CHECK(char_length(btrim(title)) BETWEEN 1 AND 120),
 details text NOT NULL CHECK(char_length(btrim(details)) BETWEEN 1 AND 4000),
 state text NOT NULL DEFAULT 'open' CHECK(state IN ('open','in_progress','resolved')),
 staff_response text NOT NULL DEFAULT '' CHECK(char_length(staff_response)<=2000),
 response_by uuid REFERENCES venture_data.people(person_id),
 version integer NOT NULL DEFAULT 1 CHECK(version>0),
 created_at timestamptz(3) NOT NULL DEFAULT clock_timestamp(),
 updated_at timestamptz(3) NOT NULL DEFAULT clock_timestamp(),
 CHECK((staff_response='')=(response_by IS NULL))
);
CREATE INDEX support_requests_owner_page_idx ON venture_data.support_requests
 (requester_id,org_id,workspace,created_at DESC,ticket_id DESC);
CREATE INDEX support_requests_admin_page_idx ON venture_data.support_requests
 (created_at DESC,ticket_id DESC);
ALTER TABLE venture_data.support_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE venture_data.support_requests FORCE ROW LEVEL SECURITY;
REVOKE ALL ON venture_data.support_requests FROM PUBLIC,anon,authenticated,venture_gateway,venture_worker;

CREATE TABLE venture_audit.support_request_events (
 request_id uuid PRIMARY KEY,
 ticket_id uuid NOT NULL REFERENCES venture_data.support_requests(ticket_id),
 actor uuid NOT NULL REFERENCES venture_data.people(person_id),
 action text NOT NULL CHECK(action IN ('submitted','responded')),
 previous_state text CHECK(previous_state IN ('open','in_progress','resolved')),
 target_state text NOT NULL CHECK(target_state IN ('open','in_progress','resolved')),
 expected_version integer NOT NULL CHECK(expected_version>=0),
 result_version integer NOT NULL CHECK(result_version>0),
 response_fingerprint text NOT NULL CHECK(response_fingerprint ~ '^[0-9a-f]{32}$'),
 occurred_at timestamptz(3) NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX support_request_events_ticket_idx ON venture_audit.support_request_events(ticket_id,occurred_at DESC,request_id DESC);
ALTER TABLE venture_audit.support_request_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE venture_audit.support_request_events FORCE ROW LEVEL SECURITY;
REVOKE ALL ON venture_audit.support_request_events FROM PUBLIC,anon,authenticated,venture_gateway,venture_worker;

GRANT USAGE ON SCHEMA venture_data TO venture_support_requester,venture_support_admin;
GRANT SELECT(person_id,auth_subject,active,eligible_until) ON venture_data.people TO venture_support_requester,venture_support_admin;
GRANT UPDATE(active) ON venture_data.people,venture_data.platform_admins TO venture_support_admin;
GRANT SELECT(org_id,active) ON venture_data.organizations TO venture_support_requester;
GRANT SELECT(org_id,person_id,active) ON venture_data.org_members,venture_data.enrollments TO venture_support_requester;
GRANT SELECT,INSERT ON venture_data.support_requests TO venture_support_requester;
GRANT SELECT(person_id,active) ON venture_data.platform_admins TO venture_support_admin;
GRANT USAGE ON SCHEMA venture_audit TO venture_support_requester,venture_support_admin;
GRANT INSERT ON venture_audit.support_request_events TO venture_support_requester;
GRANT SELECT,INSERT ON venture_data.support_requests TO venture_support_admin;
GRANT UPDATE(state,staff_response,response_by,version,updated_at) ON venture_data.support_requests TO venture_support_admin;
GRANT SELECT,INSERT ON venture_audit.support_request_events TO venture_support_admin;

CREATE POLICY support_requester_people_read ON venture_data.people FOR SELECT TO venture_support_requester USING(true);
CREATE POLICY support_requester_org_read ON venture_data.organizations FOR SELECT TO venture_support_requester USING(true);
CREATE POLICY support_requester_members_read ON venture_data.org_members FOR SELECT TO venture_support_requester USING(true);
CREATE POLICY support_requester_enrollments_read ON venture_data.enrollments FOR SELECT TO venture_support_requester USING(true);
CREATE POLICY support_requester_ticket_read ON venture_data.support_requests FOR SELECT TO venture_support_requester USING(true);
CREATE POLICY support_requester_ticket_insert ON venture_data.support_requests FOR INSERT TO venture_support_requester WITH CHECK(true);
CREATE POLICY support_requester_event_insert ON venture_audit.support_request_events FOR INSERT TO venture_support_requester WITH CHECK(true);
CREATE POLICY support_admin_people_read ON venture_data.people FOR SELECT TO venture_support_admin USING(true);
CREATE POLICY support_admin_people_lock ON venture_data.people FOR UPDATE TO venture_support_admin USING(true) WITH CHECK(false);
CREATE POLICY support_admin_roles_read ON venture_data.platform_admins FOR SELECT TO venture_support_admin USING(true);
CREATE POLICY support_admin_roles_lock ON venture_data.platform_admins FOR UPDATE TO venture_support_admin USING(true) WITH CHECK(false);
CREATE POLICY support_admin_ticket_read ON venture_data.support_requests FOR SELECT TO venture_support_admin USING(true);
CREATE POLICY support_admin_ticket_update ON venture_data.support_requests FOR UPDATE TO venture_support_admin USING(true) WITH CHECK(true);
CREATE POLICY support_admin_event_read ON venture_audit.support_request_events FOR SELECT TO venture_support_admin USING(true);
CREATE POLICY support_admin_event_insert ON venture_audit.support_request_events FOR INSERT TO venture_support_admin WITH CHECK(true);

GRANT venture_support_requester,venture_support_admin TO CURRENT_USER WITH INHERIT FALSE,SET TRUE;
GRANT USAGE,CREATE ON SCHEMA venture_cmd TO venture_support_requester;
SET LOCAL ROLE venture_support_requester;

CREATE FUNCTION venture_cmd.create_support_request(
 p_subject uuid,p_org uuid,p_workspace text,p_ticket uuid,p_category text,p_title text,p_details text
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid; prior venture_data.support_requests%ROWTYPE; result venture_data.support_requests%ROWTYPE;
BEGIN
 IF p_subject IS NULL OR p_org IS NULL OR p_ticket IS NULL OR p_workspace IS NULL OR p_workspace NOT IN ('student','organisation')
   OR p_category IS NULL OR p_category NOT IN ('support','complaint') OR p_title IS NULL OR char_length(btrim(p_title)) NOT BETWEEN 1 AND 120
   OR p_details IS NULL OR char_length(btrim(p_details)) NOT BETWEEN 1 AND 4000 THEN
  RAISE EXCEPTION 'invalid support request' USING ERRCODE='22023';
 END IF;
 SELECT person_id INTO actor FROM venture_data.people
  WHERE auth_subject=p_subject AND active AND eligible_until>clock_timestamp();
 IF actor IS NULL OR NOT EXISTS(SELECT FROM venture_data.organizations o WHERE o.org_id=p_org AND o.active) THEN
  RAISE EXCEPTION 'not permitted' USING ERRCODE='42501';
 END IF;
 IF (p_workspace='student' AND NOT EXISTS(SELECT FROM venture_data.enrollments e WHERE e.org_id=p_org AND e.person_id=actor AND e.active))
    OR (p_workspace='organisation' AND NOT EXISTS(SELECT FROM venture_data.org_members m WHERE m.org_id=p_org AND m.person_id=actor AND m.active)) THEN
  RAISE EXCEPTION 'not permitted' USING ERRCODE='42501';
 END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('support-create:'||p_ticket::text,0));
 SELECT * INTO prior FROM venture_data.support_requests WHERE ticket_id=p_ticket;
 IF FOUND THEN
  IF prior.requester_id<>actor OR prior.org_id<>p_org OR prior.workspace<>p_workspace OR prior.category<>p_category
    OR prior.title<>btrim(p_title) OR prior.details<>btrim(p_details) THEN
   RAISE EXCEPTION 'support request changed' USING ERRCODE='55000';
  END IF;
  RETURN jsonb_build_object('ticketId',prior.ticket_id,'state',prior.state,'version',prior.version,'replayed',true);
 END IF;
 INSERT INTO venture_data.support_requests(ticket_id,requester_id,org_id,workspace,category,title,details)
  VALUES(p_ticket,actor,p_org,p_workspace,p_category,btrim(p_title),btrim(p_details)) RETURNING * INTO result;
 INSERT INTO venture_audit.support_request_events(request_id,ticket_id,actor,action,previous_state,target_state,expected_version,result_version,response_fingerprint)
  VALUES(p_ticket,p_ticket,actor,'submitted',NULL,'open',0,1,md5(''));
 RETURN jsonb_build_object('ticketId',result.ticket_id,'state',result.state,'version',result.version,'replayed',false);
END $$;

CREATE FUNCTION venture_cmd.support_request_page(
 p_subject uuid,p_org uuid,p_workspace text,p_before timestamptz,p_before_ticket uuid
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid;
BEGIN
 IF p_subject IS NULL OR p_org IS NULL OR p_workspace IS NULL OR p_workspace NOT IN ('student','organisation') OR ((p_before IS NULL)<>(p_before_ticket IS NULL)) THEN
  RAISE EXCEPTION 'invalid support cursor' USING ERRCODE='22023';
 END IF;
 SELECT person_id INTO actor FROM venture_data.people WHERE auth_subject=p_subject AND active AND eligible_until>clock_timestamp();
 IF actor IS NULL OR NOT EXISTS(SELECT FROM venture_data.organizations o WHERE o.org_id=p_org AND o.active)
   OR (p_workspace='student' AND NOT EXISTS(SELECT FROM venture_data.enrollments e WHERE e.org_id=p_org AND e.person_id=actor AND e.active))
   OR (p_workspace='organisation' AND NOT EXISTS(SELECT FROM venture_data.org_members m WHERE m.org_id=p_org AND m.person_id=actor AND m.active)) THEN
  RAISE EXCEPTION 'not permitted' USING ERRCODE='42501';
 END IF;
 RETURN (WITH bounded AS MATERIALIZED(
  SELECT r.*,row_number() OVER(ORDER BY r.created_at DESC,r.ticket_id DESC) AS position
  FROM venture_data.support_requests r WHERE r.requester_id=actor AND r.org_id=p_org AND r.workspace=p_workspace
    AND (p_before IS NULL OR (r.created_at,r.ticket_id)<(p_before,p_before_ticket))
  ORDER BY r.created_at DESC,r.ticket_id DESC LIMIT 26
 ) SELECT jsonb_build_object(
  'requests',coalesce(jsonb_agg(jsonb_build_object('ticketId',ticket_id,'category',category,'title',title,'details',details,'state',state,'staffResponse',staff_response,'version',version,'createdAt',to_char(created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),'updatedAt',to_char(updated_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')) ORDER BY position) FILTER(WHERE position<=25),'[]'::jsonb),
  'nextAfter',CASE WHEN count(*)>25 THEN (SELECT jsonb_build_object('createdAt',to_char(created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),'ticketId',ticket_id) FROM bounded WHERE position=25) ELSE NULL END
 ) FROM bounded);
END $$;

REVOKE ALL ON FUNCTION venture_cmd.create_support_request(uuid,uuid,text,uuid,text,text,text),venture_cmd.support_request_page(uuid,uuid,text,timestamptz,uuid) FROM PUBLIC,anon,authenticated,venture_gateway,venture_worker;
GRANT EXECUTE ON FUNCTION venture_cmd.create_support_request(uuid,uuid,text,uuid,text,text,text),venture_cmd.support_request_page(uuid,uuid,text,timestamptz,uuid) TO venture_gateway;
COMMENT ON FUNCTION venture_cmd.create_support_request(uuid,uuid,text,uuid,text,text,text) IS 'venture synthetic scoped support intake 20270101110000';
COMMENT ON FUNCTION venture_cmd.support_request_page(uuid,uuid,text,timestamptz,uuid) IS 'venture synthetic scoped support request page 20270101110000';
RESET ROLE;
REVOKE CREATE ON SCHEMA venture_cmd FROM venture_support_requester;

GRANT USAGE,CREATE ON SCHEMA venture_cmd TO venture_support_admin;
SET LOCAL ROLE venture_support_admin;

CREATE FUNCTION venture_cmd.admin_support_request_page(p_subject uuid,p_before timestamptz,p_before_ticket uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid;
BEGIN
 IF p_subject IS NULL OR ((p_before IS NULL)<>(p_before_ticket IS NULL)) THEN RAISE EXCEPTION 'invalid support cursor' USING ERRCODE='22023'; END IF;
 SELECT p.person_id INTO actor FROM venture_data.people p JOIN venture_data.platform_admins a USING(person_id)
  WHERE p.auth_subject=p_subject AND p.active AND p.eligible_until>clock_timestamp() AND a.active;
 IF actor IS NULL THEN RAISE EXCEPTION 'not permitted' USING ERRCODE='42501'; END IF;
 PERFORM 1 FROM venture_data.people WHERE person_id=actor FOR SHARE;
 PERFORM 1 FROM venture_data.platform_admins WHERE person_id=actor FOR SHARE;
 IF NOT EXISTS(SELECT FROM venture_data.people p JOIN venture_data.platform_admins a USING(person_id)
  WHERE p.person_id=actor AND p.auth_subject=p_subject AND p.active AND p.eligible_until>clock_timestamp() AND a.active) THEN
  RAISE EXCEPTION 'not permitted' USING ERRCODE='42501';
 END IF;
 RETURN (WITH bounded AS MATERIALIZED(
  SELECT r.*,row_number() OVER(ORDER BY r.created_at DESC,r.ticket_id DESC) AS position
  FROM venture_data.support_requests r
  WHERE p_before IS NULL OR (r.created_at,r.ticket_id)<(p_before,p_before_ticket)
  ORDER BY r.created_at DESC,r.ticket_id DESC LIMIT 26
 ) SELECT jsonb_build_object(
  'requests',coalesce(jsonb_agg(jsonb_build_object('ticketId',ticket_id,'requesterId',requester_id,'organisationId',org_id,'workspace',workspace,'category',category,'title',title,'details',details,'state',state,'staffResponse',staff_response,'version',version,'createdAt',to_char(created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),'updatedAt',to_char(updated_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')) ORDER BY position) FILTER(WHERE position<=25),'[]'::jsonb),
  'nextAfter',CASE WHEN count(*)>25 THEN (SELECT jsonb_build_object('createdAt',to_char(created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),'ticketId',ticket_id) FROM bounded WHERE position=25) ELSE NULL END
 ) FROM bounded);
END $$;

CREATE FUNCTION venture_cmd.respond_support_request(
 p_subject uuid,p_ticket uuid,p_expected_version int,p_request uuid,p_state text,p_response text
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid; item venture_data.support_requests%ROWTYPE; prior venture_audit.support_request_events%ROWTYPE; fingerprint text;
BEGIN
 IF p_subject IS NULL OR p_ticket IS NULL OR p_expected_version IS NULL OR p_expected_version<1 OR p_request IS NULL
   OR p_state IS NULL OR p_state NOT IN ('in_progress','resolved') OR p_response IS NULL OR char_length(p_response)>2000 THEN
  RAISE EXCEPTION 'invalid support response' USING ERRCODE='22023';
 END IF;
 SELECT p.person_id INTO actor FROM venture_data.people p JOIN venture_data.platform_admins a USING(person_id)
  WHERE p.auth_subject=p_subject AND p.active AND p.eligible_until>clock_timestamp() AND a.active;
 IF actor IS NULL THEN RAISE EXCEPTION 'not permitted' USING ERRCODE='42501'; END IF;
 PERFORM 1 FROM venture_data.people WHERE person_id=actor FOR SHARE;
 PERFORM 1 FROM venture_data.platform_admins WHERE person_id=actor FOR SHARE;
 IF NOT EXISTS(SELECT FROM venture_data.people p JOIN venture_data.platform_admins a USING(person_id)
  WHERE p.person_id=actor AND p.auth_subject=p_subject AND p.active AND p.eligible_until>clock_timestamp() AND a.active) THEN
  RAISE EXCEPTION 'not permitted' USING ERRCODE='42501';
 END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('support-response:'||p_request::text,0));
 SELECT * INTO item FROM venture_data.support_requests WHERE ticket_id=p_ticket FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'not permitted' USING ERRCODE='42501'; END IF;
 fingerprint:=md5(p_response);
 SELECT * INTO prior FROM venture_audit.support_request_events WHERE request_id=p_request;
 IF FOUND THEN
  IF prior.ticket_id<>p_ticket OR prior.actor<>actor OR prior.action<>'responded' OR prior.expected_version<>p_expected_version
    OR prior.target_state<>p_state OR prior.response_fingerprint<>fingerprint THEN
   RAISE EXCEPTION 'support request changed' USING ERRCODE='55000';
  END IF;
  RETURN jsonb_build_object('ticketId',p_ticket,'state',prior.target_state,'version',prior.result_version,'replayed',true);
 END IF;
 IF item.version<>p_expected_version THEN RAISE EXCEPTION 'support request changed' USING ERRCODE='55000'; END IF;
 UPDATE venture_data.support_requests SET state=p_state,staff_response=btrim(p_response),response_by=CASE WHEN btrim(p_response)='' THEN NULL ELSE actor END,version=version+1,updated_at=clock_timestamp()
  WHERE ticket_id=p_ticket;
 INSERT INTO venture_audit.support_request_events(request_id,ticket_id,actor,action,previous_state,target_state,expected_version,result_version,response_fingerprint)
  VALUES(p_request,p_ticket,actor,'responded',item.state,p_state,p_expected_version,p_expected_version+1,fingerprint);
 RETURN jsonb_build_object('ticketId',p_ticket,'state',p_state,'version',p_expected_version+1,'replayed',false);
END $$;

REVOKE ALL ON FUNCTION venture_cmd.admin_support_request_page(uuid,timestamptz,uuid),venture_cmd.respond_support_request(uuid,uuid,int,uuid,text,text) FROM PUBLIC,anon,authenticated,venture_gateway,venture_worker;
GRANT EXECUTE ON FUNCTION venture_cmd.admin_support_request_page(uuid,timestamptz,uuid),venture_cmd.respond_support_request(uuid,uuid,int,uuid,text,text) TO venture_gateway;
COMMENT ON FUNCTION venture_cmd.admin_support_request_page(uuid,timestamptz,uuid) IS 'venture synthetic platform admin support queue 20270101110000';
COMMENT ON FUNCTION venture_cmd.respond_support_request(uuid,uuid,int,uuid,text,text) IS 'venture synthetic support response concurrency 20270101110000';
RESET ROLE;
REVOKE CREATE ON SCHEMA venture_cmd FROM venture_support_admin;
GRANT venture_support_requester,venture_support_admin TO CURRENT_USER WITH INHERIT FALSE,SET FALSE;
COMMIT;
