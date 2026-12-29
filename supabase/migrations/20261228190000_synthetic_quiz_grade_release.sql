BEGIN;
SET LOCAL search_path=pg_catalog,pg_temp;
CREATE ROLE venture_quiz_results NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
GRANT USAGE ON SCHEMA venture_data,venture_secret,venture_audit,venture_cmd TO venture_quiz_results;
CREATE TABLE venture_data.quiz_grade_releases (
 org_id uuid NOT NULL,attempt_id uuid NOT NULL,released_by uuid NOT NULL REFERENCES venture_data.people,
 released_at timestamptz NOT NULL DEFAULT clock_timestamp(),PRIMARY KEY(org_id,attempt_id),
 FOREIGN KEY(org_id,attempt_id) REFERENCES venture_secret.graded_answers(org_id,attempt_id)
);
CREATE TABLE venture_audit.quiz_release_events (
 org_id uuid NOT NULL,attempt_id uuid NOT NULL,actor uuid NOT NULL REFERENCES venture_data.people,
 occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),PRIMARY KEY(org_id,attempt_id),
 FOREIGN KEY(org_id,attempt_id) REFERENCES venture_data.quiz_grade_releases(org_id,attempt_id)
);
ALTER TABLE venture_data.quiz_grade_releases ENABLE ROW LEVEL SECURITY;
ALTER TABLE venture_data.quiz_grade_releases FORCE ROW LEVEL SECURITY;
ALTER TABLE venture_audit.quiz_release_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE venture_audit.quiz_release_events FORCE ROW LEVEL SECURITY;
REVOKE ALL ON venture_data.quiz_grade_releases,venture_audit.quiz_release_events FROM PUBLIC,anon,authenticated,venture_gateway,venture_worker;
GRANT SELECT,INSERT ON venture_data.quiz_grade_releases TO venture_quiz_results;
GRANT INSERT ON venture_audit.quiz_release_events TO venture_quiz_results;
CREATE POLICY quiz_release_read ON venture_data.quiz_grade_releases FOR SELECT TO venture_quiz_results USING(true);
CREATE POLICY quiz_release_insert ON venture_data.quiz_grade_releases FOR INSERT TO venture_quiz_results WITH CHECK(true);
CREATE POLICY quiz_release_audit ON venture_audit.quiz_release_events FOR INSERT TO venture_quiz_results WITH CHECK(true);
DO $$ DECLARE name text; BEGIN
 FOREACH name IN ARRAY ARRAY['people','organizations','org_members','course_staff','enrollments','courses','quizzes','studio_quizzes','attempts'] LOOP
  EXECUTE format('GRANT SELECT ON venture_data.%I TO venture_quiz_results',name);
  EXECUTE format('CREATE POLICY quiz_results_read ON venture_data.%I FOR SELECT TO venture_quiz_results USING(true)',name);
 END LOOP;
 FOREACH name IN ARRAY ARRAY['people','organizations','org_members','enrollments'] LOOP
  EXECUTE format('GRANT UPDATE(active) ON venture_data.%I TO venture_quiz_results',name);
  EXECUTE format('CREATE POLICY quiz_results_lock ON venture_data.%I FOR UPDATE TO venture_quiz_results USING(true) WITH CHECK(false)',name);
 END LOOP;
END $$;
GRANT UPDATE(can_grade) ON venture_data.course_staff TO venture_quiz_results;
GRANT UPDATE(published) ON venture_data.quizzes TO venture_quiz_results;
GRANT UPDATE(submitted_at) ON venture_data.attempts TO venture_quiz_results;
CREATE POLICY quiz_results_staff_lock ON venture_data.course_staff FOR UPDATE TO venture_quiz_results USING(true) WITH CHECK(false);
CREATE POLICY quiz_results_quiz_lock ON venture_data.quizzes FOR UPDATE TO venture_quiz_results USING(true) WITH CHECK(false);
CREATE POLICY quiz_results_attempt_lock ON venture_data.attempts FOR UPDATE TO venture_quiz_results USING(true) WITH CHECK(false);
GRANT SELECT(org_id,attempt_id,score) ON venture_secret.graded_answers TO venture_quiz_results;
CREATE POLICY quiz_results_score_read ON venture_secret.graded_answers FOR SELECT TO venture_quiz_results USING(true);
GRANT SELECT(org_id,edition_quiz_id,version) ON venture_data.quiz_published_revisions TO venture_quiz_results;
CREATE POLICY quiz_results_edition_read ON venture_data.quiz_published_revisions FOR SELECT TO venture_quiz_results USING(true);
GRANT venture_quiz_results TO CURRENT_USER WITH INHERIT FALSE,SET TRUE;
GRANT CREATE ON SCHEMA venture_cmd TO venture_quiz_results;
SET LOCAL ROLE venture_quiz_results;

