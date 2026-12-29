BEGIN;
SET LOCAL search_path=pg_catalog,pg_temp;
CREATE ROLE venture_completion NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
GRANT USAGE ON SCHEMA venture_data,venture_secret,venture_audit,venture_cmd TO venture_completion;
CREATE TABLE venture_data.course_completion_records (
 org_id uuid NOT NULL,course_id uuid NOT NULL,person_id uuid NOT NULL,policy_version int NOT NULL,
 record_id uuid NOT NULL DEFAULT gen_random_uuid(),issued_at timestamptz NOT NULL,snapshot jsonb NOT NULL,
 PRIMARY KEY(org_id,course_id,person_id,policy_version),UNIQUE(org_id,record_id),UNIQUE(org_id,record_id,person_id),
 FOREIGN KEY(org_id,course_id,person_id) REFERENCES venture_data.enrollments,
 FOREIGN KEY(org_id,course_id,policy_version) REFERENCES venture_data.course_completion_policies(org_id,course_id,version)
);
CREATE TABLE venture_audit.completion_issue_events (
 org_id uuid NOT NULL,record_id uuid NOT NULL,actor uuid NOT NULL,occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(org_id,record_id),FOREIGN KEY(org_id,record_id,actor) REFERENCES venture_data.course_completion_records(org_id,record_id,person_id)
);
ALTER TABLE venture_data.course_completion_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE venture_data.course_completion_records FORCE ROW LEVEL SECURITY;
ALTER TABLE venture_audit.completion_issue_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE venture_audit.completion_issue_events FORCE ROW LEVEL SECURITY;
REVOKE ALL ON venture_data.course_completion_records,venture_audit.completion_issue_events FROM PUBLIC,anon,authenticated,venture_gateway,venture_worker;
GRANT SELECT,INSERT ON venture_data.course_completion_records TO venture_completion;
GRANT INSERT ON venture_audit.completion_issue_events TO venture_completion;
CREATE POLICY completion_record_read ON venture_data.course_completion_records FOR SELECT TO venture_completion USING(true);
CREATE POLICY completion_record_insert ON venture_data.course_completion_records FOR INSERT TO venture_completion WITH CHECK(true);
CREATE POLICY completion_issue_audit ON venture_audit.completion_issue_events FOR INSERT TO venture_completion WITH CHECK(true);
DO $$ DECLARE name text; BEGIN
 FOREACH name IN ARRAY ARRAY['people','organizations','enrollments','courses','quizzes','course_completion_policies','completion_quiz_requirements','completion_lab_requirements','quiz_grade_releases','lab_grade_releases'] LOOP
  EXECUTE format('GRANT SELECT ON venture_data.%I TO venture_completion',name);
  EXECUTE format('CREATE POLICY completion_evidence_read ON venture_data.%I FOR SELECT TO venture_completion USING(true)',name);
 END LOOP;
 FOREACH name IN ARRAY ARRAY['people','organizations','enrollments'] LOOP
  EXECUTE format('GRANT UPDATE(active) ON venture_data.%I TO venture_completion',name);
  EXECUTE format('CREATE POLICY completion_lifecycle_lock ON venture_data.%I FOR UPDATE TO venture_completion USING(true) WITH CHECK(false)',name);
 END LOOP;
