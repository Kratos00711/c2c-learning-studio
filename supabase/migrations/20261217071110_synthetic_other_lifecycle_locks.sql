BEGIN;
SET LOCAL search_path=pg_catalog,pg_temp;
GRANT UPDATE(active) ON venture_data.organizations,venture_data.people,venture_data.enrollments TO venture_attempt_starter,venture_grader;
GRANT UPDATE(published) ON venture_data.quizzes TO venture_attempt_starter,venture_grader;
DO $p$ DECLARE n text; BEGIN
 FOREACH n IN ARRAY ARRAY['organizations','people','enrollments','quizzes'] LOOP
  EXECUTE format('CREATE POLICY quiz_lifecycle_lock ON venture_data.%I FOR UPDATE TO venture_attempt_starter,venture_grader USING(true) WITH CHECK(false)',n);
 END LOOP;
END $p$;
GRANT UPDATE(active) ON venture_data.organizations,venture_data.people,venture_data.org_members TO venture_author,venture_enroller;
GRANT UPDATE(can_grade) ON venture_data.course_staff TO venture_author,venture_enroller;
DO $p$ DECLARE n text; BEGIN
 FOREACH n IN ARRAY ARRAY['organizations','people','org_members','course_staff'] LOOP
  EXECUTE format('CREATE POLICY author_lifecycle_lock ON venture_data.%I FOR UPDATE TO venture_author,venture_enroller USING(true) WITH CHECK(false)',n);
 END LOOP;
