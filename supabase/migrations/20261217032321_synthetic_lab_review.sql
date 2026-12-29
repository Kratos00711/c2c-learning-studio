BEGIN;
SET LOCAL search_path=pg_catalog,pg_temp;
CREATE TABLE venture_data.lab_reviews (
 org_id uuid NOT NULL, submission_id uuid NOT NULL, reviewer uuid NOT NULL REFERENCES venture_data.people,
 score smallint NOT NULL CHECK(score BETWEEN 0 AND 100),
 feedback text NOT NULL CHECK(char_length(feedback)<=2000),
 reviewed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(org_id,submission_id),
 FOREIGN KEY(org_id,submission_id) REFERENCES venture_data.text_lab_submissions(org_id,submission_id)
);
CREATE TABLE venture_data.lab_grade_releases (
 org_id uuid NOT NULL, submission_id uuid NOT NULL, released_by uuid NOT NULL REFERENCES venture_data.people,
 released_at timestamptz NOT NULL DEFAULT clock_timestamp(), PRIMARY KEY(org_id,submission_id),
 FOREIGN KEY(org_id,submission_id) REFERENCES venture_data.lab_reviews(org_id,submission_id)
);
CREATE TABLE venture_audit.lab_review_events (
 org_id uuid NOT NULL, submission_id uuid NOT NULL, action text NOT NULL CHECK(action IN ('review','release')),
 actor uuid NOT NULL REFERENCES venture_data.people, occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(org_id,submission_id,action),
 FOREIGN KEY(org_id,submission_id) REFERENCES venture_data.lab_reviews(org_id,submission_id)
);
ALTER TABLE venture_data.lab_reviews ENABLE ROW LEVEL SECURITY;
ALTER TABLE venture_data.lab_reviews FORCE ROW LEVEL SECURITY;
ALTER TABLE venture_data.lab_grade_releases ENABLE ROW LEVEL SECURITY;
ALTER TABLE venture_data.lab_grade_releases FORCE ROW LEVEL SECURITY;
ALTER TABLE venture_audit.lab_review_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE venture_audit.lab_review_events FORCE ROW LEVEL SECURITY;
CREATE ROLE venture_lab_reviewer NOLOGIN NOINHERIT;
GRANT USAGE ON SCHEMA venture_data,venture_audit TO venture_lab_reviewer;
GRANT SELECT ON venture_data.people,venture_data.organizations,venture_data.org_members,venture_data.course_staff,
 venture_data.enrollments,venture_data.text_labs,venture_data.text_lab_submissions,venture_data.lab_reviews,venture_data.lab_grade_releases TO venture_lab_reviewer;
GRANT INSERT ON venture_data.lab_reviews,venture_data.lab_grade_releases,venture_audit.lab_review_events TO venture_lab_reviewer;
GRANT SELECT ON venture_data.lab_reviews,venture_data.lab_grade_releases TO venture_lab_student;
DO $p$ DECLARE n text; BEGIN
 FOREACH n IN ARRAY ARRAY['people','organizations','org_members','course_staff','enrollments','text_labs','text_lab_submissions','lab_reviews','lab_grade_releases'] LOOP
  EXECUTE format('CREATE POLICY lab_reviewer_read ON venture_data.%I FOR SELECT TO venture_lab_reviewer USING (true)',n);
 END LOOP;
END $p$;
CREATE POLICY lab_review_insert ON venture_data.lab_reviews FOR INSERT TO venture_lab_reviewer WITH CHECK(true);
CREATE POLICY lab_release_insert ON venture_data.lab_grade_releases FOR INSERT TO venture_lab_reviewer WITH CHECK(true);
CREATE POLICY lab_review_audit_insert ON venture_audit.lab_review_events FOR INSERT TO venture_lab_reviewer WITH CHECK(true);
CREATE POLICY student_released_review ON venture_data.lab_reviews FOR SELECT TO venture_lab_student USING(true);
CREATE POLICY student_release_read ON venture_data.lab_grade_releases FOR SELECT TO venture_lab_student USING(true);