CREATE FUNCTION venture_cmd.quiz_result_reviewer(p_subject uuid,p_org uuid,p_course uuid,p_learner uuid) RETURNS uuid
LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid;
BEGIN
 SELECT person_id INTO actor FROM venture_data.people WHERE auth_subject=p_subject;
 IF actor IS NULL OR actor=p_learner THEN RETURN NULL; END IF;
 PERFORM 1 FROM venture_data.organizations WHERE org_id=p_org FOR SHARE;
 PERFORM 1 FROM venture_data.people WHERE person_id IN(actor,p_learner) ORDER BY person_id FOR SHARE;
 PERFORM 1 FROM venture_data.org_members WHERE org_id=p_org AND person_id=actor FOR SHARE;
 PERFORM 1 FROM venture_data.course_staff WHERE org_id=p_org AND course_id=p_course AND person_id=actor FOR SHARE;
 IF p_learner IS NOT NULL THEN PERFORM 1 FROM venture_data.enrollments WHERE org_id=p_org AND course_id=p_course AND person_id=p_learner FOR SHARE; END IF;
 IF NOT EXISTS(SELECT FROM venture_data.people p JOIN venture_data.org_members m USING(person_id)
  JOIN venture_data.organizations o USING(org_id) JOIN venture_data.course_staff s USING(org_id,person_id)
  WHERE p.person_id=actor AND p.auth_subject=p_subject AND p.active AND p.eligible_until>clock_timestamp()
   AND m.org_id=p_org AND m.active AND o.active AND s.course_id=p_course AND s.can_grade)
 THEN RETURN NULL; END IF;
 IF p_learner IS NOT NULL AND NOT EXISTS(SELECT FROM venture_data.people p JOIN venture_data.enrollments e USING(person_id)
  WHERE p.person_id=p_learner AND p.active AND p.eligible_until>clock_timestamp() AND e.org_id=p_org AND e.course_id=p_course AND e.active)
 THEN RETURN NULL; END IF;
 RETURN actor;
END $$;
REVOKE ALL ON FUNCTION venture_cmd.quiz_result_reviewer(uuid,uuid,uuid,uuid) FROM PUBLIC,anon,authenticated,venture_gateway,venture_worker;

