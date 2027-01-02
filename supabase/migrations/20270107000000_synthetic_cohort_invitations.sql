BEGIN;
SET LOCAL search_path=pg_catalog,pg_temp;

CREATE TABLE venture_data.cohort_invitations (
 org_id uuid NOT NULL,
 course_id uuid NOT NULL,
 cohort_id uuid NOT NULL,
 invitation_id uuid NOT NULL,
 intended_person_id uuid NOT NULL,
 token_hash bytea NOT NULL CHECK(octet_length(token_hash)=32),
 created_by uuid NOT NULL REFERENCES venture_data.people(person_id),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 expires_at timestamptz NOT NULL,
 accepted_by uuid REFERENCES venture_data.people(person_id),
 accepted_at timestamptz,
 revoked_at timestamptz,
 expected_cohort_version int NOT NULL CHECK(expected_cohort_version>0),
 request_id uuid NOT NULL,
 PRIMARY KEY(org_id,invitation_id),
 UNIQUE(token_hash),
 UNIQUE(org_id,request_id),
 FOREIGN KEY(org_id,course_id,cohort_id) REFERENCES venture_data.course_cohorts(org_id,course_id,cohort_id),
 FOREIGN KEY(org_id,intended_person_id) REFERENCES venture_data.org_members(org_id,person_id),
 FOREIGN KEY(org_id,course_id,intended_person_id) REFERENCES venture_data.enrollments(org_id,course_id,person_id),
 CHECK(isfinite(created_at) AND isfinite(expires_at) AND expires_at>created_at AND expires_at<=created_at+interval '7 days'),
 CHECK((accepted_by IS NULL)=(accepted_at IS NULL)),
 CHECK(accepted_by IS NULL OR accepted_by=intended_person_id),
 CHECK(accepted_at IS NULL OR revoked_at IS NULL)
);
CREATE TABLE venture_audit.cohort_invitation_events (
 event_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 org_id uuid NOT NULL,
 course_id uuid NOT NULL,
 cohort_id uuid NOT NULL,
 invitation_id uuid NOT NULL,
 actor uuid NOT NULL REFERENCES venture_data.people(person_id),
 action text NOT NULL CHECK(action IN('created','accepted','revoked','archive_invalidated')),
 request_id uuid,
 input jsonb NOT NULL,
 result jsonb NOT NULL,
 occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 FOREIGN KEY(org_id,invitation_id) REFERENCES venture_data.cohort_invitations(org_id,invitation_id)
);
CREATE UNIQUE INDEX cohort_invitation_event_request_idx
 ON venture_audit.cohort_invitation_events(org_id,request_id) WHERE request_id IS NOT NULL;

ALTER TABLE venture_data.cohort_invitations ENABLE ROW LEVEL SECURITY;
ALTER TABLE venture_data.cohort_invitations FORCE ROW LEVEL SECURITY;
ALTER TABLE venture_audit.cohort_invitation_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE venture_audit.cohort_invitation_events FORCE ROW LEVEL SECURITY;
REVOKE ALL ON venture_data.cohort_invitations,venture_audit.cohort_invitation_events FROM PUBLIC,anon,authenticated,venture_gateway,venture_worker;
GRANT SELECT,INSERT,UPDATE ON venture_data.cohort_invitations TO venture_enroller;
GRANT SELECT,INSERT ON venture_audit.cohort_invitation_events TO venture_enroller;
CREATE POLICY cohort_invitation_read ON venture_data.cohort_invitations FOR SELECT TO venture_enroller USING(true);
CREATE POLICY cohort_invitation_insert ON venture_data.cohort_invitations FOR INSERT TO venture_enroller WITH CHECK(true);
CREATE POLICY cohort_invitation_update ON venture_data.cohort_invitations FOR UPDATE TO venture_enroller USING(true) WITH CHECK(true);
CREATE POLICY cohort_invitation_event_read ON venture_audit.cohort_invitation_events FOR SELECT TO venture_enroller USING(true);
CREATE POLICY cohort_invitation_event_insert ON venture_audit.cohort_invitation_events FOR INSERT TO venture_enroller WITH CHECK(true);