END $$;
GRANT SELECT(org_id,course_id,quiz_id,attempt_id,person_id,submitted_at,workflow_attempt) ON venture_data.attempts TO venture_completion;
GRANT SELECT(org_id,course_id,lab_id,person_id,submission_id,submitted_at) ON venture_data.text_lab_submissions TO venture_completion;
GRANT SELECT(org_id,submission_id,score,reviewed_at) ON venture_data.lab_reviews TO venture_completion;
GRANT SELECT(org_id,submission_id,correction_id,score) ON venture_data.lab_corrections TO venture_completion;
GRANT SELECT(org_id,submission_id,correction_id,approved_at) ON venture_data.lab_correction_approvals TO venture_completion;
GRANT SELECT(org_id,attempt_id,score) ON venture_secret.graded_answers TO venture_completion;
CREATE POLICY completion_attempt_read ON venture_data.attempts FOR SELECT TO venture_completion USING(true);
CREATE POLICY completion_submission_read ON venture_data.text_lab_submissions FOR SELECT TO venture_completion USING(true);
CREATE POLICY completion_review_read ON venture_data.lab_reviews FOR SELECT TO venture_completion USING(true);
CREATE POLICY completion_correction_read ON venture_data.lab_corrections FOR SELECT TO venture_completion USING(true);
CREATE POLICY completion_approval_read ON venture_data.lab_correction_approvals FOR SELECT TO venture_completion USING(true);
CREATE POLICY completion_quiz_score_read ON venture_secret.graded_answers FOR SELECT TO venture_completion USING(true);
GRANT UPDATE(published) ON venture_data.quizzes TO venture_completion;
GRANT UPDATE(submitted_at) ON venture_data.attempts TO venture_completion;
CREATE POLICY completion_quiz_lock ON venture_data.quizzes FOR UPDATE TO venture_completion USING(true) WITH CHECK(false);
CREATE POLICY completion_attempt_lock ON venture_data.attempts FOR UPDATE TO venture_completion USING(true) WITH CHECK(false);
GRANT venture_completion TO CURRENT_USER WITH INHERIT FALSE,SET TRUE;
GRANT CREATE ON SCHEMA venture_cmd TO venture_completion;
SET LOCAL ROLE venture_completion;

CREATE FUNCTION venture_cmd.lock_completion_student(p_subject uuid,p_org uuid,p_course uuid) RETURNS uuid
LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid;
BEGIN
 SELECT person_id INTO actor FROM venture_data.people WHERE auth_subject=p_subject;
 IF actor IS NULL THEN RAISE EXCEPTION 'not permitted' USING ERRCODE='42501'; END IF;
 PERFORM 1 FROM venture_data.organizations WHERE org_id=p_org FOR SHARE;
 PERFORM 1 FROM venture_data.people WHERE person_id=actor FOR SHARE;
 PERFORM 1 FROM venture_data.enrollments WHERE org_id=p_org AND course_id=p_course AND person_id=actor FOR SHARE;
 IF NOT EXISTS(SELECT FROM venture_data.people p JOIN venture_data.enrollments e USING(person_id) JOIN venture_data.organizations o USING(org_id)
  WHERE p.person_id=actor AND p.auth_subject=p_subject AND p.active AND p.eligible_until>clock_timestamp() AND e.org_id=p_org AND e.course_id=p_course AND e.active AND o.active)
 THEN RAISE EXCEPTION 'not permitted' USING ERRCODE='42501'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(p_org::text||':'||p_course::text,630));
 IF NOT EXISTS(SELECT FROM venture_data.people p JOIN venture_data.enrollments e USING(person_id) JOIN venture_data.organizations o USING(org_id)
  WHERE p.person_id=actor AND p.auth_subject=p_subject AND p.active AND p.eligible_until>clock_timestamp() AND e.org_id=p_org AND e.course_id=p_course AND e.active AND o.active)
 THEN RAISE EXCEPTION 'not permitted' USING ERRCODE='42501'; END IF;
 RETURN actor;
END $$;

