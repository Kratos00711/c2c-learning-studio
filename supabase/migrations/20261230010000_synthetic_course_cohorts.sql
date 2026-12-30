BEGIN;
SET LOCAL search_path=pg_catalog,pg_temp;
CREATE TABLE venture_data.course_cohorts(
 org_id uuid NOT NULL,course_id uuid NOT NULL,cohort_id uuid NOT NULL,title text NOT NULL CHECK(char_length(btrim(title)) BETWEEN 1 AND 120),
 active boolean NOT NULL DEFAULT true,version integer NOT NULL DEFAULT 1 CHECK(version>0),created_by uuid NOT NULL REFERENCES venture_data.people(person_id),created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(org_id,cohort_id),UNIQUE(org_id,course_id,cohort_id),FOREIGN KEY(org_id,course_id) REFERENCES venture_data.courses);
CREATE TABLE venture_data.cohort_members(
 org_id uuid NOT NULL,course_id uuid NOT NULL,cohort_id uuid NOT NULL,person_id uuid NOT NULL,added_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(org_id,cohort_id,person_id),FOREIGN KEY(org_id,course_id,cohort_id) REFERENCES venture_data.course_cohorts(org_id,course_id,cohort_id),
 FOREIGN KEY(org_id,course_id,person_id) REFERENCES venture_data.enrollments);
CREATE TABLE venture_audit.cohort_events(
 request_id uuid PRIMARY KEY,org_id uuid NOT NULL,course_id uuid NOT NULL,cohort_id uuid NOT NULL,actor uuid NOT NULL REFERENCES venture_data.people(person_id),
 input jsonb NOT NULL,result jsonb NOT NULL,occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 FOREIGN KEY(org_id,course_id,cohort_id) REFERENCES venture_data.course_cohorts(org_id,course_id,cohort_id));
ALTER TABLE venture_data.course_cohorts ENABLE ROW LEVEL SECURITY;
ALTER TABLE venture_data.course_cohorts FORCE ROW LEVEL SECURITY;
ALTER TABLE venture_data.cohort_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE venture_data.cohort_members FORCE ROW LEVEL SECURITY;
ALTER TABLE venture_audit.cohort_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE venture_audit.cohort_events FORCE ROW LEVEL SECURITY;
REVOKE ALL ON venture_data.course_cohorts,venture_data.cohort_members,venture_audit.cohort_events FROM PUBLIC,anon,authenticated,venture_gateway,venture_worker;
GRANT SELECT,INSERT,UPDATE ON venture_data.course_cohorts TO venture_enroller;
GRANT SELECT,INSERT,DELETE ON venture_data.cohort_members TO venture_enroller;
GRANT SELECT,INSERT ON venture_audit.cohort_events TO venture_enroller;
CREATE POLICY cohort_manager_read ON venture_data.course_cohorts FOR SELECT TO venture_enroller USING(true);
CREATE POLICY cohort_manager_insert ON venture_data.course_cohorts FOR INSERT TO venture_enroller WITH CHECK(true);
CREATE POLICY cohort_manager_update ON venture_data.course_cohorts FOR UPDATE TO venture_enroller USING(true) WITH CHECK(true);
CREATE POLICY cohort_member_read ON venture_data.cohort_members FOR SELECT TO venture_enroller USING(true);
CREATE POLICY cohort_member_insert ON venture_data.cohort_members FOR INSERT TO venture_enroller WITH CHECK(true);
CREATE POLICY cohort_member_delete ON venture_data.cohort_members FOR DELETE TO venture_enroller USING(true);
CREATE POLICY cohort_audit_read ON venture_audit.cohort_events FOR SELECT TO venture_enroller USING(true);
CREATE POLICY cohort_audit_insert ON venture_audit.cohort_events FOR INSERT TO venture_enroller WITH CHECK(true);
GRANT UPDATE(active) ON venture_data.enrollments TO venture_enroller;
CREATE POLICY cohort_enrollment_lock ON venture_data.enrollments FOR UPDATE TO venture_enroller USING(true) WITH CHECK(false);
GRANT venture_enroller TO CURRENT_USER WITH INHERIT FALSE,SET TRUE;
GRANT CREATE ON SCHEMA venture_cmd TO venture_enroller;
SET LOCAL ROLE venture_enroller;
CREATE FUNCTION venture_cmd.lock_cohort_author(p_subject uuid,p_org uuid,p_course uuid,p_learner uuid) RETURNS uuid
LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid;
BEGIN
 SELECT person_id INTO actor FROM venture_data.people WHERE auth_subject=p_subject;
 IF actor IS NULL THEN RAISE EXCEPTION 'not permitted' USING ERRCODE='42501'; END IF;
 PERFORM 1 FROM venture_data.organizations WHERE org_id=p_org FOR SHARE;
 PERFORM 1 FROM venture_data.people WHERE person_id IN(actor,p_learner) ORDER BY person_id FOR SHARE;
 PERFORM 1 FROM venture_data.org_members WHERE org_id=p_org AND person_id IN(actor,p_learner) ORDER BY person_id FOR SHARE;
 PERFORM 1 FROM venture_data.course_staff WHERE org_id=p_org AND course_id=p_course AND person_id=actor FOR SHARE;
 IF p_learner IS NOT NULL THEN PERFORM 1 FROM venture_data.enrollments WHERE org_id=p_org AND course_id=p_course AND person_id=p_learner FOR SHARE; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(p_org::text||':'||p_course::text,636));
 IF NOT EXISTS(SELECT FROM venture_data.people p JOIN venture_data.org_members m USING(person_id) JOIN venture_data.organizations o USING(org_id)
  JOIN venture_data.course_staff s USING(org_id,person_id) WHERE p.person_id=actor AND p.auth_subject=p_subject AND p.active AND p.eligible_until>clock_timestamp()
  AND m.org_id=p_org AND m.active AND m.can_author AND o.active AND s.course_id=p_course)
 THEN RAISE EXCEPTION 'not permitted' USING ERRCODE='42501'; END IF;
 RETURN actor;
