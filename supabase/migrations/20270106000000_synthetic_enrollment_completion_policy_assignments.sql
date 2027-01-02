BEGIN;
SET LOCAL search_path=pg_catalog,pg_temp;

CREATE TABLE venture_data.enrollment_completion_policy_assignments (
 org_id uuid NOT NULL,
 course_id uuid NOT NULL,
 person_id uuid NOT NULL,
 assignment_version int NOT NULL CHECK(assignment_version>0),
 policy_version int CHECK(policy_version IS NULL OR policy_version>0),
 assigned_by uuid NOT NULL REFERENCES venture_data.people(person_id),
 request_id uuid NOT NULL,
 assigned_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(org_id,course_id,person_id,assignment_version),
 UNIQUE(org_id,request_id),
 FOREIGN KEY(org_id,course_id,person_id) REFERENCES venture_data.enrollments(org_id,course_id,person_id),
 FOREIGN KEY(org_id,course_id,policy_version) REFERENCES venture_data.course_completion_policies(org_id,course_id,version)
);
ALTER TABLE venture_data.enrollment_completion_policy_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE venture_data.enrollment_completion_policy_assignments FORCE ROW LEVEL SECURITY;
REVOKE ALL ON venture_data.enrollment_completion_policy_assignments FROM PUBLIC,anon,authenticated,venture_gateway,venture_worker;
GRANT SELECT,INSERT ON venture_data.enrollment_completion_policy_assignments TO venture_completion;
CREATE POLICY completion_assignment_read ON venture_data.enrollment_completion_policy_assignments
 FOR SELECT TO venture_completion USING(true);
CREATE POLICY completion_assignment_insert ON venture_data.enrollment_completion_policy_assignments
 FOR INSERT TO venture_completion WITH CHECK(true);
COMMENT ON TABLE venture_data.enrollment_completion_policy_assignments IS 'venture synthetic enrollment completion policy assignments 20270106000000';

GRANT venture_completion TO CURRENT_USER WITH INHERIT FALSE, SET TRUE;
GRANT venture_author TO CURRENT_USER WITH INHERIT FALSE, SET TRUE;
SET LOCAL ROLE venture_author;
GRANT EXECUTE ON FUNCTION venture_cmd.lock_completion_author(uuid,uuid,uuid),venture_cmd.studio_author(uuid,uuid) TO venture_completion;
RESET ROLE;
GRANT CREATE ON SCHEMA venture_cmd TO venture_completion;
SET LOCAL ROLE venture_completion;

CREATE FUNCTION venture_cmd.completion_assignment_result(
 p_org uuid,p_course uuid,p_person uuid,p_assignment_version int,p_selected_policy_version int
) RETURNS jsonb LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
DECLARE effective_snapshot jsonb;
BEGIN
 IF p_selected_policy_version IS NULL THEN
  SELECT snapshot INTO effective_snapshot FROM venture_data.course_completion_policies
   WHERE org_id=p_org AND course_id=p_course ORDER BY version DESC LIMIT 1;
 ELSE
  SELECT snapshot INTO effective_snapshot FROM venture_data.course_completion_policies
   WHERE org_id=p_org AND course_id=p_course AND version=p_selected_policy_version;
 END IF;
 RETURN jsonb_build_object(
  'assignmentVersion',p_assignment_version,
  'followsLatest',p_selected_policy_version IS NULL,
  'policyVersion',p_selected_policy_version,
  'policy',effective_snapshot
 );
END $$;
REVOKE ALL ON FUNCTION venture_cmd.completion_assignment_result(uuid,uuid,uuid,int,int) FROM PUBLIC,anon,authenticated,venture_gateway,venture_worker;