CREATE FUNCTION venture_cmd.evaluate_completion_evidence(p_org uuid,p_course uuid,p_person uuid,p_version int) RETURNS jsonb
LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
DECLARE item record; policy jsonb; quiz_results jsonb; lab_results jsonb; required_count int;
BEGIN
 SELECT snapshot INTO policy FROM venture_data.course_completion_policies WHERE org_id=p_org AND course_id=p_course AND version=p_version;
 IF policy IS NULL THEN RAISE EXCEPTION 'invalid completion policy' USING ERRCODE='22023'; END IF;
 -- Lock quiz publication/attempt state before observing released evidence.
 FOR item IN SELECT quiz_id FROM venture_data.completion_quiz_requirements WHERE org_id=p_org AND course_id=p_course AND version=p_version ORDER BY quiz_id LOOP
  PERFORM 1 FROM venture_data.quizzes WHERE org_id=p_org AND quiz_id=item.quiz_id FOR SHARE;
 END LOOP;
 FOR item IN SELECT a.attempt_id FROM venture_data.attempts a JOIN venture_data.completion_quiz_requirements r ON r.org_id=a.org_id AND r.course_id=a.course_id AND r.quiz_id=a.quiz_id
  WHERE r.org_id=p_org AND r.course_id=p_course AND r.version=p_version AND a.person_id=p_person AND a.workflow_attempt ORDER BY a.attempt_id FOR SHARE OF a LOOP
  PERFORM pg_advisory_xact_lock(hashtextextended(p_org::text||':'||item.attempt_id::text,632));
 END LOOP;
 -- First coordinate absent/new lab submissions, then the same review/correction locks as existing commands.
 FOR item IN SELECT lab_id FROM venture_data.completion_lab_requirements WHERE org_id=p_org AND course_id=p_course AND version=p_version ORDER BY lab_id LOOP
  PERFORM pg_advisory_xact_lock(hashtextextended(p_org::text||':'||item.lab_id::text||':'||p_person::text,0));
 END LOOP;
 FOR item IN SELECT s.submission_id FROM venture_data.text_lab_submissions s JOIN venture_data.completion_lab_requirements r ON r.org_id=s.org_id AND r.course_id=s.course_id AND r.lab_id=s.lab_id
  WHERE r.org_id=p_org AND r.course_id=p_course AND r.version=p_version AND s.person_id=p_person ORDER BY s.submission_id LOOP
  PERFORM pg_advisory_xact_lock(hashtextextended(p_org::text||':'||item.submission_id::text,0));
 END LOOP;
 SELECT coalesce(jsonb_agg(jsonb_build_object('assessmentId',r.quiz_id,'title',meta->>'title','edition',(meta->>'edition')::int,'minimumScore',r.minimum_score,
  'status',CASE WHEN NOT q.published THEN 'unavailable' WHEN a.submitted_at IS NULL THEN 'not_submitted' WHEN rel.attempt_id IS NULL THEN 'awaiting_release'
    WHEN g.score*100>=r.minimum_score THEN 'satisfied' ELSE 'below_minimum' END,
  'score',CASE WHEN q.published AND rel.attempt_id IS NOT NULL THEN g.score*100 END,
  'evidenceId',CASE WHEN q.published AND rel.attempt_id IS NOT NULL THEN a.attempt_id END,
  'gradedAt',CASE WHEN q.published THEN rel.released_at END,'correctionId',NULL) ORDER BY r.quiz_id),'[]'::jsonb) INTO quiz_results
 FROM venture_data.completion_quiz_requirements r JOIN venture_data.quizzes q ON q.org_id=r.org_id AND q.quiz_id=r.quiz_id
 JOIN LATERAL jsonb_array_elements(policy->'quizzes') meta ON (meta->>'assessmentId')::uuid=r.quiz_id
 LEFT JOIN venture_data.attempts a ON a.org_id=r.org_id AND a.quiz_id=r.quiz_id AND a.person_id=p_person AND a.workflow_attempt
 LEFT JOIN venture_data.quiz_grade_releases rel ON rel.org_id=a.org_id AND rel.attempt_id=a.attempt_id
 LEFT JOIN venture_secret.graded_answers g ON g.org_id=rel.org_id AND g.attempt_id=rel.attempt_id
 WHERE r.org_id=p_org AND r.course_id=p_course AND r.version=p_version;
 SELECT coalesce(jsonb_agg(jsonb_build_object('assessmentId',r.lab_id,'title',meta->>'title','edition',(meta->>'edition')::int,'minimumScore',r.minimum_score,
  'status',CASE WHEN s.submission_id IS NULL THEN 'not_submitted' WHEN rel.submission_id IS NULL THEN 'awaiting_release'
    WHEN coalesce(c.score,review.score)>=r.minimum_score THEN 'satisfied' ELSE 'below_minimum' END,
  'score',CASE WHEN rel.submission_id IS NOT NULL THEN coalesce(c.score,review.score) END,
  'evidenceId',rel.submission_id,'gradedAt',CASE WHEN rel.submission_id IS NOT NULL THEN coalesce(c.approved_at,rel.released_at) END,
  'correctionId',c.correction_id) ORDER BY r.lab_id),'[]'::jsonb) INTO lab_results
 FROM venture_data.completion_lab_requirements r JOIN LATERAL jsonb_array_elements(policy->'labs') meta ON (meta->>'assessmentId')::uuid=r.lab_id
 LEFT JOIN venture_data.text_lab_submissions s ON s.org_id=r.org_id AND s.lab_id=r.lab_id AND s.person_id=p_person
 LEFT JOIN venture_data.lab_grade_releases rel ON rel.org_id=s.org_id AND rel.submission_id=s.submission_id
 LEFT JOIN venture_data.lab_reviews review ON review.org_id=rel.org_id AND review.submission_id=rel.submission_id
 LEFT JOIN LATERAL(SELECT correction.correction_id,correction.score,approval.approved_at
  FROM venture_data.lab_corrections correction JOIN venture_data.lab_correction_approvals approval ON approval.org_id=correction.org_id AND approval.correction_id=correction.correction_id
  WHERE correction.org_id=rel.org_id AND correction.submission_id=rel.submission_id ORDER BY approval.approved_at DESC,correction.correction_id DESC LIMIT 1) c ON true
 WHERE r.org_id=p_org AND r.course_id=p_course AND r.version=p_version;
 required_count:=jsonb_array_length(quiz_results)+jsonb_array_length(lab_results);
 IF required_count<1 OR jsonb_array_length(quiz_results)<>jsonb_array_length(policy->'quizzes') OR jsonb_array_length(lab_results)<>jsonb_array_length(policy->'labs')
 THEN RAISE EXCEPTION 'incomplete completion policy' USING ERRCODE='55000'; END IF;
 RETURN jsonb_build_object('policyVersion',p_version,'checkedAt',clock_timestamp(),'eligible',
  NOT EXISTS(SELECT FROM jsonb_array_elements(quiz_results||lab_results) e WHERE e->>'status'<>'satisfied'),'quizzes',quiz_results,'labs',lab_results);
