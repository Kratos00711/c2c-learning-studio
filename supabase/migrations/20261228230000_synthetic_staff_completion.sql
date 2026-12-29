BEGIN;
SET LOCAL search_path=pg_catalog,pg_temp;
GRANT SELECT ON venture_data.org_members,venture_data.course_staff TO venture_completion;
CREATE POLICY completion_staff_member_read ON venture_data.org_members FOR SELECT TO venture_completion USING(true);
CREATE POLICY completion_staff_assignment_read ON venture_data.course_staff FOR SELECT TO venture_completion USING(true);
GRANT UPDATE(active) ON venture_data.org_members TO venture_completion;
GRANT UPDATE(can_grade) ON venture_data.course_staff TO venture_completion;
CREATE POLICY completion_staff_member_lock ON venture_data.org_members FOR UPDATE TO venture_completion USING(true) WITH CHECK(false);
CREATE POLICY completion_staff_assignment_lock ON venture_data.course_staff FOR UPDATE TO venture_completion USING(true) WITH CHECK(false);
GRANT venture_completion TO CURRENT_USER WITH INHERIT FALSE,SET TRUE;
GRANT CREATE ON SCHEMA venture_cmd TO venture_completion;
SET LOCAL ROLE venture_completion;

CREATE FUNCTION venture_cmd.lock_completion_staff(p_subject uuid,p_org uuid,p_course uuid,p_learner uuid) RETURNS uuid
LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid;
BEGIN
 SELECT person_id INTO actor FROM venture_data.people WHERE auth_subject=p_subject;
 IF actor IS NULL OR actor=p_learner THEN RAISE EXCEPTION 'not permitted' USING ERRCODE='42501'; END IF;
 PERFORM 1 FROM venture_data.organizations WHERE org_id=p_org FOR SHARE;
 PERFORM 1 FROM venture_data.people WHERE person_id IN(actor,p_learner) ORDER BY person_id FOR SHARE;
 PERFORM 1 FROM venture_data.org_members WHERE org_id=p_org AND person_id=actor FOR SHARE;
 PERFORM 1 FROM venture_data.course_staff WHERE org_id=p_org AND course_id=p_course AND person_id=actor FOR SHARE;
 IF p_learner IS NOT NULL THEN PERFORM 1 FROM venture_data.enrollments WHERE org_id=p_org AND course_id=p_course AND person_id=p_learner FOR SHARE; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(p_org::text||':'||p_course::text,630));
 IF NOT EXISTS(SELECT FROM venture_data.people p JOIN venture_data.org_members m USING(person_id)
  JOIN venture_data.organizations o USING(org_id) JOIN venture_data.course_staff s USING(org_id,person_id)
  WHERE p.person_id=actor AND p.auth_subject=p_subject AND p.active AND p.eligible_until>clock_timestamp()
   AND m.org_id=p_org AND m.active AND o.active AND s.course_id=p_course AND s.can_grade)
 THEN RAISE EXCEPTION 'not permitted' USING ERRCODE='42501'; END IF;
 IF p_learner IS NOT NULL AND NOT EXISTS(SELECT FROM venture_data.people p JOIN venture_data.enrollments e USING(person_id)
  WHERE p.person_id=p_learner AND p.active AND p.eligible_until>clock_timestamp() AND e.org_id=p_org AND e.course_id=p_course AND e.active)
 THEN RAISE EXCEPTION 'not permitted' USING ERRCODE='42501'; END IF;
 RETURN actor;
END $$;
REVOKE ALL ON FUNCTION venture_cmd.lock_completion_staff(uuid,uuid,uuid,uuid) FROM PUBLIC,anon,authenticated,venture_gateway,venture_worker;