END $p$;
GRANT venture_author,venture_enroller TO CURRENT_USER WITH INHERIT FALSE, SET TRUE;
GRANT CREATE ON SCHEMA venture_cmd TO venture_author,venture_enroller;
SET LOCAL ROLE venture_author;
CREATE OR REPLACE FUNCTION venture_cmd.create_course(p_subject uuid,p_org uuid,p_title text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid := venture_cmd.studio_author(p_subject,p_org);
        course uuid := gen_random_uuid();
BEGIN
  IF actor IS NULL THEN RAISE EXCEPTION 'not permitted' USING ERRCODE='42501'; END IF;
  PERFORM 1 FROM venture_data.organizations WHERE org_id=p_org FOR SHARE;
  PERFORM 1 FROM venture_data.people WHERE person_id=actor FOR SHARE;
  PERFORM 1 FROM venture_data.org_members WHERE org_id=p_org AND person_id=actor FOR SHARE;
  actor := venture_cmd.studio_author(p_subject,p_org);
  IF actor IS NULL THEN RAISE EXCEPTION 'not permitted' USING ERRCODE='42501'; END IF;
  IF p_title IS NULL OR char_length(btrim(p_title)) NOT BETWEEN 1 AND 120 THEN
    RAISE EXCEPTION 'invalid course' USING ERRCODE='22023';
  END IF;
  INSERT INTO venture_data.courses(org_id,course_id,title) VALUES (p_org,course,btrim(p_title));
  INSERT INTO venture_data.course_staff(org_id,course_id,person_id) VALUES (p_org,course,actor);
  RETURN course;
END
$$;
CREATE OR REPLACE FUNCTION venture_cmd.create_studio_quiz(p_subject uuid,p_org uuid,p_course uuid,p_title text,p_prompt text,p_options text[],p_correct int)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid := venture_cmd.studio_author(p_subject,p_org);
        quiz uuid := gen_random_uuid();
        question uuid := gen_random_uuid();
        option_id uuid;
        correct_id uuid;
        position int;
BEGIN
  IF actor IS NULL THEN RAISE EXCEPTION 'not permitted' USING ERRCODE='42501'; END IF;
  PERFORM 1 FROM venture_data.organizations WHERE org_id=p_org FOR SHARE;
  PERFORM 1 FROM venture_data.people WHERE person_id=actor FOR SHARE;
  PERFORM 1 FROM venture_data.org_members WHERE org_id=p_org AND person_id=actor FOR SHARE;
  PERFORM 1 FROM venture_data.course_staff WHERE org_id=p_org AND course_id=p_course AND person_id=actor FOR SHARE;
  actor := venture_cmd.studio_author(p_subject,p_org);
  IF actor IS NULL OR NOT EXISTS (
    SELECT 1 FROM venture_data.course_staff s
    WHERE (s.org_id,s.course_id,s.person_id)=(p_org,p_course,actor)
  ) THEN RAISE EXCEPTION 'not permitted' USING ERRCODE='42501'; END IF;
  IF p_title IS NULL OR char_length(btrim(p_title)) NOT BETWEEN 1 AND 120
    OR p_prompt IS NULL OR char_length(btrim(p_prompt)) NOT BETWEEN 1 AND 500
    OR coalesce(array_ndims(p_options),0) <> 1 OR array_lower(p_options,1) <> 1
    OR cardinality(p_options) NOT BETWEEN 2 AND 4 OR p_correct IS NULL
    OR p_correct NOT BETWEEN 0 AND cardinality(p_options)-1
    OR EXISTS (SELECT FROM unnest(p_options) x WHERE x IS NULL OR char_length(btrim(x)) NOT BETWEEN 1 AND 120)
    OR (SELECT count(DISTINCT btrim(x)) FROM unnest(p_options) x) <> cardinality(p_options)
  THEN RAISE EXCEPTION 'invalid quiz' USING ERRCODE='22023'; END IF;
  INSERT INTO venture_data.quizzes VALUES (p_org,p_course,quiz,true);
  INSERT INTO venture_data.questions VALUES (p_org,quiz,question,btrim(p_prompt));
  FOR position IN 1..cardinality(p_options) LOOP
    option_id := gen_random_uuid();
    INSERT INTO venture_data.options VALUES (p_org,quiz,question,option_id,btrim(p_options[position]));
    IF position=p_correct+1 THEN correct_id := option_id; END IF;
  END LOOP;
  INSERT INTO venture_secret.answer_keys VALUES (p_org,quiz,question,correct_id);
  INSERT INTO venture_data.studio_quizzes VALUES (p_org,quiz,question,btrim(p_title));
  RETURN quiz;
END
$$;
CREATE OR REPLACE FUNCTION venture_cmd.create_text_lab(p_subject uuid,p_org uuid,p_course uuid,p_title text,p_instructions text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid := venture_cmd.studio_author(p_subject,p_org); lab uuid := gen_random_uuid();
BEGIN
  IF actor IS NULL THEN RAISE EXCEPTION 'not permitted' USING ERRCODE='42501'; END IF;
  PERFORM 1 FROM venture_data.organizations WHERE org_id=p_org FOR SHARE;
  PERFORM 1 FROM venture_data.people WHERE person_id=actor FOR SHARE;
  PERFORM 1 FROM venture_data.org_members WHERE org_id=p_org AND person_id=actor FOR SHARE;
  PERFORM 1 FROM venture_data.course_staff WHERE org_id=p_org AND course_id=p_course AND person_id=actor FOR SHARE;
  actor := venture_cmd.studio_author(p_subject,p_org);
 IF actor IS NULL OR NOT EXISTS(SELECT FROM venture_data.course_staff WHERE (org_id,course_id,person_id)=(p_org,p_course,actor))
 THEN RAISE EXCEPTION 'not permitted' USING ERRCODE='42501'; END IF;
 IF p_title IS NULL OR char_length(btrim(p_title)) NOT BETWEEN 1 AND 120 OR p_instructions IS NULL
 OR char_length(btrim(p_instructions)) NOT BETWEEN 1 AND 2000
 THEN RAISE EXCEPTION 'invalid input' USING ERRCODE='22023'; END IF;
 INSERT INTO venture_data.text_labs VALUES(p_org,p_course,lab,btrim(p_title),btrim(p_instructions));
 RETURN lab;
END $$;
RESET ROLE;
SET LOCAL ROLE venture_enroller;
CREATE OR REPLACE FUNCTION venture_cmd.enroll_student(p_subject uuid,p_org uuid,p_course uuid,p_student uuid)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid; created uuid;
BEGIN
 SELECT p.person_id INTO actor FROM venture_data.people p
 JOIN venture_data.org_members m ON m.person_id=p.person_id
 JOIN venture_data.organizations o ON o.org_id=m.org_id
 JOIN venture_data.course_staff s ON (s.org_id,s.person_id)=(m.org_id,m.person_id)
 WHERE p.auth_subject=p_subject AND p.active AND p.eligible_until>clock_timestamp()
 AND m.org_id=p_org AND m.active AND m.can_author AND o.active AND s.course_id=p_course;
 IF actor IS NULL THEN RAISE EXCEPTION 'not permitted' USING ERRCODE='42501'; END IF;
 PERFORM 1 FROM venture_data.organizations WHERE org_id=p_org FOR SHARE;
 PERFORM 1 FROM venture_data.people WHERE person_id IN (actor,p_student) ORDER BY person_id FOR SHARE;
 PERFORM 1 FROM venture_data.org_members WHERE org_id=p_org AND person_id IN (actor,p_student) ORDER BY person_id FOR SHARE;
 PERFORM 1 FROM venture_data.course_staff WHERE org_id=p_org AND course_id=p_course AND person_id=actor FOR SHARE;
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
 IF NOT EXISTS (SELECT FROM venture_data.people WHERE person_id=actor AND active AND eligible_until>clock_timestamp())
 OR NOT EXISTS (SELECT FROM venture_data.people WHERE person_id=p_student AND active AND eligible_until>clock_timestamp())
 THEN RAISE EXCEPTION 'not permitted' USING ERRCODE='42501'; END IF;
 IF created IS NULL THEN
   IF EXISTS(SELECT FROM venture_data.enrollments WHERE org_id=p_org AND course_id=p_course AND person_id=p_student AND active)
   THEN RETURN 'already_enrolled'; END IF;
   RAISE EXCEPTION 'enrollment unavailable' USING ERRCODE='55000';
 END IF;
 INSERT INTO venture_audit.enrollment_events(org_id,course_id,person_id,actor)
 VALUES(p_org,p_course,p_student,actor);
 RETURN 'enrolled';
END $$;
RESET ROLE;
REVOKE CREATE ON SCHEMA venture_cmd FROM venture_author,venture_enroller;
GRANT venture_author,venture_enroller TO CURRENT_USER WITH INHERIT FALSE, SET FALSE;
GRANT venture_attempt_starter,venture_grader TO CURRENT_USER WITH INHERIT FALSE, SET TRUE;
GRANT CREATE ON SCHEMA venture_cmd TO venture_attempt_starter,venture_grader;
SET LOCAL ROLE venture_attempt_starter;
CREATE OR REPLACE FUNCTION venture_cmd.start_studio_quiz(p_subject uuid,p_org uuid,p_quiz uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid; course uuid; question uuid; prompt_text text; attempt record;
BEGIN
  SELECT p.person_id,e.course_id,sq.question_id,qn.prompt INTO actor,course,question,prompt_text
  FROM venture_data.people p JOIN venture_data.enrollments e USING (person_id)
  JOIN venture_data.organizations o USING (org_id)
  JOIN venture_data.quizzes q USING (org_id,course_id)
  JOIN venture_data.studio_quizzes sq USING (org_id,quiz_id)
  JOIN venture_data.questions qn USING (org_id,quiz_id,question_id)
  WHERE p.auth_subject=p_subject AND p.active AND p.eligible_until>clock_timestamp()
    AND e.org_id=p_org AND e.active AND o.active AND q.quiz_id=p_quiz AND q.published;
  IF NOT FOUND THEN RAISE EXCEPTION 'not permitted' USING ERRCODE='42501'; END IF;
  PERFORM 1 FROM venture_data.organizations WHERE org_id=p_org FOR SHARE;
  PERFORM 1 FROM venture_data.people WHERE person_id=actor FOR SHARE;
  PERFORM 1 FROM venture_data.enrollments WHERE org_id=p_org AND course_id=course AND person_id=actor FOR SHARE;
  PERFORM 1 FROM venture_data.quizzes WHERE org_id=p_org AND quiz_id=p_quiz FOR SHARE;
  IF NOT EXISTS (SELECT FROM venture_data.people p JOIN venture_data.enrollments e USING(person_id)
    JOIN venture_data.organizations o USING(org_id) JOIN venture_data.quizzes q USING(org_id,course_id)
    WHERE p.person_id=actor AND p.auth_subject=p_subject AND p.active AND p.eligible_until>clock_timestamp()
      AND e.org_id=p_org AND e.course_id=course AND e.active AND o.active AND q.quiz_id=p_quiz AND q.published)
  THEN RAISE EXCEPTION 'not permitted' USING ERRCODE='42501'; END IF;
  INSERT INTO venture_data.attempts(org_id,course_id,quiz_id,attempt_id,person_id,question_id,deadline,workflow_attempt)
  VALUES (p_org,course,p_quiz,gen_random_uuid(),actor,question,clock_timestamp()+interval '30 minutes',true)
  ON CONFLICT (org_id,quiz_id,person_id) WHERE workflow_attempt DO NOTHING;

  IF NOT EXISTS (SELECT FROM venture_data.people p JOIN venture_data.enrollments e USING(person_id)
    JOIN venture_data.organizations o USING(org_id) JOIN venture_data.quizzes q USING(org_id,course_id)
    WHERE p.person_id=actor AND p.auth_subject=p_subject AND p.active AND p.eligible_until>clock_timestamp()
      AND e.org_id=p_org AND e.course_id=course AND e.active AND o.active AND q.quiz_id=p_quiz AND q.published)
  THEN RAISE EXCEPTION 'not permitted' USING ERRCODE='42501'; END IF;
  SELECT a.attempt_id,a.deadline,a.submitted_at INTO STRICT attempt FROM venture_data.attempts a
  WHERE (a.org_id,a.quiz_id,a.person_id)=(p_org,p_quiz,actor) AND a.workflow_attempt;
  RETURN jsonb_build_object('attemptId',attempt.attempt_id,'prompt',prompt_text,
    'deadline',attempt.deadline,'submitted',attempt.submitted_at IS NOT NULL,'options',
    (SELECT jsonb_agg(jsonb_build_object('optionId',o.option_id,'label',o.label) ORDER BY o.option_id)
      FROM venture_data.options o WHERE (o.org_id,o.quiz_id,o.question_id)=(p_org,p_quiz,question)));
END
$$;
RESET ROLE;
SET LOCAL ROLE venture_grader;
CREATE OR REPLACE FUNCTION venture_cmd.submit_answer(p_subject uuid,p_org uuid,p_attempt uuid,p_option uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE a venture_data.attempts%ROWTYPE; prior uuid; answer uuid;
BEGIN
 IF p_option IS NULL THEN RAISE EXCEPTION 'invalid submission' USING ERRCODE='22023'; END IF;
 SELECT t.* INTO a FROM venture_data.attempts t
 JOIN venture_data.people p ON p.person_id=t.person_id
 JOIN venture_data.enrollments e ON (e.org_id,e.course_id,e.person_id)=(t.org_id,t.course_id,t.person_id)
 JOIN venture_data.organizations g ON g.org_id=t.org_id
 JOIN venture_data.quizzes q ON (q.org_id,q.quiz_id)=(t.org_id,t.quiz_id)
 WHERE t.org_id=p_org AND t.attempt_id=p_attempt AND p.auth_subject=p_subject
 AND p.active AND p.eligible_until>clock_timestamp() AND e.active AND g.active AND q.published
 FOR UPDATE OF t;
 IF NOT FOUND THEN RAISE EXCEPTION 'not permitted' USING ERRCODE='42501'; END IF;
 PERFORM 1 FROM venture_data.organizations WHERE org_id=a.org_id FOR SHARE;
 PERFORM 1 FROM venture_data.people WHERE person_id=a.person_id FOR SHARE;
 PERFORM 1 FROM venture_data.enrollments WHERE org_id=a.org_id AND course_id=a.course_id AND person_id=a.person_id FOR SHARE;
 PERFORM 1 FROM venture_data.quizzes WHERE org_id=a.org_id AND quiz_id=a.quiz_id FOR SHARE;
 -- Recheck live eligibility after waiting for the attempt lock. Production eligibility
 -- mutations must coordinate via locks; this slice does not implement those commands.
 IF NOT EXISTS(SELECT 1 FROM venture_data.people p JOIN venture_data.enrollments e ON e.person_id=p.person_id
 JOIN venture_data.organizations g ON g.org_id=e.org_id
 JOIN venture_data.quizzes q ON (q.org_id,q.course_id)=(e.org_id,e.course_id)
 WHERE p.person_id=a.person_id AND p.auth_subject=p_subject AND p.active AND p.eligible_until>clock_timestamp()
 AND e.org_id=a.org_id AND e.course_id=a.course_id AND e.active AND g.active AND q.quiz_id=a.quiz_id AND q.published)
 THEN RAISE EXCEPTION 'not permitted' USING ERRCODE='42501'; END IF;
 IF a.submitted_at IS NOT NULL THEN
   SELECT x.option_id INTO prior FROM venture_secret.graded_answers x WHERE x.org_id=a.org_id AND x.attempt_id=a.attempt_id;
   IF prior IS NOT NULL AND prior=p_option THEN RETURN a.attempt_id; END IF;
   RAISE EXCEPTION 'submission already final' USING ERRCODE='55000';
 END IF;
 IF clock_timestamp()>=a.deadline THEN RAISE EXCEPTION 'deadline passed' USING ERRCODE='55000'; END IF;
 IF NOT EXISTS(SELECT 1 FROM venture_data.options o WHERE (o.org_id,o.quiz_id,o.question_id,o.option_id)=(a.org_id,a.quiz_id,a.question_id,p_option))
 THEN RAISE EXCEPTION 'invalid submission' USING ERRCODE='22023'; END IF;
 SELECT k.correct_option_id INTO answer FROM venture_secret.answer_keys k WHERE (k.org_id,k.quiz_id,k.question_id)=(a.org_id,a.quiz_id,a.question_id);
 IF NOT FOUND THEN RAISE EXCEPTION 'assessment unavailable' USING ERRCODE='55000'; END IF;
 INSERT INTO venture_secret.graded_answers(org_id,attempt_id,quiz_id,question_id,person_id,option_id,score)
 VALUES(a.org_id,a.attempt_id,a.quiz_id,a.question_id,a.person_id,p_option,CASE WHEN p_option=answer THEN 1 ELSE 0 END);
 UPDATE venture_data.attempts SET submitted_at=clock_timestamp() WHERE org_id=a.org_id AND attempt_id=a.attempt_id;
 INSERT INTO venture_audit.submission_events(org_id,attempt_id,actor) VALUES(a.org_id,a.attempt_id,a.person_id);
 RETURN a.attempt_id; -- Same response for correct and wrong answers; no score or key.
END $$;
RESET ROLE;
SET LOCAL ROLE venture_attempt_starter;

COMMENT ON FUNCTION venture_cmd.start_studio_quiz(uuid,uuid,uuid) IS 'venture synthetic quiz lifecycle locks 20261217071110';
RESET ROLE;
REVOKE CREATE ON SCHEMA venture_cmd FROM venture_attempt_starter,venture_grader;
GRANT venture_attempt_starter,venture_grader TO CURRENT_USER WITH INHERIT FALSE, SET FALSE;
COMMIT;
