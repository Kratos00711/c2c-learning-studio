BEGIN;
SET LOCAL search_path=pg_catalog,pg_temp;
CREATE TABLE venture_data.lab_correction_rejections (
 org_id uuid NOT NULL, submission_id uuid NOT NULL, correction_id uuid NOT NULL,
 rejected_by uuid NOT NULL REFERENCES venture_data.people,
 reason text NOT NULL CHECK(char_length(btrim(reason)) BETWEEN 1 AND 500),
 rejected_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(org_id,correction_id),
 FOREIGN KEY(org_id,submission_id,correction_id) REFERENCES venture_data.lab_corrections(org_id,submission_id,correction_id)
);
ALTER TABLE venture_data.lab_correction_rejections ENABLE ROW LEVEL SECURITY;
ALTER TABLE venture_data.lab_correction_rejections FORCE ROW LEVEL SECURITY;
GRANT SELECT,INSERT ON venture_data.lab_correction_rejections TO venture_lab_reviewer;
CREATE POLICY reviewer_rejections ON venture_data.lab_correction_rejections TO venture_lab_reviewer USING(true) WITH CHECK(true);
ALTER TABLE venture_audit.lab_correction_events DROP CONSTRAINT lab_correction_events_action_check;
ALTER TABLE venture_audit.lab_correction_events ADD CONSTRAINT lab_correction_events_action_check CHECK(action IN ('proposed','approved','rejected'));
-- Row locks coordinate with ordinary UPDATE/DELETE lifecycle changes. Only definer functions are callable by the gateway.
GRANT UPDATE(active) ON venture_data.organizations,venture_data.people,venture_data.org_members,venture_data.enrollments TO venture_lab_reviewer;
GRANT UPDATE(can_grade) ON venture_data.course_staff TO venture_lab_reviewer;
CREATE POLICY correction_lock_org ON venture_data.organizations FOR UPDATE TO venture_lab_reviewer USING(true) WITH CHECK(false);
CREATE POLICY correction_lock_people ON venture_data.people FOR UPDATE TO venture_lab_reviewer USING(true) WITH CHECK(false);
CREATE POLICY correction_lock_members ON venture_data.org_members FOR UPDATE TO venture_lab_reviewer USING(true) WITH CHECK(false);
CREATE POLICY correction_lock_staff ON venture_data.course_staff FOR UPDATE TO venture_lab_reviewer USING(true) WITH CHECK(false);
CREATE POLICY correction_lock_enrollment ON venture_data.enrollments FOR UPDATE TO venture_lab_reviewer USING(true) WITH CHECK(false);
COMMENT ON TABLE venture_data.lab_correction_rejections IS 'venture synthetic correction rejection 20261217064634';
GRANT venture_lab_reviewer TO CURRENT_USER WITH INHERIT FALSE, SET TRUE;
GRANT CREATE ON SCHEMA venture_cmd TO venture_lab_reviewer;
SET LOCAL ROLE venture_lab_reviewer;
CREATE OR REPLACE FUNCTION venture_cmd.lab_correction_actor(p_subject uuid,p_org uuid,p_submission uuid) RETURNS uuid
LANGUAGE plpgsql VOLATILE SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid; learner uuid; course uuid; permitted uuid;
BEGIN
 SELECT person_id,course_id INTO learner,course FROM venture_data.text_lab_submissions
 WHERE org_id=p_org AND submission_id=p_submission;
 IF NOT FOUND THEN RETURN NULL; END IF;
 SELECT person_id INTO actor FROM venture_data.people WHERE auth_subject=p_subject;
 IF actor IS NULL OR actor=learner THEN RETURN NULL; END IF;
 PERFORM 1 FROM venture_data.organizations WHERE org_id=p_org FOR SHARE;
 PERFORM 1 FROM venture_data.people WHERE person_id IN (actor,learner) ORDER BY person_id FOR SHARE;
 PERFORM 1 FROM venture_data.org_members WHERE org_id=p_org AND person_id=actor FOR SHARE;
 PERFORM 1 FROM venture_data.course_staff WHERE org_id=p_org AND course_id=course AND person_id=actor FOR SHARE;
 PERFORM 1 FROM venture_data.enrollments WHERE org_id=p_org AND course_id=course AND person_id=learner FOR SHARE;
 SELECT p.person_id INTO permitted FROM venture_data.people p
 JOIN venture_data.org_members m USING(person_id) JOIN venture_data.organizations o USING(org_id)
 JOIN venture_data.course_staff staff USING(org_id,person_id)
 JOIN venture_data.text_lab_submissions sub ON (sub.org_id,sub.course_id)=(staff.org_id,staff.course_id)
 JOIN venture_data.people student ON student.person_id=sub.person_id
 JOIN venture_data.enrollments e ON (e.org_id,e.course_id,e.person_id)=(sub.org_id,sub.course_id,sub.person_id)
 JOIN venture_data.lab_grade_releases rel ON (rel.org_id,rel.submission_id)=(sub.org_id,sub.submission_id)
 WHERE p.auth_subject=p_subject AND p.active AND p.eligible_until>clock_timestamp() AND m.active AND o.active
 AND staff.can_grade AND sub.org_id=p_org AND sub.submission_id=p_submission AND sub.person_id<>p.person_id
 AND student.active AND student.eligible_until>clock_timestamp() AND e.active;
 RETURN permitted;
