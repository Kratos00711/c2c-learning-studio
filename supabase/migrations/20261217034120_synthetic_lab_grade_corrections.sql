BEGIN;
SET LOCAL search_path=pg_catalog,pg_temp;
CREATE TABLE venture_data.lab_corrections (
 org_id uuid NOT NULL, submission_id uuid NOT NULL, correction_id uuid NOT NULL,
 proposed_by uuid NOT NULL REFERENCES venture_data.people, score smallint NOT NULL CHECK(score BETWEEN 0 AND 100),
 feedback text NOT NULL CHECK(char_length(feedback)<=2000),
 reason text NOT NULL CHECK(char_length(btrim(reason)) BETWEEN 1 AND 500),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(org_id,correction_id), UNIQUE(org_id,submission_id,correction_id),
 FOREIGN KEY(org_id,submission_id) REFERENCES venture_data.lab_grade_releases(org_id,submission_id)
);
CREATE TABLE venture_data.lab_correction_approvals (
 org_id uuid NOT NULL, submission_id uuid NOT NULL, correction_id uuid NOT NULL,
 approved_by uuid NOT NULL REFERENCES venture_data.people, approved_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(org_id,correction_id),
 FOREIGN KEY(org_id,submission_id,correction_id) REFERENCES venture_data.lab_corrections(org_id,submission_id,correction_id)
);
CREATE TABLE venture_audit.lab_correction_events (
 org_id uuid NOT NULL, correction_id uuid NOT NULL, action text NOT NULL CHECK(action IN ('proposed','approved')),
 actor uuid NOT NULL REFERENCES venture_data.people, occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(org_id,correction_id,action),
 FOREIGN KEY(org_id,correction_id) REFERENCES venture_data.lab_corrections(org_id,correction_id)
);
ALTER TABLE venture_data.lab_corrections ENABLE ROW LEVEL SECURITY;
ALTER TABLE venture_data.lab_corrections FORCE ROW LEVEL SECURITY;
ALTER TABLE venture_data.lab_correction_approvals ENABLE ROW LEVEL SECURITY;
ALTER TABLE venture_data.lab_correction_approvals FORCE ROW LEVEL SECURITY;
ALTER TABLE venture_audit.lab_correction_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE venture_audit.lab_correction_events FORCE ROW LEVEL SECURITY;
GRANT SELECT,INSERT ON venture_data.lab_corrections,venture_data.lab_correction_approvals TO venture_lab_reviewer;
GRANT INSERT ON venture_audit.lab_correction_events TO venture_lab_reviewer;
GRANT SELECT ON venture_data.lab_corrections,venture_data.lab_correction_approvals TO venture_lab_student;
CREATE POLICY reviewer_corrections ON venture_data.lab_corrections TO venture_lab_reviewer USING(true) WITH CHECK(true);
CREATE POLICY reviewer_approvals ON venture_data.lab_correction_approvals TO venture_lab_reviewer USING(true) WITH CHECK(true);
CREATE POLICY correction_audit_insert ON venture_audit.lab_correction_events FOR INSERT TO venture_lab_reviewer WITH CHECK(true);
CREATE POLICY student_corrections ON venture_data.lab_corrections FOR SELECT TO venture_lab_student USING(true);
CREATE POLICY student_approvals ON venture_data.lab_correction_approvals FOR SELECT TO venture_lab_student USING(true);

CREATE FUNCTION venture_cmd.lab_correction_actor(p_subject uuid,p_org uuid,p_submission uuid) RETURNS uuid
LANGUAGE sql STABLE SET search_path=pg_catalog,pg_temp AS $$
 SELECT p.person_id FROM venture_data.people p
 JOIN venture_data.org_members m USING(person_id) JOIN venture_data.organizations o USING(org_id)
 JOIN venture_data.course_staff staff USING(org_id,person_id)
 JOIN venture_data.text_lab_submissions sub ON (sub.org_id,sub.course_id)=(staff.org_id,staff.course_id)
 JOIN venture_data.people learner ON learner.person_id=sub.person_id
 JOIN venture_data.enrollments e ON (e.org_id,e.course_id,e.person_id)=(sub.org_id,sub.course_id,sub.person_id)
 JOIN venture_data.lab_grade_releases rel ON (rel.org_id,rel.submission_id)=(sub.org_id,sub.submission_id)
 WHERE p.auth_subject=p_subject AND p.active AND p.eligible_until>clock_timestamp() AND m.active AND o.active
 AND staff.can_grade AND sub.org_id=p_org AND sub.submission_id=p_submission AND sub.person_id<>p.person_id
 AND learner.active AND learner.eligible_until>clock_timestamp() AND e.active