END $$;
REVOKE ALL ON FUNCTION venture_cmd.lock_completion_student(uuid,uuid,uuid),venture_cmd.evaluate_completion_evidence(uuid,uuid,uuid,int) FROM PUBLIC,anon,authenticated,venture_gateway,venture_worker;

CREATE FUNCTION venture_cmd.completion_status(p_subject uuid,p_org uuid,p_course uuid,p_expected int) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid; head int; evaluation jsonb; issued jsonb;
BEGIN
 actor:=venture_cmd.lock_completion_student(p_subject,p_org,p_course);
 SELECT coalesce(max(version),0) INTO head FROM venture_data.course_completion_policies WHERE org_id=p_org AND course_id=p_course;
 IF p_expected IS NULL OR p_expected<1 THEN RAISE EXCEPTION 'invalid version' USING ERRCODE='22023'; END IF;
 IF head<>p_expected THEN RAISE EXCEPTION 'completion policy changed' USING ERRCODE='P6321'; END IF;
 evaluation:=venture_cmd.evaluate_completion_evidence(p_org,p_course,actor,p_expected);
 PERFORM venture_cmd.lock_completion_student(p_subject,p_org,p_course);
 SELECT snapshot INTO issued FROM venture_data.course_completion_records WHERE org_id=p_org AND course_id=p_course AND person_id=actor AND policy_version=p_expected;
 RETURN jsonb_build_object('record',issued,'evaluation',evaluation,'isCurrentPolicy',true);
END $$;

CREATE FUNCTION venture_cmd.issue_completion_record(p_subject uuid,p_org uuid,p_course uuid,p_expected int) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid; head int; evaluation jsonb; issued jsonb; policy jsonb; record_id uuid:=gen_random_uuid(); issued_at timestamptz;
BEGIN
 actor:=venture_cmd.lock_completion_student(p_subject,p_org,p_course);
 IF p_expected IS NULL OR p_expected<1 THEN RAISE EXCEPTION 'invalid version' USING ERRCODE='22023'; END IF;
 SELECT coalesce(max(version),0) INTO head FROM venture_data.course_completion_policies WHERE org_id=p_org AND course_id=p_course;
 SELECT snapshot INTO issued FROM venture_data.course_completion_records WHERE org_id=p_org AND course_id=p_course AND person_id=actor AND policy_version=p_expected;
 IF issued IS NULL AND head<>p_expected THEN RAISE EXCEPTION 'completion policy changed' USING ERRCODE='P6321'; END IF;
 evaluation:=venture_cmd.evaluate_completion_evidence(p_org,p_course,actor,p_expected);
 PERFORM venture_cmd.lock_completion_student(p_subject,p_org,p_course);
 IF issued IS NULL THEN
  IF NOT (evaluation->>'eligible')::boolean THEN RAISE EXCEPTION 'requirements not satisfied' USING ERRCODE='P6322'; END IF;
  SELECT snapshot INTO policy FROM venture_data.course_completion_policies WHERE org_id=p_org AND course_id=p_course AND version=p_expected;
  issued_at:=clock_timestamp();
  SELECT jsonb_build_object('recordId',record_id,'courseId',p_course,'courseTitle',title,'policyVersion',p_expected,'issuedAt',issued_at,'policy',policy,'evidence',evaluation)
   INTO issued FROM venture_data.courses WHERE org_id=p_org AND course_id=p_course;
  INSERT INTO venture_data.course_completion_records(org_id,course_id,person_id,policy_version,record_id,issued_at,snapshot) VALUES(p_org,p_course,actor,p_expected,record_id,issued_at,issued);
  INSERT INTO venture_audit.completion_issue_events(org_id,record_id,actor) VALUES(p_org,record_id,actor);
 END IF;
 RETURN jsonb_build_object('record',issued,'evaluation',evaluation,'isCurrentPolicy',head=p_expected);
