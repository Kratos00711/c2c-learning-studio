BEGIN;
SET LOCAL search_path = pg_catalog, pg_temp;

ALTER TABLE venture_data.org_members ADD COLUMN can_author boolean NOT NULL DEFAULT false;
ALTER TABLE venture_data.courses ADD COLUMN title text CHECK (char_length(btrim(title)) BETWEEN 1 AND 120);
ALTER TABLE venture_data.attempts ADD COLUMN workflow_attempt boolean NOT NULL DEFAULT false;
CREATE UNIQUE INDEX workflow_attempt_per_learner ON venture_data.attempts(org_id,quiz_id,person_id) WHERE workflow_attempt;

CREATE TABLE venture_data.studio_quizzes (
  org_id uuid NOT NULL, quiz_id uuid NOT NULL, question_id uuid NOT NULL,
  title text NOT NULL CHECK (char_length(btrim(title)) BETWEEN 1 AND 120),
  PRIMARY KEY (org_id,quiz_id),
  FOREIGN KEY (org_id,quiz_id,question_id) REFERENCES venture_data.questions
);
ALTER TABLE venture_data.studio_quizzes ENABLE ROW LEVEL SECURITY;
ALTER TABLE venture_data.studio_quizzes FORCE ROW LEVEL SECURITY;

CREATE ROLE venture_author NOLOGIN NOINHERIT;
CREATE ROLE venture_attempt_starter NOLOGIN NOINHERIT;
GRANT USAGE ON SCHEMA venture_data TO venture_author,venture_attempt_starter;
GRANT USAGE ON SCHEMA venture_secret TO venture_author;
GRANT SELECT ON venture_data.people,venture_data.organizations TO venture_author,venture_attempt_starter;
GRANT SELECT ON venture_data.org_members,venture_data.course_staff,venture_data.courses TO venture_author;
GRANT INSERT ON venture_data.courses,venture_data.course_staff,venture_data.quizzes,
  venture_data.questions,venture_data.options,venture_data.studio_quizzes TO venture_author;
GRANT INSERT ON venture_secret.answer_keys TO venture_author;
GRANT SELECT ON venture_data.enrollments,venture_data.courses,venture_data.quizzes,venture_data.questions,
  venture_data.options,venture_data.studio_quizzes,venture_data.attempts TO venture_attempt_starter;
GRANT INSERT ON venture_data.attempts TO venture_attempt_starter;

DO $policies$
DECLARE target text;
BEGIN
  FOREACH target IN ARRAY ARRAY['people','organizations','org_members','course_staff','courses'] LOOP
    EXECUTE format('CREATE POLICY author_read ON venture_data.%I FOR SELECT TO venture_author USING (true)', target);
  END LOOP;
  FOREACH target IN ARRAY ARRAY['courses','course_staff','quizzes','questions','options','studio_quizzes'] LOOP
    EXECUTE format('CREATE POLICY author_create ON venture_data.%I FOR INSERT TO venture_author WITH CHECK (true)', target);
  END LOOP;
  FOREACH target IN ARRAY ARRAY['people','organizations','enrollments','courses','quizzes','questions','options','studio_quizzes','attempts'] LOOP
    EXECUTE format('CREATE POLICY learner_read ON venture_data.%I FOR SELECT TO venture_attempt_starter USING (true)', target);
  END LOOP;
END
$policies$;
CREATE POLICY author_create_key ON venture_secret.answer_keys FOR INSERT TO venture_author WITH CHECK (true);
CREATE POLICY learner_start ON venture_data.attempts FOR INSERT TO venture_attempt_starter WITH CHECK (workflow_attempt AND submitted_at IS NULL);

-- Internal helper. Membership alone does not confer author permission.
CREATE FUNCTION venture_cmd.studio_author(p_subject uuid,p_org uuid) RETURNS uuid
LANGUAGE sql STABLE SET search_path=pg_catalog,pg_temp AS $$
  SELECT p.person_id FROM venture_data.people p
  JOIN venture_data.org_members m USING (person_id)
  JOIN venture_data.organizations o USING (org_id)
  WHERE p.auth_subject=p_subject AND p.active AND p.eligible_until>clock_timestamp()
    AND m.org_id=p_org AND m.active AND m.can_author AND o.active
$$;

CREATE FUNCTION venture_cmd.studio_courses(p_subject uuid,p_org uuid) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
  SELECT coalesce(jsonb_agg(to_jsonb(course)), '[]'::jsonb)
  FROM (SELECT c.course_id AS "courseId", c.title FROM venture_data.courses c
    JOIN venture_data.course_staff s USING (org_id,course_id)
    WHERE c.org_id=p_org AND s.person_id=venture_cmd.studio_author(p_subject,p_org)
      AND c.title IS NOT NULL ORDER BY c.title,c.course_id LIMIT 100) course
$$;