CREATE FUNCTION venture_cmd.staff_completion_learners(p_subject uuid,p_org uuid,p_course uuid,p_after uuid,p_prefix text,p_status text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid; head int; lower_id uuid; upper_id uuid; result jsonb;
BEGIN
 actor:=venture_cmd.lock_completion_staff(p_subject,p_org,p_course,NULL);
 IF p_prefix IS NULL OR p_prefix!~'^[0-9a-f]{0,32}$' OR p_status IS NULL OR p_status NOT IN('all','current','older','none')
 THEN RAISE EXCEPTION 'invalid completion filter' USING ERRCODE='22023'; END IF;
 lower_id:=rpad(p_prefix,32,'0')::uuid; upper_id:=rpad(p_prefix,32,'f')::uuid;
 SELECT coalesce(max(version),0) INTO head FROM venture_data.course_completion_policies WHERE org_id=p_org AND course_id=p_course;
 WITH bounded AS(
  SELECT e.person_id,issued.policy_version,issued.issued_at
  FROM venture_data.enrollments e JOIN venture_data.people p USING(person_id)
  LEFT JOIN LATERAL(SELECT r.policy_version,r.issued_at FROM venture_data.course_completion_records r
   WHERE r.org_id=e.org_id AND r.course_id=e.course_id AND r.person_id=e.person_id ORDER BY r.policy_version DESC LIMIT 1) issued ON true
  WHERE e.org_id=p_org AND e.course_id=p_course AND e.active AND p.active AND p.eligible_until>clock_timestamp() AND e.person_id<>actor
   AND e.person_id BETWEEN lower_id AND upper_id AND (p_after IS NULL OR e.person_id>p_after)
   AND (p_status='all' OR (p_status='current' AND issued.policy_version=head) OR (p_status='older' AND issued.policy_version<head) OR (p_status='none' AND issued.policy_version IS NULL))
  ORDER BY e.person_id LIMIT 26
 ),page AS(SELECT *,row_number() OVER(ORDER BY person_id) AS position FROM bounded)
 SELECT jsonb_build_object('currentPolicyVersion',nullif(head,0),
  'learners',coalesce(jsonb_agg(jsonb_build_object('learnerId',person_id,'latestIssuedVersion',policy_version,'latestIssuedAt',issued_at,
   'hasCurrentPolicyRecord',coalesce(policy_version=head,false)) ORDER BY position) FILTER(WHERE position<=25),'[]'::jsonb),
  'nextAfter',max(person_id::text) FILTER(WHERE position=25 AND (SELECT count(*) FROM page)>25)) INTO result FROM page;
 PERFORM venture_cmd.lock_completion_staff(p_subject,p_org,p_course,NULL);
 RETURN result;
END $$;

CREATE FUNCTION venture_cmd.staff_completion_status(p_subject uuid,p_org uuid,p_course uuid,p_learner uuid,p_expected int) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE evaluation jsonb; issued jsonb; head int;
BEGIN
 IF p_learner IS NULL THEN RAISE EXCEPTION 'invalid learner' USING ERRCODE='22023'; END IF;
 PERFORM venture_cmd.lock_completion_staff(p_subject,p_org,p_course,p_learner);
 IF p_expected IS NULL OR p_expected<1 THEN RAISE EXCEPTION 'invalid version' USING ERRCODE='22023'; END IF;
 SELECT coalesce(max(version),0) INTO head FROM venture_data.course_completion_policies WHERE org_id=p_org AND course_id=p_course;
 IF head<>p_expected THEN RAISE EXCEPTION 'completion policy changed' USING ERRCODE='P6321'; END IF;
 evaluation:=venture_cmd.evaluate_completion_evidence(p_org,p_course,p_learner,p_expected);
 PERFORM venture_cmd.lock_completion_staff(p_subject,p_org,p_course,p_learner);
 SELECT snapshot INTO issued FROM venture_data.course_completion_records WHERE org_id=p_org AND course_id=p_course AND person_id=p_learner AND policy_version=p_expected;
 RETURN jsonb_build_object('learnerId',p_learner,'record',issued,'evaluation',evaluation,'isCurrentPolicy',true);
END $$;

CREATE FUNCTION venture_cmd.staff_completion_record(p_subject uuid,p_org uuid,p_course uuid,p_learner uuid,p_version int) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE evaluation jsonb; issued jsonb; head int;
BEGIN
 IF p_learner IS NULL THEN RAISE EXCEPTION 'invalid learner' USING ERRCODE='22023'; END IF;
 PERFORM venture_cmd.lock_completion_staff(p_subject,p_org,p_course,p_learner);
 IF p_version IS NULL OR p_version<1 THEN RAISE EXCEPTION 'invalid version' USING ERRCODE='22023'; END IF;
 SELECT snapshot INTO issued FROM venture_data.course_completion_records WHERE org_id=p_org AND course_id=p_course AND person_id=p_learner AND policy_version=p_version;
 IF issued IS NULL THEN RETURN NULL; END IF;
 evaluation:=venture_cmd.evaluate_completion_evidence(p_org,p_course,p_learner,p_version);
 PERFORM venture_cmd.lock_completion_staff(p_subject,p_org,p_course,p_learner);
 SELECT max(version) INTO head FROM venture_data.course_completion_policies WHERE org_id=p_org AND course_id=p_course;
 RETURN jsonb_build_object('learnerId',p_learner,'record',issued,'evaluation',evaluation,'isCurrentPolicy',head=p_version);
END $$;

CREATE FUNCTION venture_cmd.staff_completion_history(p_subject uuid,p_org uuid,p_course uuid,p_learner uuid,p_before int) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE result jsonb;
BEGIN
 IF p_learner IS NULL THEN RAISE EXCEPTION 'invalid learner' USING ERRCODE='22023'; END IF;
 PERFORM venture_cmd.lock_completion_staff(p_subject,p_org,p_course,p_learner);
 IF p_before IS NOT NULL AND p_before<1 THEN RAISE EXCEPTION 'invalid cursor' USING ERRCODE='22023'; END IF;
 WITH bounded AS(SELECT record_id,policy_version,issued_at FROM venture_data.course_completion_records WHERE org_id=p_org AND course_id=p_course AND person_id=p_learner
  AND (p_before IS NULL OR policy_version<p_before) ORDER BY policy_version DESC LIMIT 21),page AS(SELECT *,row_number() OVER(ORDER BY policy_version DESC) AS position FROM bounded)
 SELECT jsonb_build_object('records',coalesce(jsonb_agg(jsonb_build_object('recordId',record_id,'policyVersion',policy_version,'issuedAt',issued_at) ORDER BY position) FILTER(WHERE position<=20),'[]'::jsonb),
  'nextBeforeVersion',CASE WHEN count(*)>20 THEN min(policy_version) FILTER(WHERE position<=20) END) INTO result FROM page;
 PERFORM venture_cmd.lock_completion_staff(p_subject,p_org,p_course,p_learner);
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION venture_cmd.staff_completion_learners(uuid,uuid,uuid,uuid,text,text),venture_cmd.staff_completion_status(uuid,uuid,uuid,uuid,int),venture_cmd.staff_completion_record(uuid,uuid,uuid,uuid,int),venture_cmd.staff_completion_history(uuid,uuid,uuid,uuid,int) FROM PUBLIC,anon,authenticated,venture_worker;
GRANT EXECUTE ON FUNCTION venture_cmd.staff_completion_learners(uuid,uuid,uuid,uuid,text,text),venture_cmd.staff_completion_status(uuid,uuid,uuid,uuid,int),venture_cmd.staff_completion_record(uuid,uuid,uuid,uuid,int),venture_cmd.staff_completion_history(uuid,uuid,uuid,uuid,int) TO venture_gateway;
COMMENT ON FUNCTION venture_cmd.staff_completion_learners(uuid,uuid,uuid,uuid,text,text) IS 'venture synthetic staff completion 20261228230000';
RESET ROLE;
REVOKE CREATE ON SCHEMA venture_cmd FROM venture_completion;
GRANT venture_completion TO CURRENT_USER WITH INHERIT FALSE,SET FALSE;
COMMIT;