GRANT venture_enroller TO CURRENT_USER WITH INHERIT FALSE,SET TRUE;
GRANT CREATE ON SCHEMA venture_cmd TO venture_enroller;
SET LOCAL ROLE venture_enroller;

CREATE FUNCTION venture_cmd.cohort_invitation_result(
 p_org uuid,p_course uuid,p_cohort uuid,p_invitation uuid,p_person uuid,
 p_expires timestamptz,p_accepted timestamptz,p_revoked timestamptz
) RETURNS jsonb LANGUAGE sql STABLE SET search_path=pg_catalog,pg_temp AS $$
 SELECT jsonb_build_object(
  'inviteId',p_invitation,'organisationId',p_org,'courseId',p_course,'cohortId',p_cohort,
  'cohortTitle',(SELECT c.title FROM venture_data.course_cohorts c WHERE c.org_id=p_org AND c.course_id=p_course AND c.cohort_id=p_cohort),
  'learnerId',p_person,'expiresAt',p_expires,'acceptedAt',p_accepted,
  'revokedAt',p_revoked,
  'status',CASE WHEN p_accepted IS NOT NULL THEN 'accepted' WHEN p_revoked IS NOT NULL THEN 'revoked'
   WHEN p_expires<=statement_timestamp() THEN 'expired' ELSE 'pending' END
 )
$$;
REVOKE ALL ON FUNCTION venture_cmd.cohort_invitation_result(uuid,uuid,uuid,uuid,uuid,timestamptz,timestamptz,timestamptz) FROM PUBLIC,anon,authenticated,venture_gateway,venture_worker;

CREATE FUNCTION venture_cmd.lock_cohort_invitee(p_subject uuid,p_org uuid,p_course uuid,p_person uuid) RETURNS uuid
LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid;
BEGIN
 SELECT person_id INTO actor FROM venture_data.people WHERE auth_subject=p_subject;
 IF actor IS NULL OR actor<>p_person THEN RAISE EXCEPTION 'invitation unavailable' USING ERRCODE='42501'; END IF;
 PERFORM 1 FROM venture_data.organizations WHERE org_id=p_org FOR SHARE;
 PERFORM 1 FROM venture_data.people WHERE person_id=actor FOR SHARE;
 PERFORM 1 FROM venture_data.org_members WHERE org_id=p_org AND person_id=actor FOR SHARE;
 PERFORM 1 FROM venture_data.enrollments WHERE org_id=p_org AND course_id=p_course AND person_id=actor FOR SHARE;
 PERFORM pg_advisory_xact_lock(hashtextextended(p_org::text||':'||p_course::text,636));
 RETURN actor;
END $$;
REVOKE ALL ON FUNCTION venture_cmd.lock_cohort_invitee(uuid,uuid,uuid,uuid) FROM PUBLIC,anon,authenticated,venture_gateway,venture_worker;