END $$;

CREATE FUNCTION venture_cmd.reject_lab_correction(p_subject uuid,p_org uuid,p_submission uuid,p_correction uuid,p_reason text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid; proposer uuid; prior record;
BEGIN
 IF p_reason IS NULL OR char_length(btrim(p_reason)) NOT BETWEEN 1 AND 500 THEN RAISE EXCEPTION 'invalid input' USING ERRCODE='22023'; END IF;
 actor := venture_cmd.lab_correction_actor(p_subject,p_org,p_submission);
 IF actor IS NULL THEN RAISE EXCEPTION 'not permitted' USING ERRCODE='42501'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(p_org::text||':'||p_submission::text,0));
 IF venture_cmd.lab_correction_actor(p_subject,p_org,p_submission) IS DISTINCT FROM actor THEN RAISE EXCEPTION 'not permitted' USING ERRCODE='42501'; END IF;
 SELECT proposed_by INTO proposer FROM venture_data.lab_corrections WHERE (org_id,submission_id,correction_id)=(p_org,p_submission,p_correction);
 IF proposer IS NULL OR proposer=actor THEN RAISE EXCEPTION 'not permitted' USING ERRCODE='42501'; END IF;
 SELECT rejected_by,reason INTO prior FROM venture_data.lab_correction_rejections WHERE org_id=p_org AND correction_id=p_correction;
 IF FOUND THEN
  IF prior.rejected_by=actor AND prior.reason=btrim(p_reason) THEN RETURN 'rejected'; END IF;
  RAISE EXCEPTION 'already rejected' USING ERRCODE='55000';
 END IF;
 IF EXISTS(SELECT FROM venture_data.lab_correction_approvals WHERE org_id=p_org AND correction_id=p_correction)
 THEN RAISE EXCEPTION 'already approved' USING ERRCODE='55000'; END IF;
 INSERT INTO venture_data.lab_correction_rejections(org_id,submission_id,correction_id,rejected_by,reason)
 VALUES(p_org,p_submission,p_correction,actor,btrim(p_reason));
 INSERT INTO venture_audit.lab_correction_events(org_id,correction_id,action,actor) VALUES(p_org,p_correction,'rejected',actor);
 RETURN 'rejected';
END $$;
REVOKE ALL ON FUNCTION venture_cmd.reject_lab_correction(uuid,uuid,uuid,uuid,text) FROM PUBLIC,anon,authenticated,venture_worker;
GRANT EXECUTE ON FUNCTION venture_cmd.reject_lab_correction(uuid,uuid,uuid,uuid,text) TO venture_gateway;
CREATE OR REPLACE FUNCTION venture_cmd.propose_lab_correction(p_subject uuid,p_org uuid,p_submission uuid,p_correction uuid,p_score int,p_feedback text,p_reason text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid; prior record;
BEGIN
 IF p_correction IS NULL OR p_score IS NULL OR p_score NOT BETWEEN 0 AND 100 OR p_feedback IS NULL
 OR char_length(p_feedback)>2000 OR p_reason IS NULL OR char_length(btrim(p_reason)) NOT BETWEEN 1 AND 500
 THEN RAISE EXCEPTION 'invalid input' USING ERRCODE='22023'; END IF;
 actor := venture_cmd.lab_correction_actor(p_subject,p_org,p_submission);
 IF actor IS NULL THEN RAISE EXCEPTION 'not permitted' USING ERRCODE='42501'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(p_org::text||':'||p_submission::text,0));
 IF venture_cmd.lab_correction_actor(p_subject,p_org,p_submission) IS DISTINCT FROM actor THEN RAISE EXCEPTION 'not permitted' USING ERRCODE='42501'; END IF;
 SELECT * INTO prior FROM venture_data.lab_corrections WHERE org_id=p_org AND correction_id=p_correction;
 IF FOUND THEN
  IF prior.submission_id=p_submission AND prior.proposed_by=actor AND prior.score=p_score
   AND prior.feedback=p_feedback AND prior.reason=btrim(p_reason) THEN RETURN p_correction; END IF;
  RAISE EXCEPTION 'correction conflict' USING ERRCODE='55000';
 END IF;
 IF EXISTS(SELECT FROM venture_data.lab_corrections c LEFT JOIN venture_data.lab_correction_approvals a ON (a.org_id,a.correction_id)=(c.org_id,c.correction_id)
  LEFT JOIN venture_data.lab_correction_rejections r ON (r.org_id,r.correction_id)=(c.org_id,c.correction_id)
  WHERE c.org_id=p_org AND c.submission_id=p_submission AND a.correction_id IS NULL AND r.correction_id IS NULL)
 THEN RAISE EXCEPTION 'correction pending' USING ERRCODE='55000'; END IF;
 INSERT INTO venture_data.lab_corrections(org_id,submission_id,correction_id,proposed_by,score,feedback,reason)
 VALUES(p_org,p_submission,p_correction,actor,p_score,p_feedback,btrim(p_reason));
 INSERT INTO venture_audit.lab_correction_events(org_id,correction_id,action,actor) VALUES(p_org,p_correction,'proposed',actor);
 RETURN p_correction;