CREATE FUNCTION venture_cmd.quiz_grade_review_page(p_subject uuid,p_org uuid,p_course uuid,p_after uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid; cursor_at timestamptz; result jsonb;
BEGIN
 actor:=venture_cmd.quiz_result_reviewer(p_subject,p_org,p_course,NULL);
 IF actor IS NULL THEN RAISE EXCEPTION 'not permitted' USING ERRCODE='42501'; END IF;
 IF p_after IS NOT NULL THEN
  SELECT a.submitted_at INTO cursor_at FROM venture_data.attempts a WHERE a.org_id=p_org AND a.course_id=p_course AND a.attempt_id=p_after AND a.workflow_attempt AND a.person_id<>actor;
  IF cursor_at IS NULL THEN RAISE EXCEPTION 'invalid cursor' USING ERRCODE='22023'; END IF;
 END IF;
 WITH bounded AS (
  SELECT a.attempt_id,a.submitted_at,a.person_id,a.quiz_id,sq.title,coalesce(pub.version,1) AS edition,g.score*100 AS score,rel.released_at
  FROM venture_data.attempts a JOIN venture_secret.graded_answers g ON g.org_id=a.org_id AND g.attempt_id=a.attempt_id
  JOIN venture_data.studio_quizzes sq ON sq.org_id=a.org_id AND sq.quiz_id=a.quiz_id
  JOIN venture_data.quizzes q ON q.org_id=a.org_id AND q.quiz_id=a.quiz_id
  JOIN venture_data.people p ON p.person_id=a.person_id
  JOIN venture_data.enrollments e ON (e.org_id,e.course_id,e.person_id)=(a.org_id,a.course_id,a.person_id)
  LEFT JOIN venture_data.quiz_grade_releases rel ON rel.org_id=a.org_id AND rel.attempt_id=a.attempt_id
  LEFT JOIN venture_data.quiz_published_revisions pub ON pub.org_id=a.org_id AND pub.edition_quiz_id=a.quiz_id
  WHERE a.org_id=p_org AND a.course_id=p_course AND a.workflow_attempt AND a.submitted_at IS NOT NULL AND a.person_id<>actor
   AND p.active AND p.eligible_until>clock_timestamp() AND e.active AND q.published
   AND (p_after IS NULL OR (a.submitted_at,a.attempt_id)<(cursor_at,p_after))
  ORDER BY a.submitted_at DESC,a.attempt_id DESC LIMIT 21
 ), page AS(SELECT *,row_number() OVER(ORDER BY submitted_at DESC,attempt_id DESC) AS position FROM bounded)
 SELECT jsonb_build_object('attempts',coalesce(jsonb_agg(jsonb_build_object('attemptId',attempt_id,'quizId',quiz_id,'title',title,'edition',edition,
  'studentId',person_id,'score',score,'submittedAt',submitted_at,'releasedAt',released_at) ORDER BY position) FILTER(WHERE position<=20),'[]'::jsonb),
  'nextAfter',max(attempt_id::text) FILTER(WHERE position=20 AND (SELECT count(*) FROM page)>20)) INTO result FROM page;
 RETURN result;
END $$;

CREATE FUNCTION venture_cmd.release_quiz_grade(p_subject uuid,p_org uuid,p_attempt uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid; learner uuid; course uuid; quiz uuid; result jsonb;
BEGIN
 SELECT person_id,course_id,quiz_id INTO learner,course,quiz FROM venture_data.attempts WHERE org_id=p_org AND attempt_id=p_attempt AND workflow_attempt;
 IF learner IS NULL THEN RAISE EXCEPTION 'not permitted' USING ERRCODE='42501'; END IF;
 actor:=venture_cmd.quiz_result_reviewer(p_subject,p_org,course,learner);
 IF actor IS NULL THEN RAISE EXCEPTION 'not permitted' USING ERRCODE='42501'; END IF;
 PERFORM 1 FROM venture_data.quizzes WHERE org_id=p_org AND quiz_id=quiz FOR SHARE;
 PERFORM 1 FROM venture_data.attempts WHERE org_id=p_org AND attempt_id=p_attempt FOR SHARE;
 PERFORM pg_advisory_xact_lock(hashtextextended(p_org::text||':'||p_attempt::text,632));
 IF venture_cmd.quiz_result_reviewer(p_subject,p_org,course,learner) IS DISTINCT FROM actor OR NOT EXISTS(SELECT FROM venture_data.quizzes WHERE org_id=p_org AND quiz_id=quiz AND published)
 THEN RAISE EXCEPTION 'not permitted' USING ERRCODE='42501'; END IF;
 IF NOT EXISTS(SELECT FROM venture_data.attempts a JOIN venture_secret.graded_answers g ON g.org_id=a.org_id AND g.attempt_id=a.attempt_id
  WHERE a.org_id=p_org AND a.attempt_id=p_attempt AND a.submitted_at IS NOT NULL)
 THEN RAISE EXCEPTION 'quiz not submitted' USING ERRCODE='55000'; END IF;
 INSERT INTO venture_data.quiz_grade_releases(org_id,attempt_id,released_by) VALUES(p_org,p_attempt,actor) ON CONFLICT DO NOTHING;
 IF FOUND THEN INSERT INTO venture_audit.quiz_release_events(org_id,attempt_id,actor) VALUES(p_org,p_attempt,actor); END IF;
 SELECT jsonb_build_object('attemptId',attempt_id,'releasedAt',released_at) INTO result FROM venture_data.quiz_grade_releases WHERE org_id=p_org AND attempt_id=p_attempt;
 RETURN result;
END $$;

CREATE FUNCTION venture_cmd.student_quiz_grade_page(p_subject uuid,p_org uuid,p_course uuid,p_after uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid; cursor_at timestamptz; result jsonb;
BEGIN
 SELECT person_id INTO actor FROM venture_data.people WHERE auth_subject=p_subject;
 IF actor IS NULL THEN RAISE EXCEPTION 'not permitted' USING ERRCODE='42501'; END IF;
 PERFORM 1 FROM venture_data.organizations WHERE org_id=p_org FOR SHARE;
 PERFORM 1 FROM venture_data.people WHERE person_id=actor FOR SHARE;
 PERFORM 1 FROM venture_data.enrollments WHERE org_id=p_org AND course_id=p_course AND person_id=actor FOR SHARE;
 IF NOT EXISTS(SELECT FROM venture_data.people p JOIN venture_data.enrollments e USING(person_id) JOIN venture_data.organizations o USING(org_id)
  WHERE p.person_id=actor AND p.auth_subject=p_subject AND p.active AND p.eligible_until>clock_timestamp() AND e.org_id=p_org AND e.course_id=p_course AND e.active AND o.active)
 THEN RAISE EXCEPTION 'not permitted' USING ERRCODE='42501'; END IF;
 IF p_after IS NOT NULL THEN
  SELECT rel.released_at INTO cursor_at FROM venture_data.quiz_grade_releases rel JOIN venture_data.attempts a USING(org_id,attempt_id)
  WHERE a.org_id=p_org AND a.course_id=p_course AND a.person_id=actor AND a.attempt_id=p_after AND a.workflow_attempt;
  IF cursor_at IS NULL THEN RAISE EXCEPTION 'invalid cursor' USING ERRCODE='22023'; END IF;
 END IF;
 WITH bounded AS (
  SELECT a.attempt_id,a.quiz_id,sq.title,coalesce(pub.version,1) AS edition,g.score*100 AS score,rel.released_at
  FROM venture_data.people p JOIN venture_data.attempts a USING(person_id)
  JOIN venture_data.quiz_grade_releases rel USING(org_id,attempt_id)
  JOIN venture_secret.graded_answers g ON g.org_id=a.org_id AND g.attempt_id=a.attempt_id
  JOIN venture_data.studio_quizzes sq ON sq.org_id=a.org_id AND sq.quiz_id=a.quiz_id JOIN venture_data.quizzes q ON q.org_id=a.org_id AND q.quiz_id=a.quiz_id
  LEFT JOIN venture_data.quiz_published_revisions pub ON pub.org_id=a.org_id AND pub.edition_quiz_id=a.quiz_id
  WHERE p.person_id=actor AND p.active AND p.eligible_until>clock_timestamp() AND a.org_id=p_org AND a.course_id=p_course
   AND a.workflow_attempt AND a.submitted_at IS NOT NULL AND q.published
   AND (p_after IS NULL OR (rel.released_at,a.attempt_id)<(cursor_at,p_after))
  ORDER BY rel.released_at DESC,a.attempt_id DESC LIMIT 21
 ), page AS(SELECT *,row_number() OVER(ORDER BY released_at DESC,attempt_id DESC) AS position FROM bounded)
 SELECT jsonb_build_object('grades',coalesce(jsonb_agg(jsonb_build_object('attemptId',attempt_id,'quizId',quiz_id,'title',title,'edition',edition,
  'score',score,'releasedAt',released_at) ORDER BY position) FILTER(WHERE position<=20),'[]'::jsonb),
  'nextAfter',max(attempt_id::text) FILTER(WHERE position=20 AND (SELECT count(*) FROM page)>20)) INTO result FROM page;
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION venture_cmd.quiz_grade_review_page(uuid,uuid,uuid,uuid),venture_cmd.release_quiz_grade(uuid,uuid,uuid),venture_cmd.student_quiz_grade_page(uuid,uuid,uuid,uuid) FROM PUBLIC,anon,authenticated,venture_worker;
GRANT EXECUTE ON FUNCTION venture_cmd.quiz_grade_review_page(uuid,uuid,uuid,uuid),venture_cmd.release_quiz_grade(uuid,uuid,uuid),venture_cmd.student_quiz_grade_page(uuid,uuid,uuid,uuid) TO venture_gateway;
RESET ROLE;
COMMENT ON TABLE venture_data.quiz_grade_releases IS 'venture synthetic quiz grade release 20261228190000';
REVOKE CREATE ON SCHEMA venture_cmd FROM venture_quiz_results;
GRANT venture_quiz_results TO CURRENT_USER WITH INHERIT FALSE,SET FALSE;
COMMIT;