CREATE FUNCTION venture_cmd.create_course(p_subject uuid,p_org uuid,p_title text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid := venture_cmd.studio_author(p_subject,p_org);
        course uuid := gen_random_uuid();
BEGIN
  IF actor IS NULL THEN RAISE EXCEPTION 'not permitted' USING ERRCODE='42501'; END IF;
  IF p_title IS NULL OR char_length(btrim(p_title)) NOT BETWEEN 1 AND 120 THEN
    RAISE EXCEPTION 'invalid course' USING ERRCODE='22023';
  END IF;
  INSERT INTO venture_data.courses(org_id,course_id,title) VALUES (p_org,course,btrim(p_title));
  INSERT INTO venture_data.course_staff(org_id,course_id,person_id) VALUES (p_org,course,actor);
  RETURN course;
END
$$;

CREATE FUNCTION venture_cmd.create_studio_quiz(p_subject uuid,p_org uuid,p_course uuid,p_title text,p_prompt text,p_options text[],p_correct int)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid := venture_cmd.studio_author(p_subject,p_org);
        quiz uuid := gen_random_uuid();
        question uuid := gen_random_uuid();
        option_id uuid;
        correct_id uuid;
        position int;
BEGIN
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

CREATE FUNCTION venture_cmd.enrolled_quizzes(p_subject uuid,p_org uuid) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
  SELECT coalesce(jsonb_agg(to_jsonb(quiz)), '[]'::jsonb) FROM (
    SELECT q.quiz_id AS "quizId", sq.title, c.title AS "courseTitle", (a.submitted_at IS NOT NULL) AS submitted
    FROM venture_data.people p JOIN venture_data.enrollments e USING (person_id)
    JOIN venture_data.organizations o USING (org_id)
    JOIN venture_data.courses c USING (org_id,course_id)
    JOIN venture_data.quizzes q USING (org_id,course_id)
    JOIN venture_data.studio_quizzes sq USING (org_id,quiz_id)
    LEFT JOIN venture_data.attempts a ON (a.org_id,a.quiz_id,a.person_id)=(q.org_id,q.quiz_id,p.person_id) AND a.workflow_attempt
    WHERE p.auth_subject=p_subject AND p.active AND p.eligible_until>clock_timestamp()
      AND e.org_id=p_org AND e.active AND o.active AND q.published
    ORDER BY c.title,sq.title,q.quiz_id LIMIT 100
  ) quiz
$$;

CREATE FUNCTION venture_cmd.start_studio_quiz(p_subject uuid,p_org uuid,p_quiz uuid) RETURNS jsonb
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
  INSERT INTO venture_data.attempts(org_id,course_id,quiz_id,attempt_id,person_id,question_id,deadline,workflow_attempt)
  VALUES (p_org,course,p_quiz,gen_random_uuid(),actor,question,clock_timestamp()+interval '30 minutes',true)
  ON CONFLICT (org_id,quiz_id,person_id) WHERE workflow_attempt DO NOTHING;

  SELECT a.attempt_id,a.deadline,a.submitted_at INTO STRICT attempt FROM venture_data.attempts a
  WHERE (a.org_id,a.quiz_id,a.person_id)=(p_org,p_quiz,actor) AND a.workflow_attempt;
  RETURN jsonb_build_object('attemptId',attempt.attempt_id,'prompt',prompt_text,
    'deadline',attempt.deadline,'submitted',attempt.submitted_at IS NOT NULL,'options',
    (SELECT jsonb_agg(jsonb_build_object('optionId',o.option_id,'label',o.label) ORDER BY o.option_id)
      FROM venture_data.options o WHERE (o.org_id,o.quiz_id,o.question_id)=(p_org,p_quiz,question)));
END
$$;

REVOKE ALL ON FUNCTION venture_cmd.studio_author(uuid,uuid),venture_cmd.studio_courses(uuid,uuid),
  venture_cmd.create_course(uuid,uuid,text),venture_cmd.create_studio_quiz(uuid,uuid,uuid,text,text,text[],int),
  venture_cmd.enrolled_quizzes(uuid,uuid),venture_cmd.start_studio_quiz(uuid,uuid,uuid)
  FROM PUBLIC,anon,authenticated,venture_worker;
GRANT EXECUTE ON FUNCTION venture_cmd.studio_courses(uuid,uuid),venture_cmd.create_course(uuid,uuid,text),
  venture_cmd.create_studio_quiz(uuid,uuid,uuid,text,text,text[],int),venture_cmd.enrolled_quizzes(uuid,uuid),
  venture_cmd.start_studio_quiz(uuid,uuid,uuid) TO venture_gateway;

GRANT venture_author,venture_attempt_starter TO CURRENT_USER WITH INHERIT FALSE, SET TRUE;
GRANT USAGE,CREATE ON SCHEMA venture_cmd TO venture_author,venture_attempt_starter;
ALTER FUNCTION venture_cmd.studio_author(uuid,uuid) OWNER TO venture_author;
ALTER FUNCTION venture_cmd.studio_courses(uuid,uuid) OWNER TO venture_author;
ALTER FUNCTION venture_cmd.create_course(uuid,uuid,text) OWNER TO venture_author;
ALTER FUNCTION venture_cmd.create_studio_quiz(uuid,uuid,uuid,text,text,text[],int) OWNER TO venture_author;
ALTER FUNCTION venture_cmd.enrolled_quizzes(uuid,uuid) OWNER TO venture_attempt_starter;
ALTER FUNCTION venture_cmd.start_studio_quiz(uuid,uuid,uuid) OWNER TO venture_attempt_starter;
REVOKE CREATE ON SCHEMA venture_cmd FROM venture_author,venture_attempt_starter;
GRANT venture_author,venture_attempt_starter TO CURRENT_USER WITH INHERIT FALSE, SET FALSE;
COMMENT ON TABLE venture_data.studio_quizzes IS 'venture synthetic course workflow 20261216201653';
COMMIT;