END $$;
CREATE OR REPLACE FUNCTION venture_cmd.approve_lab_correction(p_subject uuid,p_org uuid,p_submission uuid,p_correction uuid)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid; proposer uuid; approved uuid;
BEGIN
 actor := venture_cmd.lab_correction_actor(p_subject,p_org,p_submission);
 IF actor IS NULL THEN RAISE EXCEPTION 'not permitted' USING ERRCODE='42501'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(p_org::text||':'||p_submission::text,0));
 IF venture_cmd.lab_correction_actor(p_subject,p_org,p_submission) IS DISTINCT FROM actor THEN RAISE EXCEPTION 'not permitted' USING ERRCODE='42501'; END IF;
 SELECT proposed_by INTO proposer FROM venture_data.lab_corrections
 WHERE (org_id,submission_id,correction_id)=(p_org,p_submission,p_correction);
 IF proposer IS NULL OR proposer=actor THEN RAISE EXCEPTION 'not permitted' USING ERRCODE='42501'; END IF;
 IF EXISTS(SELECT FROM venture_data.lab_correction_rejections WHERE org_id=p_org AND correction_id=p_correction) THEN RAISE EXCEPTION 'already rejected' USING ERRCODE='55000'; END IF;
 SELECT approved_by INTO approved FROM venture_data.lab_correction_approvals WHERE org_id=p_org AND correction_id=p_correction;
 IF approved IS NOT NULL THEN
  IF approved=actor THEN RETURN 'approved'; END IF;
  RAISE EXCEPTION 'correction already approved' USING ERRCODE='55000';
 END IF;
 INSERT INTO venture_data.lab_correction_approvals(org_id,submission_id,correction_id,approved_by) VALUES(p_org,p_submission,p_correction,actor);
 INSERT INTO venture_audit.lab_correction_events(org_id,correction_id,action,actor) VALUES(p_org,p_correction,'approved',actor);
 RETURN 'approved';
END $$;
CREATE OR REPLACE FUNCTION venture_cmd.lab_correction_queue(p_subject uuid,p_org uuid,p_submission uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
BEGIN
 IF venture_cmd.lab_correction_actor(p_subject,p_org,p_submission) IS NULL
 THEN RAISE EXCEPTION 'not permitted' USING ERRCODE='42501'; END IF;
 RETURN (SELECT coalesce(jsonb_agg(to_jsonb(item)),'[]'::jsonb) FROM (
  SELECT c.correction_id AS "correctionId",c.proposed_by AS "proposedBy",c.score,c.feedback,c.reason,
    c.created_at AS "createdAt",a.approved_by AS "approvedBy",a.approved_at AS "approvedAt",r.rejected_by AS "rejectedBy",r.reason AS "rejectionReason",r.rejected_at AS "rejectedAt"
  FROM venture_data.lab_corrections c LEFT JOIN venture_data.lab_correction_approvals a
    ON (a.org_id,a.correction_id)=(c.org_id,c.correction_id)
  LEFT JOIN venture_data.lab_correction_rejections r ON (r.org_id,r.correction_id)=(c.org_id,c.correction_id)
  WHERE c.org_id=p_org AND c.submission_id=p_submission
  ORDER BY c.created_at DESC,c.correction_id DESC LIMIT 100
 ) item);
END $$;
RESET ROLE;
REVOKE CREATE ON SCHEMA venture_cmd FROM venture_lab_reviewer;
GRANT venture_lab_reviewer TO CURRENT_USER WITH INHERIT FALSE, SET FALSE;
COMMIT;