CREATE FUNCTION venture_cmd.lock_completion_assignment_author(
 p_subject uuid,p_org uuid,p_course uuid,p_learner uuid
) RETURNS uuid LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid;
BEGIN
 SELECT person_id INTO actor FROM venture_data.people WHERE auth_subject=p_subject;
 IF actor IS NULL OR actor=p_learner THEN RAISE EXCEPTION 'not permitted' USING ERRCODE='42501'; END IF;
 PERFORM 1 FROM venture_data.organizations WHERE org_id=p_org FOR SHARE;
 PERFORM 1 FROM venture_data.people WHERE person_id IN(actor,p_learner) ORDER BY person_id FOR SHARE;
 PERFORM 1 FROM venture_data.org_members WHERE org_id=p_org AND person_id=actor FOR SHARE;
 PERFORM 1 FROM venture_data.course_staff WHERE org_id=p_org AND course_id=p_course AND person_id=actor FOR SHARE;
 PERFORM 1 FROM venture_data.enrollments WHERE org_id=p_org AND course_id=p_course AND person_id=p_learner FOR SHARE;
 IF NOT EXISTS(
  SELECT FROM venture_data.people p JOIN venture_data.org_members m USING(person_id)
   JOIN venture_data.organizations o USING(org_id) JOIN venture_data.course_staff s USING(org_id,person_id)
  WHERE p.person_id=actor AND p.auth_subject=p_subject AND p.active AND p.eligible_until>clock_timestamp()
   AND m.org_id=p_org AND m.active AND m.can_author AND o.active AND s.course_id=p_course
 ) OR NOT EXISTS(
  SELECT FROM venture_data.people p JOIN venture_data.enrollments e USING(person_id)
  WHERE p.person_id=p_learner AND p.active AND p.eligible_until>clock_timestamp()
   AND e.org_id=p_org AND e.course_id=p_course AND e.active
 ) THEN RAISE EXCEPTION 'not permitted' USING ERRCODE='42501'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(p_org::text||':'||p_course::text,630));
 IF venture_cmd.lock_completion_author(p_subject,p_org,p_course) IS DISTINCT FROM actor OR NOT EXISTS(
  SELECT FROM venture_data.people p JOIN venture_data.enrollments e USING(person_id)
  WHERE p.person_id=p_learner AND p.active AND p.eligible_until>clock_timestamp()
   AND e.org_id=p_org AND e.course_id=p_course AND e.active
 ) THEN RAISE EXCEPTION 'not permitted' USING ERRCODE='42501'; END IF;
 RETURN actor;
END $$;
REVOKE ALL ON FUNCTION venture_cmd.lock_completion_assignment_author(uuid,uuid,uuid,uuid) FROM PUBLIC,anon,authenticated,venture_gateway,venture_worker;

CREATE FUNCTION venture_cmd.assign_enrollment_completion_policy(
 p_subject uuid,p_org uuid,p_course uuid,p_learner uuid,p_expected_assignment_version int,
 p_policy_version int,p_request_id uuid
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid; current_assignment_version int:=0; current_policy_version int; prior venture_data.enrollment_completion_policy_assignments;
BEGIN
 actor:=venture_cmd.lock_completion_assignment_author(p_subject,p_org,p_course,p_learner);
 IF p_expected_assignment_version IS NULL OR p_expected_assignment_version<0 OR p_expected_assignment_version>=2147483647 OR p_request_id IS NULL
 THEN RAISE EXCEPTION 'invalid completion assignment' USING ERRCODE='22023'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(p_org::text||':'||p_request_id::text,634));
 SELECT * INTO prior FROM venture_data.enrollment_completion_policy_assignments
  WHERE org_id=p_org AND request_id=p_request_id;
 IF FOUND THEN
  IF prior.course_id=p_course AND prior.person_id=p_learner AND prior.assigned_by=actor
   AND prior.assignment_version=p_expected_assignment_version+1
   AND prior.policy_version IS NOT DISTINCT FROM p_policy_version
  THEN RETURN venture_cmd.completion_assignment_result(p_org,p_course,p_learner,prior.assignment_version,prior.policy_version); END IF;
  RAISE EXCEPTION 'completion policy conflict' USING ERRCODE='55000';
 END IF;
 SELECT assignment_version,policy_version INTO current_assignment_version,current_policy_version
  FROM venture_data.enrollment_completion_policy_assignments
  WHERE org_id=p_org AND course_id=p_course AND person_id=p_learner
  ORDER BY assignment_version DESC LIMIT 1;
 current_assignment_version:=coalesce(current_assignment_version,0);
 IF current_assignment_version<>p_expected_assignment_version THEN
  RAISE EXCEPTION 'completion assignment changed' USING ERRCODE='P6323';
 END IF;
 IF p_policy_version IS NOT NULL AND NOT EXISTS(
  SELECT FROM venture_data.course_completion_policies
  WHERE org_id=p_org AND course_id=p_course AND version=p_policy_version
 ) THEN RAISE EXCEPTION 'invalid completion policy version' USING ERRCODE='22023'; END IF;
 IF current_policy_version IS NOT DISTINCT FROM p_policy_version THEN
  RAISE EXCEPTION 'completion policy conflict' USING ERRCODE='55000';
 END IF;
 INSERT INTO venture_data.enrollment_completion_policy_assignments(
  org_id,course_id,person_id,assignment_version,policy_version,assigned_by,request_id
 ) VALUES(p_org,p_course,p_learner,p_expected_assignment_version+1,p_policy_version,actor,p_request_id);
 RETURN venture_cmd.completion_assignment_result(p_org,p_course,p_learner,p_expected_assignment_version+1,p_policy_version);