END $$;

CREATE FUNCTION venture_cmd.completion_record(p_subject uuid,p_org uuid,p_course uuid,p_version int) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid; head int; issued jsonb; evaluation jsonb;
BEGIN
 actor:=venture_cmd.lock_completion_student(p_subject,p_org,p_course);
 IF p_version IS NULL OR p_version<1 THEN RAISE EXCEPTION 'invalid version' USING ERRCODE='22023'; END IF;
 SELECT snapshot INTO issued FROM venture_data.course_completion_records WHERE org_id=p_org AND course_id=p_course AND person_id=actor AND policy_version=p_version;
 IF issued IS NULL THEN RETURN NULL; END IF;
 evaluation:=venture_cmd.evaluate_completion_evidence(p_org,p_course,actor,p_version);
 PERFORM venture_cmd.lock_completion_student(p_subject,p_org,p_course);
 SELECT max(version) INTO head FROM venture_data.course_completion_policies WHERE org_id=p_org AND course_id=p_course;
 RETURN jsonb_build_object('record',issued,'evaluation',evaluation,'isCurrentPolicy',head=p_version);
END $$;

CREATE FUNCTION venture_cmd.completion_record_history(p_subject uuid,p_org uuid,p_course uuid,p_before int) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid; result jsonb;
BEGIN
 actor:=venture_cmd.lock_completion_student(p_subject,p_org,p_course);
 IF p_before IS NOT NULL AND p_before<1 THEN RAISE EXCEPTION 'invalid cursor' USING ERRCODE='22023'; END IF;
 WITH bounded AS(SELECT record_id,policy_version,issued_at FROM venture_data.course_completion_records WHERE org_id=p_org AND course_id=p_course AND person_id=actor
  AND (p_before IS NULL OR policy_version<p_before) ORDER BY policy_version DESC LIMIT 21),page AS(SELECT *,row_number() OVER(ORDER BY policy_version DESC) AS position FROM bounded)
 SELECT jsonb_build_object('records',coalesce(jsonb_agg(jsonb_build_object('recordId',record_id,'policyVersion',policy_version,'issuedAt',issued_at) ORDER BY position) FILTER(WHERE position<=20),'[]'::jsonb),
  'nextBeforeVersion',CASE WHEN count(*)>20 THEN min(policy_version) FILTER(WHERE position<=20) END) INTO result FROM page;
 PERFORM venture_cmd.lock_completion_student(p_subject,p_org,p_course);
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION venture_cmd.completion_status(uuid,uuid,uuid,int),venture_cmd.issue_completion_record(uuid,uuid,uuid,int),venture_cmd.completion_record(uuid,uuid,uuid,int),venture_cmd.completion_record_history(uuid,uuid,uuid,int) FROM PUBLIC,anon,authenticated,venture_worker;
GRANT EXECUTE ON FUNCTION venture_cmd.completion_status(uuid,uuid,uuid,int),venture_cmd.issue_completion_record(uuid,uuid,uuid,int),venture_cmd.completion_record(uuid,uuid,uuid,int),venture_cmd.completion_record_history(uuid,uuid,uuid,int) TO venture_gateway;
RESET ROLE;
COMMENT ON TABLE venture_data.course_completion_records IS 'venture synthetic private completion 20261228210000';
REVOKE CREATE ON SCHEMA venture_cmd FROM venture_completion;
GRANT venture_completion TO CURRENT_USER WITH INHERIT FALSE,SET FALSE;
COMMIT;