$$;

CREATE FUNCTION venture_cmd.propose_lab_correction(p_subject uuid,p_org uuid,p_submission uuid,p_correction uuid,p_score int,p_feedback text,p_reason text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid; prior record;
BEGIN
 IF p_correction IS NULL OR p_score IS NULL OR p_score NOT BETWEEN 0 AND 100 OR p_feedback IS NULL
 OR char_length(p_feedback)>2000 OR p_reason IS NULL OR char_length(btrim(p_reason)) NOT BETWEEN 1 AND 500
 THEN RAISE EXCEPTION 'invalid input' USING ERRCODE='22023'; END IF;
 actor := venture_cmd.lab_correction_actor(p_subject,p_org,p_submission);
 IF actor IS NULL THEN RAISE EXCEPTION 'not permitted' USING ERRCODE='42501'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(p_org::text||':'||p_submission::text,0));
 SELECT * INTO prior FROM venture_data.lab_corrections WHERE org_id=p_org AND correction_id=p_correction;
 IF FOUND THEN
  IF prior.submission_id=p_submission AND prior.proposed_by=actor AND prior.score=p_score
   AND prior.feedback=p_feedback AND prior.reason=btrim(p_reason) THEN RETURN p_correction; END IF;
  RAISE EXCEPTION 'correction conflict' USING ERRCODE='55000';
 END IF;
 IF EXISTS(SELECT FROM venture_data.lab_corrections c LEFT JOIN venture_data.lab_correction_approvals a
  ON (a.org_id,a.correction_id)=(c.org_id,c.correction_id)
  WHERE c.org_id=p_org AND c.submission_id=p_submission AND a.correction_id IS NULL)
 THEN RAISE EXCEPTION 'correction pending' USING ERRCODE='55000'; END IF;
 INSERT INTO venture_data.lab_corrections(org_id,submission_id,correction_id,proposed_by,score,feedback,reason)
 VALUES(p_org,p_submission,p_correction,actor,p_score,p_feedback,btrim(p_reason));
 INSERT INTO venture_audit.lab_correction_events(org_id,correction_id,action,actor) VALUES(p_org,p_correction,'proposed',actor);
 RETURN p_correction;
END $$;

CREATE FUNCTION venture_cmd.approve_lab_correction(p_subject uuid,p_org uuid,p_submission uuid,p_correction uuid)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid; proposer uuid; approved uuid;
BEGIN
 actor := venture_cmd.lab_correction_actor(p_subject,p_org,p_submission);
 IF actor IS NULL THEN RAISE EXCEPTION 'not permitted' USING ERRCODE='42501'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(p_org::text||':'||p_submission::text,0));
 SELECT proposed_by INTO proposer FROM venture_data.lab_corrections
 WHERE (org_id,submission_id,correction_id)=(p_org,p_submission,p_correction);
 IF proposer IS NULL OR proposer=actor THEN RAISE EXCEPTION 'not permitted' USING ERRCODE='42501'; END IF;
 SELECT approved_by INTO approved FROM venture_data.lab_correction_approvals WHERE org_id=p_org AND correction_id=p_correction;
 IF approved IS NOT NULL THEN
  IF approved=actor THEN RETURN 'approved'; END IF;
  RAISE EXCEPTION 'correction already approved' USING ERRCODE='55000';
 END IF;
 INSERT INTO venture_data.lab_correction_approvals(org_id,submission_id,correction_id,approved_by) VALUES(p_org,p_submission,p_correction,actor);
 INSERT INTO venture_audit.lab_correction_events(org_id,correction_id,action,actor) VALUES(p_org,p_correction,'approved',actor);
 RETURN 'approved';
END $$;

