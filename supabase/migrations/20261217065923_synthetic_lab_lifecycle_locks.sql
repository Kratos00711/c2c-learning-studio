BEGIN;
SET LOCAL search_path=pg_catalog,pg_temp;
GRANT UPDATE(active) ON venture_data.organizations,venture_data.people,venture_data.enrollments TO venture_lab_student;
CREATE POLICY lab_lock_org ON venture_data.organizations FOR UPDATE TO venture_lab_student USING(true) WITH CHECK(false);
CREATE POLICY lab_lock_people ON venture_data.people FOR UPDATE TO venture_lab_student USING(true) WITH CHECK(false);
CREATE POLICY lab_lock_enrollment ON venture_data.enrollments FOR UPDATE TO venture_lab_student USING(true) WITH CHECK(false);
GRANT venture_lab_reviewer,venture_lab_student TO CURRENT_USER WITH INHERIT FALSE, SET TRUE;
GRANT CREATE ON SCHEMA venture_cmd TO venture_lab_reviewer,venture_lab_student;
SET LOCAL ROLE venture_lab_reviewer;
CREATE FUNCTION venture_cmd.lab_review_actor(p_subject uuid,p_org uuid,p_submission uuid) RETURNS uuid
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
 WHERE p.auth_subject=p_subject AND p.active AND p.eligible_until>clock_timestamp() AND m.active AND o.active
 AND staff.can_grade AND sub.org_id=p_org AND sub.submission_id=p_submission AND sub.person_id<>p.person_id
 AND student.active AND student.eligible_until>clock_timestamp() AND e.active;
 RETURN permitted;
END $$;
REVOKE ALL ON FUNCTION venture_cmd.lab_review_actor(uuid,uuid,uuid) FROM PUBLIC,anon,authenticated,venture_gateway,venture_worker;
CREATE OR REPLACE FUNCTION venture_cmd.review_text_lab(p_subject uuid,p_org uuid,p_submission uuid,p_score int,p_feedback text) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid; existing record; student uuid;
BEGIN
 IF p_score IS NULL OR p_score NOT BETWEEN 0 AND 100 OR p_feedback IS NULL OR char_length(p_feedback)>2000
 THEN RAISE EXCEPTION 'invalid input' USING ERRCODE='22023'; END IF;
 actor := venture_cmd.lab_review_actor(p_subject,p_org,p_submission);
 IF actor IS NULL THEN RAISE EXCEPTION 'not permitted' USING ERRCODE='42501'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(p_org::text||':'||p_submission::text,0));
 IF venture_cmd.lab_review_actor(p_subject,p_org,p_submission) IS DISTINCT FROM actor
 THEN RAISE EXCEPTION 'not permitted' USING ERRCODE='42501'; END IF;
 IF actor IS NULL THEN RAISE EXCEPTION 'not permitted' USING ERRCODE='42501'; END IF;
 INSERT INTO venture_data.lab_reviews(org_id,submission_id,reviewer,score,feedback)
 VALUES(p_org,p_submission,actor,p_score,p_feedback) ON CONFLICT DO NOTHING;
 IF NOT FOUND THEN
   SELECT reviewer,score,feedback INTO existing FROM venture_data.lab_reviews WHERE org_id=p_org AND submission_id=p_submission;
   IF existing.reviewer=actor AND existing.score=p_score AND existing.feedback=p_feedback THEN RETURN 'reviewed'; END IF;
   RAISE EXCEPTION 'review already final' USING ERRCODE='55000';
 END IF;
 INSERT INTO venture_audit.lab_review_events(org_id,submission_id,action,actor) VALUES(p_org,p_submission,'review',actor);
 RETURN 'reviewed';
