BEGIN;
SET LOCAL search_path=pg_catalog,pg_temp;
CREATE TABLE venture_data.cohort_sessions(
 org_id uuid NOT NULL,course_id uuid NOT NULL,cohort_id uuid NOT NULL,session_id uuid NOT NULL,title text NOT NULL CHECK(char_length(btrim(title)) BETWEEN 1 AND 120),
 notes text NOT NULL CHECK(char_length(notes)<=2000),starts_at timestamptz NOT NULL,ends_at timestamptz NOT NULL,cancelled boolean NOT NULL DEFAULT false,version int NOT NULL DEFAULT 1 CHECK(version>0),
 PRIMARY KEY(org_id,session_id),UNIQUE(org_id,course_id,cohort_id,session_id),FOREIGN KEY(org_id,course_id,cohort_id) REFERENCES venture_data.course_cohorts(org_id,course_id,cohort_id),
 CHECK(isfinite(starts_at) AND isfinite(ends_at) AND starts_at>='2000-01-01'::timestamptz AND ends_at<'2100-01-01'::timestamptz AND ends_at>starts_at AND ends_at-starts_at<=interval '24 hours'));
CREATE TABLE venture_audit.cohort_session_events(
 request_id uuid PRIMARY KEY,org_id uuid NOT NULL,course_id uuid NOT NULL,cohort_id uuid NOT NULL,session_id uuid NOT NULL,actor uuid NOT NULL REFERENCES venture_data.people(person_id),input jsonb NOT NULL,result jsonb NOT NULL,occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 FOREIGN KEY(org_id,course_id,cohort_id,session_id) REFERENCES venture_data.cohort_sessions(org_id,course_id,cohort_id,session_id));
