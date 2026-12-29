BEGIN;
SET LOCAL search_path=pg_catalog,pg_temp;
CREATE TABLE venture_audit.enrollment_events (
 org_id uuid NOT NULL, course_id uuid NOT NULL, person_id uuid NOT NULL, actor uuid NOT NULL,
 occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(org_id,course_id,person_id),
 FOREIGN KEY(org_id,course_id,person_id) REFERENCES venture_data.enrollments,
 FOREIGN KEY(actor) REFERENCES venture_data.people
);
ALTER TABLE venture_audit.enrollment_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE venture_audit.enrollment_events FORCE ROW LEVEL SECURITY;
CREATE ROLE venture_enroller NOLOGIN NOINHERIT;
GRANT USAGE ON SCHEMA venture_data,venture_audit TO venture_enroller;
GRANT SELECT ON venture_data.people,venture_data.organizations,venture_data.org_members,venture_data.course_staff,venture_data.enrollments TO venture_enroller;
GRANT INSERT ON venture_data.enrollments,venture_audit.enrollment_events TO venture_enroller;
DO $p$ DECLARE n text; BEGIN
 FOREACH n IN ARRAY ARRAY['people','organizations','org_members','course_staff','enrollments'] LOOP
  EXECUTE format('CREATE POLICY enroller_read ON venture_data.%I FOR SELECT TO venture_enroller USING (true)',n);
 END LOOP;
END $p$;
CREATE POLICY enroller_insert ON venture_data.enrollments FOR INSERT TO venture_enroller WITH CHECK (active);
CREATE POLICY enroller_audit ON venture_audit.enrollment_events FOR INSERT TO venture_enroller WITH CHECK (true);
CREATE FUNCTION venture_cmd.enroll_student(p_subject uuid,p_org uuid,p_course uuid,p_student uuid)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid; created uuid;
BEGIN
 SELECT p.person_id INTO actor FROM venture_data.people p
 JOIN venture_data.org_members m ON m.person_id=p.person_id
 JOIN venture_data.organizations o ON o.org_id=m.org_id
 JOIN venture_data.course_staff s ON (s.org_id,s.person_id)=(m.org_id,m.person_id)
 WHERE p.auth_subject=p_subject AND p.active AND p.eligible_until>clock_timestamp()
 AND m.org_id=p_org AND m.active AND m.can_author AND o.active AND s.course_id=p_course;
 IF actor IS NULL OR NOT EXISTS (
   SELECT 1 FROM venture_data.people p JOIN venture_data.org_members m USING(person_id)
   WHERE p.person_id=p_student AND p.active AND p.eligible_until>clock_timestamp()
   AND m.org_id=p_org AND m.active AND p.person_id<>actor
 ) THEN RAISE EXCEPTION 'not permitted' USING ERRCODE='42501'; END IF;
 INSERT INTO venture_data.enrollments(org_id,course_id,person_id,active)
 VALUES(p_org,p_course,p_student,true) ON CONFLICT DO NOTHING RETURNING person_id INTO created;
 IF created IS NULL THEN
   IF EXISTS(SELECT FROM venture_data.enrollments WHERE org_id=p_org AND course_id=p_course AND person_id=p_student AND active)
   THEN RETURN 'already_enrolled'; END IF;
   RAISE EXCEPTION 'enrollment unavailable' USING ERRCODE='55000';
 END IF;
 INSERT INTO venture_audit.enrollment_events(org_id,course_id,person_id,actor)
 VALUES(p_org,p_course,p_student,actor);
 RETURN 'enrolled';
END $$;
REVOKE ALL ON FUNCTION venture_cmd.enroll_student(uuid,uuid,uuid,uuid) FROM PUBLIC,anon,authenticated,venture_worker;
GRANT EXECUTE ON FUNCTION venture_cmd.enroll_student(uuid,uuid,uuid,uuid) TO venture_gateway;
GRANT venture_enroller TO CURRENT_USER WITH INHERIT FALSE, SET TRUE;
GRANT USAGE,CREATE ON SCHEMA venture_cmd TO venture_enroller;
ALTER FUNCTION venture_cmd.enroll_student(uuid,uuid,uuid,uuid) OWNER TO venture_enroller;
REVOKE CREATE ON SCHEMA venture_cmd FROM venture_enroller;
GRANT venture_enroller TO CURRENT_USER WITH INHERIT FALSE, SET FALSE;
COMMENT ON TABLE venture_audit.enrollment_events IS 'venture synthetic enrollment 20261216202445';
COMMIT;