END $$;
CREATE OR REPLACE FUNCTION venture_cmd.release_lab_grade(p_subject uuid,p_org uuid,p_submission uuid) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid;
BEGIN
 actor := venture_cmd.lab_review_actor(p_subject,p_org,p_submission);
 IF actor IS NULL THEN RAISE EXCEPTION 'not permitted' USING ERRCODE='42501'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(p_org::text||':'||p_submission::text,0));
 IF venture_cmd.lab_review_actor(p_subject,p_org,p_submission) IS DISTINCT FROM actor
 THEN RAISE EXCEPTION 'not permitted' USING ERRCODE='42501'; END IF;
 IF actor IS NULL THEN RAISE EXCEPTION 'not permitted' USING ERRCODE='42501'; END IF;
 IF NOT EXISTS(SELECT FROM venture_data.lab_reviews WHERE org_id=p_org AND submission_id=p_submission) THEN RAISE EXCEPTION 'not permitted' USING ERRCODE='42501'; END IF;
 INSERT INTO venture_data.lab_grade_releases VALUES(p_org,p_submission,actor,clock_timestamp()) ON CONFLICT DO NOTHING;
 IF NOT FOUND THEN RETURN 'released'; END IF;
 INSERT INTO venture_audit.lab_review_events(org_id,submission_id,action,actor) VALUES(p_org,p_submission,'release',actor);
 RETURN 'released';
END $$;
COMMENT ON FUNCTION venture_cmd.lab_review_actor(uuid,uuid,uuid) IS 'venture synthetic lab lifecycle locks 20261217065923';
RESET ROLE;
SET LOCAL ROLE venture_lab_student;
CREATE OR REPLACE FUNCTION venture_cmd.submit_text_lab(p_subject uuid,p_org uuid,p_lab uuid,p_content text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid; course uuid; prior record; receipt uuid;
BEGIN
 IF p_content IS NULL OR octet_length(p_content) NOT BETWEEN 1 AND 65536 OR btrim(p_content)=''
 THEN RAISE EXCEPTION 'invalid input' USING ERRCODE='22023'; END IF;
 SELECT p.person_id,l.course_id INTO actor,course FROM venture_data.people p
 JOIN venture_data.text_labs l ON l.org_id=p_org AND l.lab_id=p_lab
 WHERE p.auth_subject=p_subject;
 IF actor IS NULL OR course IS NULL THEN RAISE EXCEPTION 'not permitted' USING ERRCODE='42501'; END IF;
 PERFORM 1 FROM venture_data.organizations WHERE org_id=p_org FOR SHARE;
 PERFORM 1 FROM venture_data.people WHERE person_id=actor FOR SHARE;
 PERFORM 1 FROM venture_data.enrollments WHERE org_id=p_org AND course_id=course AND person_id=actor FOR SHARE;
 PERFORM pg_advisory_xact_lock(hashtextextended(p_org::text||':'||p_lab::text||':'||actor::text,0));
 IF NOT EXISTS (SELECT FROM venture_data.people p JOIN venture_data.enrollments e USING(person_id)
 JOIN venture_data.organizations o USING(org_id) JOIN venture_data.text_labs l USING(org_id,course_id)
 WHERE p.person_id=actor AND p.auth_subject=p_subject AND p.active AND p.eligible_until>clock_timestamp()
 AND e.org_id=p_org AND e.course_id=course AND e.active AND o.active AND l.lab_id=p_lab)
 THEN RAISE EXCEPTION 'not permitted' USING ERRCODE='42501'; END IF;
 INSERT INTO venture_data.text_lab_submissions(org_id,course_id,lab_id,person_id,content)
 VALUES(p_org,course,p_lab,actor,p_content) ON CONFLICT(org_id,lab_id,person_id) DO NOTHING RETURNING submission_id INTO receipt;
 IF receipt IS NULL THEN
  SELECT s.submission_id,s.content INTO prior FROM venture_data.text_lab_submissions s
  WHERE (s.org_id,s.lab_id,s.person_id)=(p_org,p_lab,actor);
  IF prior.content=p_content THEN RETURN prior.submission_id; END IF;
  RAISE EXCEPTION 'submission already final' USING ERRCODE='55000';
 END IF;
 INSERT INTO venture_audit.text_lab_events(org_id,submission_id,actor) VALUES(p_org,receipt,actor);
 RETURN receipt;
END $$;
RESET ROLE;
REVOKE CREATE ON SCHEMA venture_cmd FROM venture_lab_reviewer,venture_lab_student;
GRANT venture_lab_reviewer,venture_lab_student TO CURRENT_USER WITH INHERIT FALSE, SET FALSE;
COMMIT;