CREATE FUNCTION venture_cmd.lab_review_queue(p_subject uuid,p_org uuid,p_course uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid;
BEGIN
 SELECT p.person_id INTO actor FROM venture_data.people p
 JOIN venture_data.org_members m USING(person_id) JOIN venture_data.organizations o USING(org_id)
 JOIN venture_data.course_staff s USING(org_id,person_id)
 WHERE p.auth_subject=p_subject AND p.active AND p.eligible_until>clock_timestamp()
 AND m.org_id=p_org AND m.active AND o.active AND s.course_id=p_course AND s.can_grade;
 IF actor IS NULL THEN RAISE EXCEPTION 'not permitted' USING ERRCODE='42501'; END IF;
 RETURN (SELECT coalesce(jsonb_agg(to_jsonb(item)),'[]'::jsonb) FROM (
  SELECT sub.submission_id AS "submissionId",l.title AS "labTitle",sub.person_id AS "studentId",
   sub.content,sub.submitted_at AS "submittedAt",r.score,r.feedback,(rel.submission_id IS NOT NULL) AS released
  FROM venture_data.text_lab_submissions sub JOIN venture_data.text_labs l USING(org_id,lab_id)
  JOIN venture_data.people student ON student.person_id=sub.person_id
  JOIN venture_data.enrollments e USING(org_id,course_id,person_id)
  LEFT JOIN venture_data.lab_reviews r USING(org_id,submission_id)
  LEFT JOIN venture_data.lab_grade_releases rel USING(org_id,submission_id)
  WHERE sub.org_id=p_org AND sub.course_id=p_course AND sub.person_id<>actor
    AND student.active AND student.eligible_until>clock_timestamp() AND e.active
  ORDER BY sub.submitted_at,sub.submission_id LIMIT 100
 ) item);
END $$;

CREATE FUNCTION venture_cmd.review_text_lab(p_subject uuid,p_org uuid,p_submission uuid,p_score int,p_feedback text) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid; existing record; student uuid;
BEGIN
 IF p_score IS NULL OR p_score NOT BETWEEN 0 AND 100 OR p_feedback IS NULL OR char_length(p_feedback)>2000
 THEN RAISE EXCEPTION 'invalid input' USING ERRCODE='22023'; END IF;
 SELECT p.person_id,sub.person_id INTO actor,student FROM venture_data.people p
 JOIN venture_data.org_members m USING(person_id) JOIN venture_data.organizations o USING(org_id)
 JOIN venture_data.course_staff staff USING(org_id,person_id)
 JOIN venture_data.text_lab_submissions sub ON (sub.org_id,sub.course_id)=(staff.org_id,staff.course_id)
 JOIN venture_data.people learner ON learner.person_id=sub.person_id
 JOIN venture_data.enrollments e ON (e.org_id,e.course_id,e.person_id)=(sub.org_id,sub.course_id,sub.person_id)
 WHERE p.auth_subject=p_subject AND p.active AND p.eligible_until>clock_timestamp() AND m.active AND o.active
 AND staff.can_grade AND sub.org_id=p_org AND sub.submission_id=p_submission
 AND sub.person_id<>p.person_id AND learner.active AND learner.eligible_until>clock_timestamp() AND e.active;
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

CREATE FUNCTION venture_cmd.release_lab_grade(p_subject uuid,p_org uuid,p_submission uuid) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid;
BEGIN
 SELECT p.person_id INTO actor FROM venture_data.people p
 JOIN venture_data.org_members m USING(person_id) JOIN venture_data.organizations o USING(org_id)
 JOIN venture_data.course_staff staff USING(org_id,person_id)
 JOIN venture_data.text_lab_submissions sub ON (sub.org_id,sub.course_id)=(staff.org_id,staff.course_id)
 JOIN venture_data.people learner ON learner.person_id=sub.person_id
 JOIN venture_data.enrollments e ON (e.org_id,e.course_id,e.person_id)=(sub.org_id,sub.course_id,sub.person_id)
 JOIN venture_data.lab_reviews r ON (r.org_id,r.submission_id)=(sub.org_id,sub.submission_id)
 WHERE p.auth_subject=p_subject AND p.active AND p.eligible_until>clock_timestamp() AND m.active AND o.active
 AND staff.can_grade AND sub.org_id=p_org AND sub.submission_id=p_submission
 AND sub.person_id<>p.person_id AND learner.active AND learner.eligible_until>clock_timestamp() AND e.active;
 IF actor IS NULL THEN RAISE EXCEPTION 'not permitted' USING ERRCODE='42501'; END IF;
 INSERT INTO venture_data.lab_grade_releases VALUES(p_org,p_submission,actor,clock_timestamp()) ON CONFLICT DO NOTHING;
 IF NOT FOUND THEN RETURN 'released'; END IF;
 INSERT INTO venture_audit.lab_review_events(org_id,submission_id,action,actor) VALUES(p_org,p_submission,'release',actor);
 RETURN 'released';
END $$;

CREATE FUNCTION venture_cmd.released_lab_grades(p_subject uuid,p_org uuid) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
 SELECT coalesce(jsonb_agg(to_jsonb(item)),'[]'::jsonb) FROM (
  SELECT s.lab_id AS "labId",r.score,r.feedback,rel.released_at AS "releasedAt"
  FROM venture_data.people p JOIN venture_data.enrollments e USING(person_id)
  JOIN venture_data.organizations o USING(org_id)
  JOIN venture_data.text_lab_submissions s USING(org_id,course_id,person_id)
  JOIN venture_data.lab_grade_releases rel USING(org_id,submission_id)
  JOIN venture_data.lab_reviews r USING(org_id,submission_id)
  WHERE p.auth_subject=p_subject AND p.active AND p.eligible_until>clock_timestamp()
   AND e.org_id=p_org AND e.active AND o.active
  ORDER BY rel.released_at DESC,s.submission_id LIMIT 100
 ) item
$$;
REVOKE ALL ON FUNCTION venture_cmd.lab_review_queue(uuid,uuid,uuid),venture_cmd.review_text_lab(uuid,uuid,uuid,int,text),
 venture_cmd.release_lab_grade(uuid,uuid,uuid),venture_cmd.released_lab_grades(uuid,uuid) FROM PUBLIC,anon,authenticated,venture_worker;
GRANT EXECUTE ON FUNCTION venture_cmd.lab_review_queue(uuid,uuid,uuid),venture_cmd.review_text_lab(uuid,uuid,uuid,int,text),
 venture_cmd.release_lab_grade(uuid,uuid,uuid),venture_cmd.released_lab_grades(uuid,uuid) TO venture_gateway;
COMMENT ON TABLE venture_data.lab_reviews IS 'venture synthetic lab review 20261217032321';
GRANT venture_lab_reviewer,venture_lab_student TO CURRENT_USER WITH INHERIT FALSE, SET TRUE;
GRANT USAGE,CREATE ON SCHEMA venture_cmd TO venture_lab_reviewer,venture_lab_student;
ALTER FUNCTION venture_cmd.lab_review_queue(uuid,uuid,uuid) OWNER TO venture_lab_reviewer;
ALTER FUNCTION venture_cmd.review_text_lab(uuid,uuid,uuid,int,text) OWNER TO venture_lab_reviewer;
ALTER FUNCTION venture_cmd.release_lab_grade(uuid,uuid,uuid) OWNER TO venture_lab_reviewer;
ALTER FUNCTION venture_cmd.released_lab_grades(uuid,uuid) OWNER TO venture_lab_student;
REVOKE CREATE ON SCHEMA venture_cmd FROM venture_lab_reviewer,venture_lab_student;
GRANT venture_lab_reviewer,venture_lab_student TO CURRENT_USER WITH INHERIT FALSE, SET FALSE;
COMMIT;