CREATE OR REPLACE FUNCTION venture_cmd.manage_course_cohort(p_subject uuid,p_org uuid,p_course uuid,p_cohort uuid,p_expected int,p_request uuid,p_action text,p_title text,p_learner uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid;head venture_data.course_cohorts;prior venture_audit.cohort_events;input jsonb;result jsonb;
 invite venture_data.cohort_invitations; invite_result jsonb;
BEGIN
 IF p_cohort IS NULL OR p_request IS NULL OR p_expected IS NULL OR p_expected<0 OR p_expected>=2147483647 OR p_action IS NULL OR p_action NOT IN('create','rename','archive','restore','add','remove')
  OR (p_action IN('create','rename') AND (p_title IS NULL OR char_length(btrim(p_title)) NOT BETWEEN 1 AND 120 OR p_learner IS NOT NULL))
  OR (p_action IN('add','remove') AND (p_learner IS NULL OR p_title IS NOT NULL)) OR (p_action IN('archive','restore') AND (p_title IS NOT NULL OR p_learner IS NOT NULL))
 THEN RAISE EXCEPTION 'invalid cohort command' USING ERRCODE='22023'; END IF;
 actor:=venture_cmd.lock_cohort_author(p_subject,p_org,p_course,p_learner);
 input:=jsonb_build_object('expectedVersion',p_expected,'action',p_action,'title',CASE WHEN p_title IS NULL THEN NULL ELSE btrim(p_title) END,'learnerId',p_learner);
 SELECT * INTO prior FROM venture_audit.cohort_events WHERE request_id=p_request;
 IF FOUND THEN
  IF (prior.org_id,prior.course_id,prior.cohort_id,prior.actor) IS DISTINCT FROM (p_org,p_course,p_cohort,actor) OR prior.input<>input THEN RAISE EXCEPTION 'cohort request conflict' USING ERRCODE='55000'; END IF;
  RETURN prior.result;
 END IF;
 IF p_action='create' THEN
  IF p_expected<>0 OR EXISTS(SELECT FROM venture_data.course_cohorts WHERE org_id=p_org AND cohort_id=p_cohort) THEN RAISE EXCEPTION 'cohort version conflict' USING ERRCODE='55000'; END IF;
  INSERT INTO venture_data.course_cohorts(org_id,course_id,cohort_id,title,created_by) VALUES(p_org,p_course,p_cohort,btrim(p_title),actor);
 ELSE
  SELECT * INTO head FROM venture_data.course_cohorts WHERE org_id=p_org AND course_id=p_course AND cohort_id=p_cohort FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'not permitted' USING ERRCODE='42501'; END IF;
  IF head.version<>p_expected OR (NOT head.active AND p_action<>'restore') OR (head.active AND p_action='restore') THEN RAISE EXCEPTION 'cohort version conflict' USING ERRCODE='55000'; END IF;
  IF p_action='add' THEN
   IF NOT EXISTS(SELECT FROM venture_data.people p JOIN venture_data.org_members m USING(person_id) JOIN venture_data.enrollments e USING(org_id,person_id)
    WHERE p.person_id=p_learner AND p.active AND p.eligible_until>clock_timestamp() AND m.org_id=p_org AND m.active AND e.course_id=p_course AND e.active)
   THEN RAISE EXCEPTION 'not permitted' USING ERRCODE='42501'; END IF;
   IF EXISTS(SELECT FROM venture_data.cohort_members WHERE org_id=p_org AND cohort_id=p_cohort AND person_id=p_learner) THEN RAISE EXCEPTION 'cohort membership conflict' USING ERRCODE='55000'; END IF;
   INSERT INTO venture_data.cohort_members(org_id,course_id,cohort_id,person_id) VALUES(p_org,p_course,p_cohort,p_learner);
  ELSIF p_action='remove' THEN
   DELETE FROM venture_data.cohort_members WHERE org_id=p_org AND cohort_id=p_cohort AND person_id=p_learner;
   IF NOT FOUND THEN RAISE EXCEPTION 'cohort membership conflict' USING ERRCODE='55000'; END IF;
  END IF;
  UPDATE venture_data.course_cohorts SET title=CASE WHEN p_action='rename' THEN btrim(p_title) ELSE title END,
   active=CASE WHEN p_action='archive' THEN false WHEN p_action='restore' THEN true ELSE active END,version=version+1 WHERE org_id=p_org AND cohort_id=p_cohort;
  IF p_action='archive' THEN
   FOR invite IN SELECT * FROM venture_data.cohort_invitations
    WHERE org_id=p_org AND course_id=p_course AND cohort_id=p_cohort AND accepted_at IS NULL AND revoked_at IS NULL AND expires_at>clock_timestamp()
    ORDER BY invitation_id FOR UPDATE
   LOOP
    UPDATE venture_data.cohort_invitations SET revoked_at=clock_timestamp()
     WHERE org_id=invite.org_id AND invitation_id=invite.invitation_id RETURNING * INTO invite;
    invite_result:=venture_cmd.cohort_invitation_result(invite.org_id,invite.course_id,invite.cohort_id,invite.invitation_id,
     invite.intended_person_id,invite.expires_at,invite.accepted_at,invite.revoked_at);
    INSERT INTO venture_audit.cohort_invitation_events(org_id,course_id,cohort_id,invitation_id,actor,action,input,result)
     VALUES(invite.org_id,invite.course_id,invite.cohort_id,invite.invitation_id,actor,'archive_invalidated',
      jsonb_build_object('cohortId',p_cohort,'archiveRequestId',p_request),invite_result);
   END LOOP;
  END IF;
 END IF;
 SELECT jsonb_build_object('cohortId',cohort_id,'title',title,'active',active,'version',version) INTO result FROM venture_data.course_cohorts WHERE org_id=p_org AND cohort_id=p_cohort;
 IF NOT EXISTS(SELECT FROM venture_data.people WHERE person_id=actor AND auth_subject=p_subject AND active AND eligible_until>clock_timestamp()) THEN RAISE EXCEPTION 'not permitted' USING ERRCODE='42501'; END IF;
 INSERT INTO venture_audit.cohort_events(request_id,org_id,course_id,cohort_id,actor,input,result) VALUES(p_request,p_org,p_course,p_cohort,actor,input,result);
 RETURN result;
END $$;

CREATE FUNCTION venture_cmd.create_cohort_invitation(
 p_subject uuid,p_org uuid,p_course uuid,p_cohort uuid,p_learner uuid,
 p_expected_cohort_version int,p_token_hash bytea,p_request_id uuid
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid; cohort venture_data.course_cohorts; prior venture_data.cohort_invitations;
 invitation uuid:=gen_random_uuid(); created_at_value timestamptz; expiry timestamptz; result jsonb; created uuid; request_input jsonb;
BEGIN
 IF p_cohort IS NULL OR p_learner IS NULL OR p_expected_cohort_version IS NULL OR p_expected_cohort_version<1
  OR p_token_hash IS NULL OR octet_length(p_token_hash)<>32 OR p_request_id IS NULL
 THEN RAISE EXCEPTION 'invalid cohort invitation' USING ERRCODE='22023'; END IF;
 actor:=venture_cmd.lock_cohort_author(p_subject,p_org,p_course,p_learner);
 request_input:=jsonb_build_object('expectedCohortVersion',p_expected_cohort_version,'learnerId',p_learner);
 SELECT * INTO prior FROM venture_data.cohort_invitations WHERE org_id=p_org AND request_id=p_request_id;
 IF FOUND THEN
  IF prior.course_id=p_course AND prior.cohort_id=p_cohort AND prior.intended_person_id=p_learner
   AND prior.created_by=actor AND prior.expected_cohort_version=p_expected_cohort_version
   AND prior.token_hash=p_token_hash
  THEN RETURN venture_cmd.cohort_invitation_result(prior.org_id,prior.course_id,prior.cohort_id,
   prior.invitation_id,prior.intended_person_id,prior.expires_at,prior.accepted_at,prior.revoked_at); END IF;
  RAISE EXCEPTION 'cohort invitation conflict' USING ERRCODE='55000';
 END IF;
 SELECT * INTO cohort FROM venture_data.course_cohorts
  WHERE org_id=p_org AND course_id=p_course AND cohort_id=p_cohort FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'not permitted' USING ERRCODE='42501'; END IF;
 IF cohort.version<>p_expected_cohort_version OR NOT cohort.active THEN
  RAISE EXCEPTION 'cohort invitation conflict' USING ERRCODE='55000';
 END IF;
 IF NOT EXISTS(
  SELECT FROM venture_data.people p JOIN venture_data.org_members m USING(person_id)
   JOIN venture_data.enrollments e USING(org_id,person_id)
  WHERE p.person_id=p_learner AND p.active AND p.eligible_until>clock_timestamp()
   AND m.org_id=p_org AND m.active AND e.course_id=p_course AND e.active
 ) OR EXISTS(SELECT FROM venture_data.cohort_members WHERE org_id=p_org AND course_id=p_course AND cohort_id=p_cohort AND person_id=p_learner)
 THEN RAISE EXCEPTION 'cohort invitation conflict' USING ERRCODE='55000'; END IF;
 IF EXISTS(SELECT FROM venture_data.cohort_invitations i WHERE i.org_id=p_org AND i.course_id=p_course
  AND i.cohort_id=p_cohort AND i.intended_person_id=p_learner AND i.accepted_at IS NULL AND i.revoked_at IS NULL
  AND i.expires_at>clock_timestamp()) OR EXISTS(SELECT FROM venture_data.cohort_invitations WHERE token_hash=p_token_hash)
 THEN RAISE EXCEPTION 'cohort invitation conflict' USING ERRCODE='55000'; END IF;
 created_at_value:=clock_timestamp();
 expiry:=created_at_value+interval '7 days';
 BEGIN
  INSERT INTO venture_data.cohort_invitations(org_id,course_id,cohort_id,invitation_id,intended_person_id,token_hash,
   created_by,created_at,expires_at,expected_cohort_version,request_id)
  VALUES(p_org,p_course,p_cohort,invitation,p_learner,p_token_hash,actor,created_at_value,expiry,p_expected_cohort_version,p_request_id)
  RETURNING invitation_id INTO created;
 EXCEPTION WHEN unique_violation THEN
  SELECT * INTO prior FROM venture_data.cohort_invitations WHERE org_id=p_org AND request_id=p_request_id;
  IF FOUND AND prior.course_id=p_course AND prior.cohort_id=p_cohort AND prior.intended_person_id=p_learner
   AND prior.created_by=actor AND prior.expected_cohort_version=p_expected_cohort_version AND prior.token_hash=p_token_hash
  THEN RETURN venture_cmd.cohort_invitation_result(prior.org_id,prior.course_id,prior.cohort_id,
   prior.invitation_id,prior.intended_person_id,prior.expires_at,prior.accepted_at,prior.revoked_at); END IF;
  RAISE EXCEPTION 'cohort invitation conflict' USING ERRCODE='55000';
 END;
 result:=venture_cmd.cohort_invitation_result(p_org,p_course,p_cohort,created,p_learner,expiry,NULL,NULL);
 INSERT INTO venture_audit.cohort_invitation_events(org_id,course_id,cohort_id,invitation_id,actor,action,request_id,input,result)
 VALUES(p_org,p_course,p_cohort,created,actor,'created',p_request_id,request_input,result);
 RETURN result;
END $$;

CREATE FUNCTION venture_cmd.cohort_invitation_page(
 p_subject uuid,p_org uuid,p_course uuid,p_cohort uuid,p_after uuid
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE result jsonb;
BEGIN
 PERFORM venture_cmd.lock_cohort_author(p_subject,p_org,p_course,NULL);
 IF NOT EXISTS(SELECT FROM venture_data.course_cohorts WHERE org_id=p_org AND course_id=p_course AND cohort_id=p_cohort)
 THEN RAISE EXCEPTION 'not permitted' USING ERRCODE='42501'; END IF;
 WITH bounded AS MATERIALIZED(
  SELECT i.*,row_number() OVER(ORDER BY i.invitation_id) AS position
  FROM venture_data.cohort_invitations i
  WHERE i.org_id=p_org AND i.course_id=p_course AND i.cohort_id=p_cohort
   AND (p_after IS NULL OR i.invitation_id>p_after)
  ORDER BY i.invitation_id LIMIT 26
 ), page AS(
  SELECT b.*,venture_cmd.cohort_invitation_result(b.org_id,b.course_id,b.cohort_id,b.invitation_id,
   b.intended_person_id,b.expires_at,b.accepted_at,b.revoked_at) AS safe_result FROM bounded b
 )
 SELECT jsonb_build_object('invitations',coalesce(jsonb_agg(safe_result ORDER BY position) FILTER(WHERE position<=25),'[]'::jsonb),
  'nextAfter',max(invitation_id::text) FILTER(WHERE position=25 AND (SELECT count(*) FROM page)>25)) INTO result FROM page;
 RETURN result;
END $$;

CREATE FUNCTION venture_cmd.revoke_cohort_invitation(
 p_subject uuid,p_org uuid,p_course uuid,p_cohort uuid,p_invitation uuid,p_request_id uuid
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid; learner uuid; invite venture_data.cohort_invitations; prior venture_audit.cohort_invitation_events; result jsonb;
BEGIN
 IF p_invitation IS NULL OR p_request_id IS NULL THEN RAISE EXCEPTION 'invalid cohort invitation' USING ERRCODE='22023'; END IF;
 SELECT intended_person_id INTO learner FROM venture_data.cohort_invitations
  WHERE org_id=p_org AND course_id=p_course AND cohort_id=p_cohort AND invitation_id=p_invitation;
 IF NOT FOUND THEN RAISE EXCEPTION 'not permitted' USING ERRCODE='42501'; END IF;
 actor:=venture_cmd.lock_cohort_author(p_subject,p_org,p_course,learner);
 SELECT * INTO prior FROM venture_audit.cohort_invitation_events WHERE org_id=p_org AND request_id=p_request_id;
 IF FOUND THEN
  IF prior.course_id=p_course AND prior.cohort_id=p_cohort AND prior.invitation_id=p_invitation
   AND prior.actor=actor AND prior.action='revoked'
  THEN RETURN prior.result; END IF;
  RAISE EXCEPTION 'cohort invitation conflict' USING ERRCODE='55000';
 END IF;
 SELECT * INTO invite FROM venture_data.cohort_invitations
  WHERE org_id=p_org AND course_id=p_course AND cohort_id=p_cohort AND invitation_id=p_invitation FOR UPDATE;
 IF NOT FOUND OR invite.intended_person_id<>learner THEN RAISE EXCEPTION 'not permitted' USING ERRCODE='42501'; END IF;
 IF invite.accepted_at IS NOT NULL OR invite.revoked_at IS NOT NULL OR invite.expires_at<=clock_timestamp()
 THEN RAISE EXCEPTION 'cohort invitation conflict' USING ERRCODE='55000'; END IF;
 UPDATE venture_data.cohort_invitations SET revoked_at=clock_timestamp()
  WHERE org_id=p_org AND invitation_id=p_invitation RETURNING * INTO invite;
 result:=venture_cmd.cohort_invitation_result(invite.org_id,invite.course_id,invite.cohort_id,invite.invitation_id,
  invite.intended_person_id,invite.expires_at,invite.accepted_at,invite.revoked_at);
 INSERT INTO venture_audit.cohort_invitation_events(org_id,course_id,cohort_id,invitation_id,actor,action,request_id,input,result)
 VALUES(p_org,p_course,p_cohort,p_invitation,actor,'revoked',p_request_id,jsonb_build_object('invitationId',p_invitation),result);
 RETURN result;
END $$;

CREATE FUNCTION venture_cmd.accept_cohort_invitation(p_subject uuid,p_token_hash bytea) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid; invite venture_data.cohort_invitations; group_row venture_data.course_cohorts;
 inserted uuid; result jsonb; prior_result jsonb;
BEGIN
 IF p_token_hash IS NULL OR octet_length(p_token_hash)<>32 THEN RAISE EXCEPTION 'invitation unavailable' USING ERRCODE='42501'; END IF;
 SELECT * INTO invite FROM venture_data.cohort_invitations WHERE token_hash=p_token_hash;
 IF NOT FOUND THEN RAISE EXCEPTION 'invitation unavailable' USING ERRCODE='42501'; END IF;
 SELECT person_id INTO actor FROM venture_data.people WHERE auth_subject=p_subject;
 IF actor IS NULL OR actor<>invite.intended_person_id THEN RAISE EXCEPTION 'invitation unavailable' USING ERRCODE='42501'; END IF;
 PERFORM venture_cmd.lock_cohort_invitee(p_subject,invite.org_id,invite.course_id,invite.intended_person_id);
 SELECT * INTO invite FROM venture_data.cohort_invitations
  WHERE org_id=invite.org_id AND invitation_id=invite.invitation_id AND token_hash=p_token_hash FOR UPDATE;
 IF NOT FOUND OR invite.intended_person_id<>actor THEN RAISE EXCEPTION 'invitation unavailable' USING ERRCODE='42501'; END IF;
 IF NOT EXISTS(SELECT FROM venture_data.people p JOIN venture_data.organizations o ON o.org_id=invite.org_id
  JOIN venture_data.org_members m ON m.org_id=o.org_id AND m.person_id=p.person_id
  JOIN venture_data.enrollments e ON e.org_id=o.org_id AND e.course_id=invite.course_id AND e.person_id=p.person_id
  WHERE p.person_id=actor AND p.auth_subject=p_subject AND p.active AND p.eligible_until>clock_timestamp()
   AND o.active AND m.active AND e.active)
 THEN RAISE EXCEPTION 'invitation unavailable' USING ERRCODE='42501'; END IF;
 IF invite.accepted_at IS NOT NULL THEN
  IF invite.accepted_by=actor THEN
   SELECT e.result INTO prior_result FROM venture_audit.cohort_invitation_events e
    WHERE e.org_id=invite.org_id AND e.invitation_id=invite.invitation_id AND e.action='accepted'
    ORDER BY e.occurred_at LIMIT 1;
   IF prior_result IS NOT NULL THEN RETURN prior_result; END IF;
   RETURN venture_cmd.cohort_invitation_result(invite.org_id,invite.course_id,invite.cohort_id,invite.invitation_id,
    invite.intended_person_id,invite.expires_at,invite.accepted_at,invite.revoked_at);
  END IF;
  RAISE EXCEPTION 'invitation unavailable' USING ERRCODE='42501';
 END IF;
 IF invite.revoked_at IS NOT NULL OR invite.expires_at<=clock_timestamp()
 THEN RAISE EXCEPTION 'invitation unavailable' USING ERRCODE='42501'; END IF;
 SELECT * INTO group_row FROM venture_data.course_cohorts
  WHERE org_id=invite.org_id AND course_id=invite.course_id AND cohort_id=invite.cohort_id FOR UPDATE;
 IF NOT FOUND OR NOT group_row.active THEN RAISE EXCEPTION 'invitation unavailable' USING ERRCODE='42501'; END IF;
 INSERT INTO venture_data.cohort_members(org_id,course_id,cohort_id,person_id)
  VALUES(invite.org_id,invite.course_id,invite.cohort_id,actor)
  ON CONFLICT(org_id,cohort_id,person_id) DO NOTHING RETURNING person_id INTO inserted;
 IF inserted IS NOT NULL THEN
  IF group_row.version>=2147483647 THEN RAISE EXCEPTION 'cohort version exhausted' USING ERRCODE='22003'; END IF;
  UPDATE venture_data.course_cohorts SET version=version+1
   WHERE org_id=invite.org_id AND course_id=invite.course_id AND cohort_id=invite.cohort_id;
 END IF;
 UPDATE venture_data.cohort_invitations SET accepted_by=actor,accepted_at=clock_timestamp()
  WHERE org_id=invite.org_id AND invitation_id=invite.invitation_id RETURNING * INTO invite;
 result:=venture_cmd.cohort_invitation_result(invite.org_id,invite.course_id,invite.cohort_id,invite.invitation_id,
  invite.intended_person_id,invite.expires_at,invite.accepted_at,invite.revoked_at);
 INSERT INTO venture_audit.cohort_invitation_events(org_id,course_id,cohort_id,invitation_id,actor,action,input,result)
 VALUES(invite.org_id,invite.course_id,invite.cohort_id,invite.invitation_id,actor,'accepted',
  jsonb_build_object('invitationId',invite.invitation_id),result);
 RETURN result;
END $$;

REVOKE ALL ON FUNCTION venture_cmd.create_cohort_invitation(uuid,uuid,uuid,uuid,uuid,int,bytea,uuid),
 venture_cmd.cohort_invitation_page(uuid,uuid,uuid,uuid,uuid),venture_cmd.revoke_cohort_invitation(uuid,uuid,uuid,uuid,uuid,uuid),
 venture_cmd.accept_cohort_invitation(uuid,bytea) FROM PUBLIC,anon,authenticated,venture_worker;
GRANT EXECUTE ON FUNCTION venture_cmd.create_cohort_invitation(uuid,uuid,uuid,uuid,uuid,int,bytea,uuid),
 venture_cmd.cohort_invitation_page(uuid,uuid,uuid,uuid,uuid),venture_cmd.revoke_cohort_invitation(uuid,uuid,uuid,uuid,uuid,uuid),
 venture_cmd.accept_cohort_invitation(uuid,bytea) TO venture_gateway;
COMMENT ON FUNCTION venture_cmd.create_cohort_invitation(uuid,uuid,uuid,uuid,uuid,int,bytea,uuid) IS 'venture synthetic cohort invitation create 20270107000000';
RESET ROLE;
REVOKE CREATE ON SCHEMA venture_cmd FROM venture_enroller;
GRANT venture_enroller TO CURRENT_USER WITH INHERIT FALSE,SET FALSE;
COMMENT ON TABLE venture_data.cohort_invitations IS 'venture synthetic cohort invitations 20270107000000';
COMMENT ON TABLE venture_audit.cohort_invitation_events IS 'venture synthetic cohort invitation audit 20270107000000';
COMMIT;