CREATE FUNCTION venture_cmd.lab_correction_queue(p_subject uuid,p_org uuid,p_submission uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
BEGIN
 IF venture_cmd.lab_correction_actor(p_subject,p_org,p_submission) IS NULL
 THEN RAISE EXCEPTION 'not permitted' USING ERRCODE='42501'; END IF;
 RETURN (SELECT coalesce(jsonb_agg(to_jsonb(item)),'[]'::jsonb) FROM (
  SELECT c.correction_id AS "correctionId",c.proposed_by AS "proposedBy",c.score,c.feedback,c.reason,
    c.created_at AS "createdAt",a.approved_by AS "approvedBy",a.approved_at AS "approvedAt"
  FROM venture_data.lab_corrections c LEFT JOIN venture_data.lab_correction_approvals a
    ON (a.org_id,a.correction_id)=(c.org_id,c.correction_id)
  WHERE c.org_id=p_org AND c.submission_id=p_submission
  ORDER BY c.created_at DESC,c.correction_id DESC LIMIT 100
 ) item);
END $$;
REVOKE ALL ON FUNCTION venture_cmd.lab_correction_actor(uuid,uuid,uuid),venture_cmd.propose_lab_correction(uuid,uuid,uuid,uuid,int,text,text),
 venture_cmd.approve_lab_correction(uuid,uuid,uuid,uuid),venture_cmd.lab_correction_queue(uuid,uuid,uuid)
 FROM PUBLIC,anon,authenticated,venture_worker;
GRANT EXECUTE ON FUNCTION venture_cmd.propose_lab_correction(uuid,uuid,uuid,uuid,int,text,text),
 venture_cmd.approve_lab_correction(uuid,uuid,uuid,uuid),venture_cmd.lab_correction_queue(uuid,uuid,uuid) TO venture_gateway;
COMMENT ON TABLE venture_data.lab_corrections IS 'venture synthetic grade corrections 20261217034120';
GRANT venture_lab_reviewer,venture_lab_student TO CURRENT_USER WITH INHERIT FALSE, SET TRUE;
GRANT USAGE,CREATE ON SCHEMA venture_cmd TO venture_lab_reviewer,venture_lab_student;
ALTER FUNCTION venture_cmd.lab_correction_actor(uuid,uuid,uuid) OWNER TO venture_lab_reviewer;
ALTER FUNCTION venture_cmd.propose_lab_correction(uuid,uuid,uuid,uuid,int,text,text) OWNER TO venture_lab_reviewer;
ALTER FUNCTION venture_cmd.approve_lab_correction(uuid,uuid,uuid,uuid) OWNER TO venture_lab_reviewer;
ALTER FUNCTION venture_cmd.lab_correction_queue(uuid,uuid,uuid) OWNER TO venture_lab_reviewer;
SET LOCAL ROLE venture_lab_student;
CREATE OR REPLACE FUNCTION venture_cmd.released_lab_grades(p_subject uuid,p_org uuid) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
 SELECT coalesce(jsonb_agg(to_jsonb(item)),'[]'::jsonb) FROM (
  SELECT s.lab_id AS "labId",coalesce(c.score,r.score) AS score,coalesce(c.feedback,r.feedback) AS feedback,
   coalesce(c.approved_at,rel.released_at) AS "releasedAt"
  FROM venture_data.people p JOIN venture_data.enrollments e USING(person_id)
  JOIN venture_data.organizations o USING(org_id)
  JOIN venture_data.text_lab_submissions s USING(org_id,course_id,person_id)
  JOIN venture_data.lab_grade_releases rel USING(org_id,submission_id)
  JOIN venture_data.lab_reviews r USING(org_id,submission_id)
  LEFT JOIN LATERAL (
   SELECT correction.score,correction.feedback,approval.approved_at
   FROM venture_data.lab_corrections correction JOIN venture_data.lab_correction_approvals approval
    ON (approval.org_id,approval.correction_id)=(correction.org_id,correction.correction_id)
   WHERE correction.org_id=s.org_id AND correction.submission_id=s.submission_id
   ORDER BY approval.approved_at DESC,correction.correction_id DESC LIMIT 1
  ) c ON true
  WHERE p.auth_subject=p_subject AND p.active AND p.eligible_until>clock_timestamp()
   AND e.org_id=p_org AND e.active AND o.active
  ORDER BY rel.released_at DESC,s.submission_id LIMIT 100
 ) item
$$;
RESET ROLE;
REVOKE CREATE ON SCHEMA venture_cmd FROM venture_lab_reviewer,venture_lab_student;
GRANT venture_lab_reviewer,venture_lab_student TO CURRENT_USER WITH INHERIT FALSE, SET FALSE;
COMMIT;