END $$;
REVOKE ALL ON FUNCTION venture_cmd.lock_cohort_author(uuid,uuid,uuid,uuid) FROM PUBLIC,anon,authenticated,venture_gateway,venture_worker;
CREATE FUNCTION venture_cmd.course_cohort_page(p_subject uuid,p_org uuid,p_course uuid,p_after uuid,p_status text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid;result jsonb;
BEGIN
 actor:=venture_cmd.lock_cohort_author(p_subject,p_org,p_course,NULL);
 IF p_status IS NULL OR p_status NOT IN('all','active','archived') THEN RAISE EXCEPTION 'invalid cohort filter' USING ERRCODE='22023'; END IF;
 WITH bounded AS MATERIALIZED(SELECT * FROM venture_data.course_cohorts WHERE org_id=p_org AND course_id=p_course AND (p_after IS NULL OR cohort_id>p_after)
  AND (p_status='all' OR active=(p_status='active')) ORDER BY cohort_id LIMIT 26),page AS(SELECT *,row_number() OVER(ORDER BY cohort_id) AS position FROM bounded)
 SELECT jsonb_build_object('cohorts',coalesce(jsonb_agg(jsonb_build_object('cohortId',cohort_id,'title',title,'active',active,'version',version) ORDER BY position) FILTER(WHERE position<=25),'[]'::jsonb),
  'nextAfter',max(cohort_id::text) FILTER(WHERE position=25 AND (SELECT count(*) FROM page)>25)) INTO result FROM page;
 IF NOT EXISTS(SELECT FROM venture_data.people WHERE person_id=actor AND auth_subject=p_subject AND active AND eligible_until>clock_timestamp()) THEN RAISE EXCEPTION 'not permitted' USING ERRCODE='42501'; END IF;
 RETURN result;
END $$;
CREATE FUNCTION venture_cmd.course_cohort_members(p_subject uuid,p_org uuid,p_course uuid,p_cohort uuid,p_after uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid;result jsonb;cohort jsonb;
BEGIN
 actor:=venture_cmd.lock_cohort_author(p_subject,p_org,p_course,NULL);
 SELECT jsonb_build_object('cohortId',cohort_id,'title',title,'active',active,'version',version) INTO cohort FROM venture_data.course_cohorts WHERE org_id=p_org AND course_id=p_course AND cohort_id=p_cohort;
 IF cohort IS NULL THEN RAISE EXCEPTION 'not permitted' USING ERRCODE='42501'; END IF;
 WITH bounded AS MATERIALIZED(SELECT m.person_id,p.eligible_until FROM venture_data.cohort_members m JOIN venture_data.people p USING(person_id)
  JOIN venture_data.enrollments e USING(org_id,course_id,person_id) JOIN venture_data.org_members member USING(org_id,person_id)
  WHERE m.org_id=p_org AND m.course_id=p_course AND m.cohort_id=p_cohort AND p.active AND p.eligible_until>clock_timestamp() AND e.active AND member.active
   AND (p_after IS NULL OR m.person_id>p_after) ORDER BY m.person_id LIMIT 26 FOR SHARE OF p,e,member),
 page AS(SELECT *,row_number() OVER(ORDER BY person_id) AS position FROM bounded WHERE eligible_until>clock_timestamp())
 SELECT jsonb_build_object('cohort',cohort,'members',coalesce(jsonb_agg(jsonb_build_object('learnerId',person_id) ORDER BY position) FILTER(WHERE position<=25),'[]'::jsonb),
  'nextAfter',max(person_id::text) FILTER(WHERE position=25 AND (SELECT count(*) FROM page)>25)) INTO result FROM page;
 IF NOT EXISTS(SELECT FROM venture_data.people WHERE person_id=actor AND auth_subject=p_subject AND active AND eligible_until>clock_timestamp()) THEN RAISE EXCEPTION 'not permitted' USING ERRCODE='42501'; END IF;
 RETURN result;
END $$;
CREATE FUNCTION venture_cmd.manage_course_cohort(p_subject uuid,p_org uuid,p_course uuid,p_cohort uuid,p_expected int,p_request uuid,p_action text,p_title text,p_learner uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid;head venture_data.course_cohorts;prior venture_audit.cohort_events;input jsonb;result jsonb;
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
 END IF;
 SELECT jsonb_build_object('cohortId',cohort_id,'title',title,'active',active,'version',version) INTO result FROM venture_data.course_cohorts WHERE org_id=p_org AND cohort_id=p_cohort;
 IF NOT EXISTS(SELECT FROM venture_data.people WHERE person_id=actor AND auth_subject=p_subject AND active AND eligible_until>clock_timestamp()) THEN RAISE EXCEPTION 'not permitted' USING ERRCODE='42501'; END IF;
 INSERT INTO venture_audit.cohort_events(request_id,org_id,course_id,cohort_id,actor,input,result) VALUES(p_request,p_org,p_course,p_cohort,actor,input,result);
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION venture_cmd.course_cohort_page(uuid,uuid,uuid,uuid,text),venture_cmd.course_cohort_members(uuid,uuid,uuid,uuid,uuid),venture_cmd.manage_course_cohort(uuid,uuid,uuid,uuid,int,uuid,text,text,uuid) FROM PUBLIC,anon,authenticated,venture_worker;
GRANT EXECUTE ON FUNCTION venture_cmd.course_cohort_page(uuid,uuid,uuid,uuid,text),venture_cmd.course_cohort_members(uuid,uuid,uuid,uuid,uuid),venture_cmd.manage_course_cohort(uuid,uuid,uuid,uuid,int,uuid,text,text,uuid) TO venture_gateway;
RESET ROLE;
REVOKE CREATE ON SCHEMA venture_cmd FROM venture_enroller;
GRANT venture_enroller TO CURRENT_USER WITH INHERIT FALSE,SET FALSE;
COMMENT ON TABLE venture_data.course_cohorts IS 'venture synthetic course cohorts 20261230010000';
COMMIT;