ALTER TABLE venture_data.cohort_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE venture_data.cohort_sessions FORCE ROW LEVEL SECURITY;
ALTER TABLE venture_audit.cohort_session_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE venture_audit.cohort_session_events FORCE ROW LEVEL SECURITY;
REVOKE ALL ON venture_data.cohort_sessions,venture_audit.cohort_session_events FROM PUBLIC,anon,authenticated,venture_gateway,venture_worker;
GRANT SELECT,INSERT,UPDATE ON venture_data.cohort_sessions TO venture_enroller;
GRANT SELECT,INSERT ON venture_audit.cohort_session_events TO venture_enroller;
CREATE POLICY timetable_author_read ON venture_data.cohort_sessions FOR SELECT TO venture_enroller USING(true);
CREATE POLICY timetable_author_insert ON venture_data.cohort_sessions FOR INSERT TO venture_enroller WITH CHECK(true);
CREATE POLICY timetable_author_update ON venture_data.cohort_sessions FOR UPDATE TO venture_enroller USING(true) WITH CHECK(true);
CREATE POLICY timetable_event_read ON venture_audit.cohort_session_events FOR SELECT TO venture_enroller USING(true);
CREATE POLICY timetable_event_insert ON venture_audit.cohort_session_events FOR INSERT TO venture_enroller WITH CHECK(true);
GRANT SELECT ON venture_data.cohort_sessions,venture_data.course_cohorts,venture_data.cohort_members,venture_data.org_members TO venture_lab_student;
CREATE POLICY timetable_student_read ON venture_data.cohort_sessions FOR SELECT TO venture_lab_student USING(true);
CREATE POLICY timetable_student_group_read ON venture_data.course_cohorts FOR SELECT TO venture_lab_student USING(true);
CREATE POLICY timetable_student_association_read ON venture_data.cohort_members FOR SELECT TO venture_lab_student USING(true);
CREATE POLICY timetable_student_member_read ON venture_data.org_members FOR SELECT TO venture_lab_student USING(true);
GRANT UPDATE(active) ON venture_data.org_members TO venture_lab_student;
CREATE POLICY timetable_student_member_lock ON venture_data.org_members FOR UPDATE TO venture_lab_student USING(true) WITH CHECK(false);
GRANT venture_enroller,venture_lab_student TO CURRENT_USER WITH INHERIT FALSE,SET TRUE;
GRANT CREATE ON SCHEMA venture_cmd TO venture_enroller,venture_lab_student;
SET LOCAL ROLE venture_enroller;
CREATE FUNCTION venture_cmd.cohort_timetable_projection(p_org uuid,p_course uuid,p_cohort uuid,p_after uuid,p_expected int,p_filter text,p_now timestamptz) RETURNS jsonb
LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
DECLARE head venture_data.course_cohorts;cursor_start timestamptz;result jsonb;
BEGIN
 SELECT * INTO head FROM venture_data.course_cohorts WHERE org_id=p_org AND course_id=p_course AND cohort_id=p_cohort;
 IF NOT FOUND THEN RAISE EXCEPTION 'not permitted' USING ERRCODE='42501'; END IF;
 IF (p_after IS NULL) IS DISTINCT FROM (p_expected IS NULL) OR (p_expected IS NOT NULL AND p_expected<1) THEN RAISE EXCEPTION 'invalid timetable cursor' USING ERRCODE='22023'; END IF;
 IF p_expected IS NOT NULL AND p_expected<>head.version THEN RAISE EXCEPTION 'timetable changed' USING ERRCODE='P6371'; END IF;
 IF p_after IS NOT NULL THEN
  SELECT starts_at INTO cursor_start FROM venture_data.cohort_sessions WHERE org_id=p_org AND course_id=p_course AND cohort_id=p_cohort AND session_id=p_after;
  IF NOT FOUND THEN RAISE EXCEPTION 'invalid timetable cursor' USING ERRCODE='22023'; END IF;
 END IF;
 WITH bounded AS MATERIALIZED(SELECT * FROM venture_data.cohort_sessions WHERE org_id=p_org AND course_id=p_course AND cohort_id=p_cohort
  AND (p_after IS NULL OR (starts_at,session_id)>(cursor_start,p_after))
  AND (p_filter='all' OR (p_filter='scheduled' AND NOT cancelled) OR (p_filter='cancelled' AND cancelled) OR (p_filter='upcoming' AND NOT cancelled AND ends_at>p_now))
  ORDER BY starts_at,session_id LIMIT 26),page AS(SELECT *,row_number() OVER(ORDER BY starts_at,session_id) AS position FROM bounded)
 SELECT jsonb_build_object('cohort',jsonb_build_object('cohortId',head.cohort_id,'title',head.title,'active',head.active,'version',head.version),
  'sessions',coalesce(jsonb_agg(jsonb_build_object('sessionId',session_id,'title',title,'notes',notes,'startsAt',starts_at,'endsAt',ends_at,'cancelled',cancelled,'version',version) ORDER BY position) FILTER(WHERE position<=25),'[]'::jsonb),
  'nextAfter',max(session_id::text) FILTER(WHERE position=25 AND (SELECT count(*) FROM page)>25),'serverTime',p_now) INTO result FROM page;
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION venture_cmd.cohort_timetable_projection(uuid,uuid,uuid,uuid,int,text,timestamptz) FROM PUBLIC,anon,authenticated,venture_gateway,venture_worker;
GRANT EXECUTE ON FUNCTION venture_cmd.cohort_timetable_projection(uuid,uuid,uuid,uuid,int,text,timestamptz) TO venture_lab_student;
CREATE FUNCTION venture_cmd.cohort_timetable(p_subject uuid,p_org uuid,p_course uuid,p_cohort uuid,p_after uuid,p_expected int,p_status text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid;result jsonb;
BEGIN
 actor:=venture_cmd.lock_cohort_author(p_subject,p_org,p_course,NULL);
 IF p_status IS NULL OR p_status NOT IN('all','scheduled','cancelled') THEN RAISE EXCEPTION 'invalid timetable filter' USING ERRCODE='22023'; END IF;
 result:=venture_cmd.cohort_timetable_projection(p_org,p_course,p_cohort,p_after,p_expected,p_status,clock_timestamp());
 IF NOT EXISTS(SELECT FROM venture_data.people WHERE person_id=actor AND active AND eligible_until>clock_timestamp()) THEN RAISE EXCEPTION 'not permitted' USING ERRCODE='42501'; END IF;
 RETURN result;
END $$;
CREATE FUNCTION venture_cmd.manage_cohort_session(p_subject uuid,p_org uuid,p_course uuid,p_cohort uuid,p_session uuid,p_expected int,p_cohort_expected int,p_request uuid,p_action text,p_title text,p_notes text,p_start timestamptz,p_end timestamptz) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid;cohort venture_data.course_cohorts;session venture_data.cohort_sessions;prior venture_audit.cohort_session_events;input jsonb;result jsonb;
BEGIN
 IF p_session IS NULL OR p_request IS NULL OR p_expected IS NULL OR p_expected<0 OR p_expected>=2147483647 OR p_cohort_expected IS NULL OR p_cohort_expected<1 OR p_cohort_expected>=2147483647
  OR p_action IS NULL OR p_action NOT IN('create','update','cancel','restore') THEN RAISE EXCEPTION 'invalid session command' USING ERRCODE='22023'; END IF;
 IF p_action IN('create','update') THEN
  IF p_title IS NULL OR char_length(btrim(p_title)) NOT BETWEEN 1 AND 120 OR p_notes IS NULL OR char_length(p_notes)>2000 OR p_start IS NULL OR p_end IS NULL
   OR NOT isfinite(p_start) OR NOT isfinite(p_end) OR p_start<'2000-01-01'::timestamptz OR p_end>='2100-01-01'::timestamptz OR p_end<=p_start OR p_end-p_start>interval '24 hours'
  THEN RAISE EXCEPTION 'invalid session details' USING ERRCODE='22023'; END IF;
 ELSIF p_title IS NOT NULL OR p_notes IS NOT NULL OR p_start IS NOT NULL OR p_end IS NOT NULL THEN RAISE EXCEPTION 'unexpected session details' USING ERRCODE='22023'; END IF;
 actor:=venture_cmd.lock_cohort_author(p_subject,p_org,p_course,NULL);
 input:=jsonb_build_object('expectedVersion',p_expected,'expectedCohortVersion',p_cohort_expected,'action',p_action,'title',btrim(p_title),'notes',p_notes,'startsAt',p_start,'endsAt',p_end);
 SELECT * INTO prior FROM venture_audit.cohort_session_events WHERE request_id=p_request;
 IF FOUND THEN
  IF (prior.org_id,prior.course_id,prior.cohort_id,prior.session_id,prior.actor) IS DISTINCT FROM (p_org,p_course,p_cohort,p_session,actor) OR prior.input<>input THEN RAISE EXCEPTION 'session request conflict' USING ERRCODE='55000'; END IF;
  RETURN prior.result;
 END IF;
 SELECT * INTO cohort FROM venture_data.course_cohorts WHERE org_id=p_org AND course_id=p_course AND cohort_id=p_cohort FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'not permitted' USING ERRCODE='42501'; END IF;
 IF cohort.version<>p_cohort_expected OR (NOT cohort.active AND p_action<>'cancel') THEN RAISE EXCEPTION 'timetable changed' USING ERRCODE='P6371'; END IF;
 IF p_action='create' THEN
  IF p_expected<>0 OR EXISTS(SELECT FROM venture_data.cohort_sessions WHERE org_id=p_org AND session_id=p_session) THEN RAISE EXCEPTION 'session version conflict' USING ERRCODE='55000'; END IF;
  INSERT INTO venture_data.cohort_sessions(org_id,course_id,cohort_id,session_id,title,notes,starts_at,ends_at) VALUES(p_org,p_course,p_cohort,p_session,btrim(p_title),p_notes,p_start,p_end);
 ELSE
  SELECT * INTO session FROM venture_data.cohort_sessions WHERE org_id=p_org AND course_id=p_course AND cohort_id=p_cohort AND session_id=p_session FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'not permitted' USING ERRCODE='42501'; END IF;
  IF session.version<>p_expected OR (session.cancelled AND p_action<>'restore') OR (NOT session.cancelled AND p_action='restore') THEN RAISE EXCEPTION 'session version conflict' USING ERRCODE='55000'; END IF;
  UPDATE venture_data.cohort_sessions SET title=CASE WHEN p_action='update' THEN btrim(p_title) ELSE title END,notes=CASE WHEN p_action='update' THEN p_notes ELSE notes END,
   starts_at=CASE WHEN p_action='update' THEN p_start ELSE starts_at END,ends_at=CASE WHEN p_action='update' THEN p_end ELSE ends_at END,
   cancelled=CASE WHEN p_action='cancel' THEN true WHEN p_action='restore' THEN false ELSE cancelled END,version=version+1 WHERE org_id=p_org AND session_id=p_session;
 END IF;
 UPDATE venture_data.course_cohorts SET version=version+1 WHERE org_id=p_org AND cohort_id=p_cohort;
 SELECT jsonb_build_object('session',jsonb_build_object('sessionId',session_id,'title',title,'notes',notes,'startsAt',starts_at,'endsAt',ends_at,'cancelled',cancelled,'version',version),'cohortVersion',cohort.version+1)
  INTO result FROM venture_data.cohort_sessions WHERE org_id=p_org AND session_id=p_session;
 IF NOT EXISTS(SELECT FROM venture_data.people WHERE person_id=actor AND active AND eligible_until>clock_timestamp()) THEN RAISE EXCEPTION 'not permitted' USING ERRCODE='42501'; END IF;
 INSERT INTO venture_audit.cohort_session_events(request_id,org_id,course_id,cohort_id,session_id,actor,input,result) VALUES(p_request,p_org,p_course,p_cohort,p_session,actor,input,result);
 RETURN result;
END $$;
RESET ROLE;
SET LOCAL ROLE venture_lab_student;
CREATE FUNCTION venture_cmd.lock_cohort_student(p_subject uuid,p_org uuid,p_course uuid,p_cohort uuid) RETURNS uuid
LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid;
BEGIN
 SELECT person_id INTO actor FROM venture_data.people WHERE auth_subject=p_subject;
 IF actor IS NULL THEN RAISE EXCEPTION 'not permitted' USING ERRCODE='42501'; END IF;
 PERFORM 1 FROM venture_data.organizations WHERE org_id=p_org FOR SHARE;
 PERFORM 1 FROM venture_data.people WHERE person_id=actor FOR SHARE;
 PERFORM 1 FROM venture_data.org_members WHERE org_id=p_org AND person_id=actor FOR SHARE;
 PERFORM 1 FROM venture_data.enrollments WHERE org_id=p_org AND course_id=p_course AND person_id=actor FOR SHARE;
 PERFORM pg_advisory_xact_lock(hashtextextended(p_org::text||':'||p_course::text,636));
 IF NOT EXISTS(SELECT FROM venture_data.people p JOIN venture_data.org_members m USING(person_id) JOIN venture_data.enrollments e USING(org_id,person_id) JOIN venture_data.organizations o USING(org_id)
  WHERE p.person_id=actor AND p.auth_subject=p_subject AND p.active AND p.eligible_until>clock_timestamp() AND m.org_id=p_org AND m.active AND e.course_id=p_course AND e.active AND o.active)
 THEN RAISE EXCEPTION 'not permitted' USING ERRCODE='42501'; END IF;
 IF p_cohort IS NOT NULL AND NOT EXISTS(SELECT FROM venture_data.course_cohorts c JOIN venture_data.cohort_members m USING(org_id,course_id,cohort_id) WHERE c.org_id=p_org AND c.course_id=p_course AND c.cohort_id=p_cohort AND c.active AND m.person_id=actor)
 THEN RAISE EXCEPTION 'not permitted' USING ERRCODE='42501'; END IF;
 RETURN actor;
END $$;
REVOKE ALL ON FUNCTION venture_cmd.lock_cohort_student(uuid,uuid,uuid,uuid) FROM PUBLIC,anon,authenticated,venture_gateway,venture_worker;
CREATE FUNCTION venture_cmd.student_course_cohorts(p_subject uuid,p_org uuid,p_course uuid,p_after uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid;result jsonb;
BEGIN
 actor:=venture_cmd.lock_cohort_student(p_subject,p_org,p_course,NULL);
 WITH bounded AS MATERIALIZED(SELECT c.* FROM venture_data.course_cohorts c JOIN venture_data.cohort_members m USING(org_id,course_id,cohort_id)
  WHERE c.org_id=p_org AND c.course_id=p_course AND c.active AND m.person_id=actor AND (p_after IS NULL OR c.cohort_id>p_after) ORDER BY c.cohort_id LIMIT 26),page AS(SELECT *,row_number() OVER(ORDER BY cohort_id) AS position FROM bounded)
 SELECT jsonb_build_object('cohorts',coalesce(jsonb_agg(jsonb_build_object('cohortId',cohort_id,'title',title,'active',active,'version',version) ORDER BY position) FILTER(WHERE position<=25),'[]'::jsonb),'nextAfter',max(cohort_id::text) FILTER(WHERE position=25 AND (SELECT count(*) FROM page)>25)) INTO result FROM page;
 IF NOT EXISTS(SELECT FROM venture_data.people WHERE person_id=actor AND active AND eligible_until>clock_timestamp()) THEN RAISE EXCEPTION 'not permitted' USING ERRCODE='42501'; END IF;
 RETURN result;
END $$;
CREATE FUNCTION venture_cmd.student_cohort_timetable(p_subject uuid,p_org uuid,p_course uuid,p_cohort uuid,p_after uuid,p_expected int,p_status text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid;result jsonb;
BEGIN
 actor:=venture_cmd.lock_cohort_student(p_subject,p_org,p_course,p_cohort);
 IF p_status IS NULL OR p_status NOT IN('all','upcoming') THEN RAISE EXCEPTION 'invalid timetable filter' USING ERRCODE='22023'; END IF;
 result:=venture_cmd.cohort_timetable_projection(p_org,p_course,p_cohort,p_after,p_expected,p_status,clock_timestamp());
 IF NOT EXISTS(SELECT FROM venture_data.people WHERE person_id=actor AND active AND eligible_until>clock_timestamp()) THEN RAISE EXCEPTION 'not permitted' USING ERRCODE='42501'; END IF;
 RETURN result;
END $$;
RESET ROLE;
REVOKE ALL ON FUNCTION venture_cmd.cohort_timetable(uuid,uuid,uuid,uuid,uuid,int,text),venture_cmd.manage_cohort_session(uuid,uuid,uuid,uuid,uuid,int,int,uuid,text,text,text,timestamptz,timestamptz),venture_cmd.student_course_cohorts(uuid,uuid,uuid,uuid),venture_cmd.student_cohort_timetable(uuid,uuid,uuid,uuid,uuid,int,text) FROM PUBLIC,anon,authenticated,venture_worker;
GRANT EXECUTE ON FUNCTION venture_cmd.cohort_timetable(uuid,uuid,uuid,uuid,uuid,int,text),venture_cmd.manage_cohort_session(uuid,uuid,uuid,uuid,uuid,int,int,uuid,text,text,text,timestamptz,timestamptz),venture_cmd.student_course_cohorts(uuid,uuid,uuid,uuid),venture_cmd.student_cohort_timetable(uuid,uuid,uuid,uuid,uuid,int,text) TO venture_gateway;
REVOKE CREATE ON SCHEMA venture_cmd FROM venture_enroller,venture_lab_student;
GRANT venture_enroller,venture_lab_student TO CURRENT_USER WITH INHERIT FALSE,SET FALSE;
COMMENT ON TABLE venture_data.cohort_sessions IS 'venture synthetic cohort timetable 20261230030000';
COMMIT;