END $$;

CREATE FUNCTION venture_cmd.completion_policy_assignment(
 p_subject uuid,p_org uuid,p_course uuid,p_learner uuid
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid; assignment_version int:=0; selected_policy_version int;
BEGIN
 actor:=venture_cmd.lock_completion_assignment_author(p_subject,p_org,p_course,p_learner);
 SELECT a.assignment_version,a.policy_version INTO assignment_version,selected_policy_version
  FROM venture_data.enrollment_completion_policy_assignments a
  WHERE a.org_id=p_org AND a.course_id=p_course AND a.person_id=p_learner
  ORDER BY a.assignment_version DESC LIMIT 1;
 RETURN venture_cmd.completion_assignment_result(p_org,p_course,p_learner,coalesce(assignment_version,0),selected_policy_version);
END $$;

CREATE FUNCTION venture_cmd.student_completion_policy_assignment(
 p_subject uuid,p_org uuid,p_course uuid
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid; assignment_version int:=0; selected_policy_version int;
BEGIN
 actor:=venture_cmd.lock_completion_student(p_subject,p_org,p_course);
 SELECT a.assignment_version,a.policy_version INTO assignment_version,selected_policy_version
  FROM venture_data.enrollment_completion_policy_assignments a
  WHERE a.org_id=p_org AND a.course_id=p_course AND a.person_id=actor
  ORDER BY a.assignment_version DESC LIMIT 1;
 RETURN venture_cmd.completion_assignment_result(p_org,p_course,actor,coalesce(assignment_version,0),selected_policy_version);
END $$;

CREATE FUNCTION venture_cmd.completion_status_assigned(
 p_subject uuid,p_org uuid,p_course uuid,p_expected_policy_version int,p_expected_assignment_version int
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid; assignment_version int:=0; selected_policy_version int; effective_policy_version int; evaluation jsonb; issued jsonb;
BEGIN
 actor:=venture_cmd.lock_completion_student(p_subject,p_org,p_course);
 IF p_expected_policy_version IS NULL OR p_expected_policy_version<1 OR p_expected_assignment_version IS NULL OR p_expected_assignment_version<0
 THEN RAISE EXCEPTION 'invalid completion version' USING ERRCODE='22023'; END IF;
 SELECT a.assignment_version,a.policy_version INTO assignment_version,selected_policy_version
  FROM venture_data.enrollment_completion_policy_assignments a
  WHERE a.org_id=p_org AND a.course_id=p_course AND a.person_id=actor
  ORDER BY a.assignment_version DESC LIMIT 1;
 assignment_version:=coalesce(assignment_version,0);
 IF assignment_version<>p_expected_assignment_version THEN RAISE EXCEPTION 'completion assignment changed' USING ERRCODE='P6323'; END IF;
 IF selected_policy_version IS NULL THEN
  SELECT max(version) INTO effective_policy_version FROM venture_data.course_completion_policies WHERE org_id=p_org AND course_id=p_course;
 ELSE effective_policy_version:=selected_policy_version; END IF;
 IF effective_policy_version IS DISTINCT FROM p_expected_policy_version THEN RAISE EXCEPTION 'completion policy changed' USING ERRCODE='P6321'; END IF;
 evaluation:=venture_cmd.evaluate_completion_evidence(p_org,p_course,actor,effective_policy_version);
 PERFORM venture_cmd.lock_completion_student(p_subject,p_org,p_course);
 SELECT snapshot INTO issued FROM venture_data.course_completion_records
  WHERE org_id=p_org AND course_id=p_course AND person_id=actor AND policy_version=effective_policy_version;
 RETURN jsonb_build_object('assignmentVersion',assignment_version,'policyVersion',effective_policy_version,
  'followsLatest',selected_policy_version IS NULL,'record',issued,'evaluation',evaluation,'isCurrentPolicy',true);
END $$;

CREATE FUNCTION venture_cmd.issue_completion_record_assigned(
 p_subject uuid,p_org uuid,p_course uuid,p_expected_policy_version int,p_expected_assignment_version int
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid; assignment_version int:=0; selected_policy_version int; effective_policy_version int;
 evaluation jsonb; issued jsonb; policy jsonb; record_id uuid:=gen_random_uuid(); issued_at timestamptz;
BEGIN
 actor:=venture_cmd.lock_completion_student(p_subject,p_org,p_course);
 IF p_expected_policy_version IS NULL OR p_expected_policy_version<1 OR p_expected_assignment_version IS NULL OR p_expected_assignment_version<0
 THEN RAISE EXCEPTION 'invalid completion version' USING ERRCODE='22023'; END IF;
 SELECT snapshot INTO issued FROM venture_data.course_completion_records
  WHERE org_id=p_org AND course_id=p_course AND person_id=actor AND policy_version=p_expected_policy_version;
 IF issued IS NOT NULL AND coalesce((issued->>'assignmentVersion')::int,0)=p_expected_assignment_version THEN
  SELECT a.assignment_version,a.policy_version INTO assignment_version,selected_policy_version
   FROM venture_data.enrollment_completion_policy_assignments a
   WHERE a.org_id=p_org AND a.course_id=p_course AND a.person_id=actor
   ORDER BY a.assignment_version DESC LIMIT 1;
  assignment_version:=coalesce(assignment_version,0);
  IF selected_policy_version IS NULL THEN
   SELECT max(version) INTO effective_policy_version FROM venture_data.course_completion_policies WHERE org_id=p_org AND course_id=p_course;
  ELSE effective_policy_version:=selected_policy_version; END IF;
  evaluation:=venture_cmd.evaluate_completion_evidence(p_org,p_course,actor,p_expected_policy_version);
  PERFORM venture_cmd.lock_completion_student(p_subject,p_org,p_course);
  RETURN jsonb_build_object('assignmentVersion',p_expected_assignment_version,'policyVersion',p_expected_policy_version,
   'followsLatest',coalesce((issued->>'followsLatest')::boolean,true),'record',issued,'evaluation',evaluation,
   'isCurrentPolicy',effective_policy_version=p_expected_policy_version);
 END IF;
 SELECT a.assignment_version,a.policy_version INTO assignment_version,selected_policy_version
  FROM venture_data.enrollment_completion_policy_assignments a
  WHERE a.org_id=p_org AND a.course_id=p_course AND a.person_id=actor
  ORDER BY a.assignment_version DESC LIMIT 1;
 assignment_version:=coalesce(assignment_version,0);
 IF assignment_version<>p_expected_assignment_version THEN RAISE EXCEPTION 'completion assignment changed' USING ERRCODE='P6323'; END IF;
 IF selected_policy_version IS NULL THEN
  SELECT max(version) INTO effective_policy_version FROM venture_data.course_completion_policies WHERE org_id=p_org AND course_id=p_course;
 ELSE effective_policy_version:=selected_policy_version; END IF;
 IF effective_policy_version IS DISTINCT FROM p_expected_policy_version THEN RAISE EXCEPTION 'completion policy changed' USING ERRCODE='P6321'; END IF;
 SELECT snapshot INTO issued FROM venture_data.course_completion_records
  WHERE org_id=p_org AND course_id=p_course AND person_id=actor AND policy_version=effective_policy_version;
 evaluation:=venture_cmd.evaluate_completion_evidence(p_org,p_course,actor,effective_policy_version);
 PERFORM venture_cmd.lock_completion_student(p_subject,p_org,p_course);
 IF issued IS NULL THEN
  IF NOT (evaluation->>'eligible')::boolean THEN RAISE EXCEPTION 'requirements not satisfied' USING ERRCODE='P6322'; END IF;
  SELECT snapshot INTO policy FROM venture_data.course_completion_policies
   WHERE org_id=p_org AND course_id=p_course AND version=effective_policy_version;
  issued_at:=clock_timestamp();
  SELECT jsonb_build_object('recordId',record_id,'courseId',p_course,'courseTitle',title,
    'policyVersion',effective_policy_version,'assignmentVersion',assignment_version,'followsLatest',selected_policy_version IS NULL,
    'issuedAt',issued_at,'policy',policy,'evidence',evaluation)
   INTO issued FROM venture_data.courses WHERE org_id=p_org AND course_id=p_course;
  INSERT INTO venture_data.course_completion_records(org_id,course_id,person_id,policy_version,record_id,issued_at,snapshot)
   VALUES(p_org,p_course,actor,effective_policy_version,record_id,issued_at,issued);
  INSERT INTO venture_audit.completion_issue_events(org_id,record_id,actor) VALUES(p_org,record_id,actor);
 END IF;
 RETURN jsonb_build_object('assignmentVersion',assignment_version,'policyVersion',effective_policy_version,
  'followsLatest',selected_policy_version IS NULL,'record',issued,'evaluation',evaluation,'isCurrentPolicy',true);
END $$;

CREATE FUNCTION venture_cmd.staff_completion_status_assigned(
 p_subject uuid,p_org uuid,p_course uuid,p_learner uuid,p_expected_policy_version int,p_expected_assignment_version int
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE assignment_version int:=0; selected_policy_version int; effective_policy_version int; evaluation jsonb; issued jsonb;
BEGIN
 PERFORM venture_cmd.lock_completion_staff(p_subject,p_org,p_course,p_learner);
 IF p_expected_policy_version IS NULL OR p_expected_policy_version<1 OR p_expected_assignment_version IS NULL OR p_expected_assignment_version<0
 THEN RAISE EXCEPTION 'invalid completion version' USING ERRCODE='22023'; END IF;
 SELECT a.assignment_version,a.policy_version INTO assignment_version,selected_policy_version
  FROM venture_data.enrollment_completion_policy_assignments a
  WHERE a.org_id=p_org AND a.course_id=p_course AND a.person_id=p_learner
  ORDER BY a.assignment_version DESC LIMIT 1;
 assignment_version:=coalesce(assignment_version,0);
 IF assignment_version<>p_expected_assignment_version THEN RAISE EXCEPTION 'completion assignment changed' USING ERRCODE='P6323'; END IF;
 IF selected_policy_version IS NULL THEN
  SELECT max(version) INTO effective_policy_version FROM venture_data.course_completion_policies WHERE org_id=p_org AND course_id=p_course;
 ELSE effective_policy_version:=selected_policy_version; END IF;
 IF effective_policy_version IS DISTINCT FROM p_expected_policy_version THEN RAISE EXCEPTION 'completion policy changed' USING ERRCODE='P6321'; END IF;
 evaluation:=venture_cmd.evaluate_completion_evidence(p_org,p_course,p_learner,effective_policy_version);
 PERFORM venture_cmd.lock_completion_staff(p_subject,p_org,p_course,p_learner);
 SELECT snapshot INTO issued FROM venture_data.course_completion_records
  WHERE org_id=p_org AND course_id=p_course AND person_id=p_learner AND policy_version=effective_policy_version;
 RETURN jsonb_build_object('learnerId',p_learner,'assignmentVersion',assignment_version,'policyVersion',effective_policy_version,
  'followsLatest',selected_policy_version IS NULL,'record',issued,'evaluation',evaluation,'isCurrentPolicy',true);
END $$;

CREATE OR REPLACE FUNCTION venture_cmd.completion_status(p_subject uuid,p_org uuid,p_course uuid,p_expected int) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid; assignment_version int:=0; selected_policy_version int; effective_policy_version int;
BEGIN
 actor:=venture_cmd.lock_completion_student(p_subject,p_org,p_course);
 SELECT a.assignment_version,a.policy_version INTO assignment_version,selected_policy_version
  FROM venture_data.enrollment_completion_policy_assignments a
  WHERE a.org_id=p_org AND a.course_id=p_course AND a.person_id=actor
  ORDER BY a.assignment_version DESC LIMIT 1;
 assignment_version:=coalesce(assignment_version,0);
 IF selected_policy_version IS NULL THEN
  SELECT max(version) INTO effective_policy_version FROM venture_data.course_completion_policies WHERE org_id=p_org AND course_id=p_course;
 ELSE effective_policy_version:=selected_policy_version; END IF;
 IF p_expected IS DISTINCT FROM effective_policy_version THEN RAISE EXCEPTION 'completion policy changed' USING ERRCODE='P6321'; END IF;
 RETURN venture_cmd.completion_status_assigned(p_subject,p_org,p_course,p_expected,assignment_version);
END $$;

CREATE OR REPLACE FUNCTION venture_cmd.issue_completion_record(p_subject uuid,p_org uuid,p_course uuid,p_expected int) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid; assignment_version int:=0; selected_policy_version int; effective_policy_version int; issued jsonb;
BEGIN
 actor:=venture_cmd.lock_completion_student(p_subject,p_org,p_course);
 SELECT snapshot INTO issued FROM venture_data.course_completion_records
  WHERE org_id=p_org AND course_id=p_course AND person_id=actor AND policy_version=p_expected;
 IF issued IS NOT NULL THEN
  RETURN venture_cmd.issue_completion_record_assigned(p_subject,p_org,p_course,p_expected,
   coalesce((issued->>'assignmentVersion')::int,0));
 END IF;
 SELECT a.assignment_version,a.policy_version INTO assignment_version,selected_policy_version
  FROM venture_data.enrollment_completion_policy_assignments a
  WHERE a.org_id=p_org AND a.course_id=p_course AND a.person_id=actor
  ORDER BY a.assignment_version DESC LIMIT 1;
 assignment_version:=coalesce(assignment_version,0);
 IF selected_policy_version IS NULL THEN
  SELECT max(version) INTO effective_policy_version FROM venture_data.course_completion_policies WHERE org_id=p_org AND course_id=p_course;
 ELSE effective_policy_version:=selected_policy_version; END IF;
 IF p_expected IS DISTINCT FROM effective_policy_version THEN RAISE EXCEPTION 'completion policy changed' USING ERRCODE='P6321'; END IF;
 RETURN venture_cmd.issue_completion_record_assigned(p_subject,p_org,p_course,p_expected,assignment_version);
END $$;

CREATE OR REPLACE FUNCTION venture_cmd.staff_completion_status(p_subject uuid,p_org uuid,p_course uuid,p_learner uuid,p_expected int) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE assignment_version int:=0; selected_policy_version int; effective_policy_version int;
BEGIN
 PERFORM venture_cmd.lock_completion_staff(p_subject,p_org,p_course,p_learner);
 SELECT a.assignment_version,a.policy_version INTO assignment_version,selected_policy_version
  FROM venture_data.enrollment_completion_policy_assignments a
  WHERE a.org_id=p_org AND a.course_id=p_course AND a.person_id=p_learner
  ORDER BY a.assignment_version DESC LIMIT 1;
 assignment_version:=coalesce(assignment_version,0);
 IF selected_policy_version IS NULL THEN
  SELECT max(version) INTO effective_policy_version FROM venture_data.course_completion_policies WHERE org_id=p_org AND course_id=p_course;
 ELSE effective_policy_version:=selected_policy_version; END IF;
 IF p_expected IS DISTINCT FROM effective_policy_version THEN RAISE EXCEPTION 'completion policy changed' USING ERRCODE='P6321'; END IF;
 RETURN venture_cmd.staff_completion_status_assigned(p_subject,p_org,p_course,p_learner,p_expected,assignment_version);
END $$;

CREATE OR REPLACE FUNCTION venture_cmd.completion_record(p_subject uuid,p_org uuid,p_course uuid,p_version int) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid; assignment_version int:=0; selected_policy_version int; effective_policy_version int; issued jsonb; evaluation jsonb;
BEGIN
 actor:=venture_cmd.lock_completion_student(p_subject,p_org,p_course);
 IF p_version IS NULL OR p_version<1 THEN RAISE EXCEPTION 'invalid version' USING ERRCODE='22023'; END IF;
 SELECT snapshot INTO issued FROM venture_data.course_completion_records
  WHERE org_id=p_org AND course_id=p_course AND person_id=actor AND policy_version=p_version;
 IF issued IS NULL THEN RETURN NULL; END IF;
 evaluation:=venture_cmd.evaluate_completion_evidence(p_org,p_course,actor,p_version);
 PERFORM venture_cmd.lock_completion_student(p_subject,p_org,p_course);
 SELECT a.assignment_version,a.policy_version INTO assignment_version,selected_policy_version
  FROM venture_data.enrollment_completion_policy_assignments a
  WHERE a.org_id=p_org AND a.course_id=p_course AND a.person_id=actor
  ORDER BY a.assignment_version DESC LIMIT 1;
 IF selected_policy_version IS NULL THEN
  SELECT max(version) INTO effective_policy_version FROM venture_data.course_completion_policies WHERE org_id=p_org AND course_id=p_course;
 ELSE effective_policy_version:=selected_policy_version; END IF;
 RETURN jsonb_build_object('record',issued,'evaluation',evaluation,'isCurrentPolicy',effective_policy_version=p_version);
END $$;

CREATE OR REPLACE FUNCTION venture_cmd.staff_completion_record(p_subject uuid,p_org uuid,p_course uuid,p_learner uuid,p_version int) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE assignment_version int:=0; selected_policy_version int; effective_policy_version int; issued jsonb; evaluation jsonb;
BEGIN
 IF p_learner IS NULL THEN RAISE EXCEPTION 'invalid learner' USING ERRCODE='22023'; END IF;
 PERFORM venture_cmd.lock_completion_staff(p_subject,p_org,p_course,p_learner);
 IF p_version IS NULL OR p_version<1 THEN RAISE EXCEPTION 'invalid version' USING ERRCODE='22023'; END IF;
 SELECT snapshot INTO issued FROM venture_data.course_completion_records
  WHERE org_id=p_org AND course_id=p_course AND person_id=p_learner AND policy_version=p_version;
 IF issued IS NULL THEN RETURN NULL; END IF;
 evaluation:=venture_cmd.evaluate_completion_evidence(p_org,p_course,p_learner,p_version);
 PERFORM venture_cmd.lock_completion_staff(p_subject,p_org,p_course,p_learner);
 SELECT a.assignment_version,a.policy_version INTO assignment_version,selected_policy_version
  FROM venture_data.enrollment_completion_policy_assignments a
  WHERE a.org_id=p_org AND a.course_id=p_course AND a.person_id=p_learner
  ORDER BY a.assignment_version DESC LIMIT 1;
 IF selected_policy_version IS NULL THEN
  SELECT max(version) INTO effective_policy_version FROM venture_data.course_completion_policies WHERE org_id=p_org AND course_id=p_course;
 ELSE effective_policy_version:=selected_policy_version; END IF;
 RETURN jsonb_build_object('learnerId',p_learner,'record',issued,'evaluation',evaluation,'isCurrentPolicy',effective_policy_version=p_version);
END $$;

CREATE OR REPLACE FUNCTION venture_cmd.staff_completion_learners(
 p_subject uuid,p_org uuid,p_course uuid,p_after uuid,p_prefix text,p_status text
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid; head int; lower_id uuid; upper_id uuid; result jsonb;
BEGIN
 actor:=venture_cmd.lock_completion_staff(p_subject,p_org,p_course,NULL);
 IF p_prefix IS NULL OR p_prefix!~'^[0-9a-f]{0,32}$' OR p_status IS NULL OR p_status NOT IN('all','current','older','none')
 THEN RAISE EXCEPTION 'invalid completion filter' USING ERRCODE='22023'; END IF;
 lower_id:=rpad(p_prefix,32,'0')::uuid; upper_id:=rpad(p_prefix,32,'f')::uuid;
 SELECT coalesce(max(version),0) INTO head FROM venture_data.course_completion_policies WHERE org_id=p_org AND course_id=p_course;
 WITH scoped AS MATERIALIZED(
  SELECT e.person_id,coalesce(a.assignment_version,0) AS assignment_version,a.policy_version,
   coalesce(a.policy_version,nullif(head,0)) AS effective_policy_version
  FROM venture_data.enrollments e JOIN venture_data.people p USING(person_id)
  LEFT JOIN LATERAL(SELECT x.assignment_version,x.policy_version
   FROM venture_data.enrollment_completion_policy_assignments x
   WHERE x.org_id=e.org_id AND x.course_id=e.course_id AND x.person_id=e.person_id
   ORDER BY x.assignment_version DESC LIMIT 1) a ON true
  WHERE e.org_id=p_org AND e.course_id=p_course AND e.active AND p.active AND p.eligible_until>clock_timestamp()
   AND e.person_id<>actor AND e.person_id BETWEEN lower_id AND upper_id AND (p_after IS NULL OR e.person_id>p_after)
 ), candidates AS MATERIALIZED(
  SELECT s.person_id,s.assignment_version,s.policy_version,s.effective_policy_version,
   issued.policy_version AS latest_issued_version,issued.issued_at AS latest_issued_at,
   EXISTS(SELECT FROM venture_data.course_completion_records current_record
    WHERE current_record.org_id=p_org AND current_record.course_id=p_course
     AND current_record.person_id=s.person_id AND current_record.policy_version=s.effective_policy_version) AS has_current_record
  FROM scoped s LEFT JOIN LATERAL(
   SELECT r.policy_version,r.issued_at FROM venture_data.course_completion_records r
   WHERE r.org_id=p_org AND r.course_id=p_course AND r.person_id=s.person_id
   ORDER BY r.policy_version DESC LIMIT 1
  ) issued ON true
  WHERE p_status='all' OR (p_status='current' AND EXISTS(SELECT FROM venture_data.course_completion_records current_record
    WHERE current_record.org_id=p_org AND current_record.course_id=p_course
     AND current_record.person_id=s.person_id AND current_record.policy_version=s.effective_policy_version))
   OR (p_status='older' AND issued.policy_version IS NOT NULL AND NOT EXISTS(SELECT FROM venture_data.course_completion_records current_record
    WHERE current_record.org_id=p_org AND current_record.course_id=p_course
     AND current_record.person_id=s.person_id AND current_record.policy_version=s.effective_policy_version))
   OR (p_status='none' AND issued.policy_version IS NULL)
 ), bounded AS MATERIALIZED(
  SELECT * FROM candidates ORDER BY person_id LIMIT 26
 ), page AS(
  SELECT *,row_number() OVER(ORDER BY person_id) AS position FROM bounded
 )
 SELECT jsonb_build_object('currentPolicyVersion',nullif(head,0),
  'learners',coalesce(jsonb_agg(jsonb_build_object(
   'learnerId',person_id,'latestIssuedVersion',latest_issued_version,'latestIssuedAt',latest_issued_at,
   'hasCurrentPolicyRecord',has_current_record,
   'assignmentVersion',assignment_version,'policyVersion',effective_policy_version,'followsLatest',policy_version IS NULL
  ) ORDER BY position) FILTER(WHERE position<=25),'[]'::jsonb),
  'nextAfter',max(person_id::text) FILTER(WHERE position=25 AND (SELECT count(*) FROM page)>25)) INTO result FROM page;
 PERFORM venture_cmd.lock_completion_staff(p_subject,p_org,p_course,NULL);
 RETURN result;
END $$;

REVOKE ALL ON FUNCTION venture_cmd.assign_enrollment_completion_policy(uuid,uuid,uuid,uuid,int,int,uuid),
 venture_cmd.completion_policy_assignment(uuid,uuid,uuid,uuid),venture_cmd.student_completion_policy_assignment(uuid,uuid,uuid),
 venture_cmd.completion_status_assigned(uuid,uuid,uuid,int,int),venture_cmd.issue_completion_record_assigned(uuid,uuid,uuid,int,int),
 venture_cmd.staff_completion_status_assigned(uuid,uuid,uuid,uuid,int,int),venture_cmd.completion_assignment_result(uuid,uuid,uuid,int,int)
 FROM PUBLIC,anon,authenticated,venture_worker;
GRANT EXECUTE ON FUNCTION venture_cmd.assign_enrollment_completion_policy(uuid,uuid,uuid,uuid,int,int,uuid),
 venture_cmd.completion_policy_assignment(uuid,uuid,uuid,uuid),venture_cmd.student_completion_policy_assignment(uuid,uuid,uuid),
 venture_cmd.completion_status_assigned(uuid,uuid,uuid,int,int),venture_cmd.issue_completion_record_assigned(uuid,uuid,uuid,int,int),
 venture_cmd.staff_completion_status_assigned(uuid,uuid,uuid,uuid,int,int) TO venture_gateway;
REVOKE ALL ON FUNCTION venture_cmd.completion_status(uuid,uuid,uuid,int),venture_cmd.issue_completion_record(uuid,uuid,uuid,int),
 venture_cmd.staff_completion_status(uuid,uuid,uuid,uuid,int),
 venture_cmd.staff_completion_record(uuid,uuid,uuid,uuid,int),venture_cmd.staff_completion_learners(uuid,uuid,uuid,uuid,text,text)
 FROM PUBLIC,anon,authenticated,venture_worker;
GRANT EXECUTE ON FUNCTION venture_cmd.completion_status(uuid,uuid,uuid,int),venture_cmd.issue_completion_record(uuid,uuid,uuid,int),
 venture_cmd.staff_completion_status(uuid,uuid,uuid,uuid,int),
 venture_cmd.staff_completion_record(uuid,uuid,uuid,uuid,int),venture_cmd.staff_completion_learners(uuid,uuid,uuid,uuid,text,text)
 TO venture_gateway;
COMMENT ON FUNCTION venture_cmd.assign_enrollment_completion_policy(uuid,uuid,uuid,uuid,int,int,uuid) IS 'venture synthetic enrollment completion policy assignment 20270106000000';
COMMENT ON FUNCTION venture_cmd.completion_policy_assignment(uuid,uuid,uuid,uuid) IS 'venture synthetic staff completion policy assignment read 20270106000000';
COMMENT ON FUNCTION venture_cmd.student_completion_policy_assignment(uuid,uuid,uuid) IS 'venture synthetic student completion policy assignment read 20270106000000';
COMMENT ON FUNCTION venture_cmd.completion_status_assigned(uuid,uuid,uuid,int,int) IS 'venture synthetic assigned completion status 20270106000000';
COMMENT ON FUNCTION venture_cmd.issue_completion_record_assigned(uuid,uuid,uuid,int,int) IS 'venture synthetic assigned completion issue 20270106000000';
COMMENT ON FUNCTION venture_cmd.staff_completion_status_assigned(uuid,uuid,uuid,uuid,int,int) IS 'venture synthetic staff assigned completion status 20270106000000';

RESET ROLE;
REVOKE CREATE ON SCHEMA venture_cmd FROM venture_completion;
COMMIT;
