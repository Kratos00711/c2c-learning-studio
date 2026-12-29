-- Synthetic development only. PostgreSQL 16 or newer. No fixture data or credentials.
-- Derived from the v4.2 security slice. Keep provider roles and global defaults intact.
-- The provisioning script constrains application of this migration to the synthetic project.
BEGIN;
SET LOCAL search_path = pg_catalog, pg_temp;

-- 001_security_slice.sql
CREATE ROLE venture_gateway NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE;
CREATE ROLE venture_worker NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE;
CREATE ROLE venture_reader NOLOGIN NOINHERIT;
CREATE ROLE venture_grader NOLOGIN NOINHERIT;
CREATE SCHEMA venture_data;
CREATE SCHEMA venture_secret;
CREATE SCHEMA venture_cmd;
CREATE SCHEMA venture_audit;
REVOKE ALL ON SCHEMA venture_data, venture_secret, venture_cmd, venture_audit FROM PUBLIC, anon, authenticated, venture_gateway, venture_worker;

CREATE TABLE venture_data.people (
 person_id uuid PRIMARY KEY, auth_subject uuid UNIQUE NOT NULL,
 active boolean NOT NULL DEFAULT true, eligible_until timestamptz NOT NULL
);
CREATE TABLE venture_data.organizations (
 org_id uuid PRIMARY KEY, active boolean NOT NULL DEFAULT true
);
CREATE TABLE venture_data.org_members (
 org_id uuid REFERENCES venture_data.organizations, person_id uuid REFERENCES venture_data.people,
 active boolean NOT NULL DEFAULT true, PRIMARY KEY(org_id,person_id)
);
CREATE TABLE venture_data.courses (
 org_id uuid REFERENCES venture_data.organizations, course_id uuid,
 PRIMARY KEY(org_id,course_id)
);
CREATE TABLE venture_data.course_staff (
 org_id uuid, course_id uuid, person_id uuid, can_grade boolean NOT NULL DEFAULT false,
 PRIMARY KEY(org_id,course_id,person_id),
 FOREIGN KEY(org_id,course_id) REFERENCES venture_data.courses,
 FOREIGN KEY(org_id,person_id) REFERENCES venture_data.org_members
);
CREATE TABLE venture_data.enrollments (
 org_id uuid, course_id uuid, person_id uuid REFERENCES venture_data.people,
 active boolean NOT NULL DEFAULT true, PRIMARY KEY(org_id,course_id,person_id),
 FOREIGN KEY(org_id,course_id) REFERENCES venture_data.courses
);
-- quiz_id represents a particular published version in this slice, not an editable quiz.
CREATE TABLE venture_data.quizzes (
 org_id uuid, course_id uuid NOT NULL, quiz_id uuid,
 published boolean NOT NULL DEFAULT false,
 PRIMARY KEY(org_id,quiz_id), UNIQUE(org_id,course_id,quiz_id),
 FOREIGN KEY(org_id,course_id) REFERENCES venture_data.courses
);
CREATE TABLE venture_data.questions (
 org_id uuid, quiz_id uuid, question_id uuid, prompt text NOT NULL,
 PRIMARY KEY(org_id,quiz_id,question_id),
 FOREIGN KEY(org_id,quiz_id) REFERENCES venture_data.quizzes
);
CREATE TABLE venture_data.options (
 org_id uuid, quiz_id uuid, question_id uuid, option_id uuid, label text NOT NULL,
 PRIMARY KEY(org_id,quiz_id,question_id,option_id),
 FOREIGN KEY(org_id,quiz_id,question_id) REFERENCES venture_data.questions
);
CREATE TABLE venture_secret.answer_keys (
 org_id uuid, quiz_id uuid, question_id uuid, correct_option_id uuid NOT NULL,
 PRIMARY KEY(org_id,quiz_id,question_id),
 FOREIGN KEY(org_id,quiz_id,question_id,correct_option_id) REFERENCES venture_data.options
);
-- Future hidden tests: private by construction; no command exposes them in this slice.
CREATE TABLE venture_data.labs (
 org_id uuid, course_id uuid NOT NULL, lab_id uuid,
 PRIMARY KEY(org_id,lab_id), FOREIGN KEY(org_id,course_id) REFERENCES venture_data.courses
);
CREATE TABLE venture_secret.lab_test_cases (
 org_id uuid, lab_id uuid, test_id uuid, expected text NOT NULL,
 PRIMARY KEY(org_id,lab_id,test_id), FOREIGN KEY(org_id,lab_id) REFERENCES venture_data.labs
);
-- Single-question submission slice; full quiz attempt, publication and release workflows are separate work.
CREATE TABLE venture_data.attempts (
 org_id uuid, course_id uuid NOT NULL, quiz_id uuid NOT NULL, attempt_id uuid, person_id uuid NOT NULL,
 question_id uuid NOT NULL, deadline timestamptz NOT NULL, submitted_at timestamptz,
 PRIMARY KEY(org_id,attempt_id), UNIQUE(org_id,attempt_id,person_id), UNIQUE(org_id,attempt_id,quiz_id,question_id,person_id),
 FOREIGN KEY(org_id,course_id,quiz_id) REFERENCES venture_data.quizzes(org_id,course_id,quiz_id),
 FOREIGN KEY(org_id,course_id,person_id) REFERENCES venture_data.enrollments,
 FOREIGN KEY(org_id,quiz_id,question_id) REFERENCES venture_data.questions
);
CREATE TABLE venture_secret.graded_answers (
 org_id uuid, attempt_id uuid, quiz_id uuid NOT NULL, question_id uuid NOT NULL, person_id uuid NOT NULL, option_id uuid NOT NULL,
 score smallint NOT NULL CHECK(score IN (0,1)), PRIMARY KEY(org_id,attempt_id),
 FOREIGN KEY(org_id,attempt_id,quiz_id,question_id,person_id) REFERENCES venture_data.attempts(org_id,attempt_id,quiz_id,question_id,person_id),
 FOREIGN KEY(org_id,quiz_id,question_id,option_id) REFERENCES venture_data.options
);
CREATE TABLE venture_audit.submission_events (
 org_id uuid, attempt_id uuid, actor uuid NOT NULL REFERENCES venture_data.people,
 occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(org_id,attempt_id), FOREIGN KEY(org_id,attempt_id,actor) REFERENCES venture_data.attempts(org_id,attempt_id,person_id)
);

-- Neither function owner owns tables. Explicit RLS policies permit only the operation
-- class needed by its function. Tenant+actor checks live in the functions below.
DO $$ DECLARE t record; BEGIN
 FOR t IN SELECT schemaname,tablename FROM pg_tables WHERE schemaname IN ('venture_data','venture_secret','venture_audit') LOOP
  EXECUTE format('ALTER TABLE %I.%I ENABLE ROW LEVEL SECURITY',t.schemaname,t.tablename);
  EXECUTE format('ALTER TABLE %I.%I FORCE ROW LEVEL SECURITY',t.schemaname,t.tablename);
 END LOOP;
END $$;
GRANT USAGE ON SCHEMA venture_data TO venture_reader,venture_grader;
GRANT USAGE ON SCHEMA venture_secret,venture_audit TO venture_grader;
GRANT SELECT ON venture_data.people,venture_data.organizations,venture_data.enrollments,venture_data.quizzes,venture_data.questions,venture_data.options TO venture_reader,venture_grader;
GRANT SELECT ON venture_data.attempts TO venture_grader;
GRANT UPDATE(submitted_at) ON venture_data.attempts TO venture_grader;
GRANT SELECT ON venture_secret.answer_keys TO venture_grader;
GRANT SELECT(org_id,attempt_id,option_id) ON venture_secret.graded_answers TO venture_grader;
GRANT INSERT ON venture_secret.graded_answers TO venture_grader;
GRANT INSERT ON venture_audit.submission_events TO venture_grader;
DO $$ DECLARE n text; BEGIN
 FOREACH n IN ARRAY ARRAY['people','organizations','enrollments','quizzes','questions','options'] LOOP
  EXECUTE format('CREATE POLICY scoped_function_read ON venture_data.%I FOR SELECT TO venture_reader,venture_grader USING (true)',n);
 END LOOP;
END $$;
CREATE POLICY attempt_read ON venture_data.attempts FOR SELECT TO venture_grader USING(true);
CREATE POLICY attempt_submit ON venture_data.attempts FOR UPDATE TO venture_grader USING(true) WITH CHECK(true);
CREATE POLICY key_read ON venture_secret.answer_keys FOR SELECT TO venture_grader USING(true);
CREATE POLICY retry_read ON venture_secret.graded_answers FOR SELECT TO venture_grader USING(true);
CREATE POLICY answer_insert ON venture_secret.graded_answers FOR INSERT TO venture_grader WITH CHECK(true);
CREATE POLICY audit_insert ON venture_audit.submission_events FOR INSERT TO venture_grader WITH CHECK(true);

-- Actor is a verified Supabase Auth subject injected by the trusted gateway, never
-- a browser-selected parameter. These functions are NOT exposed via PostgREST.
CREATE FUNCTION venture_cmd.read_options(p_subject uuid,p_org uuid,p_quiz uuid,p_question uuid)
RETURNS TABLE(option_id uuid,label text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
BEGIN
 RETURN QUERY
 SELECT o.option_id,o.label FROM venture_data.options o
 JOIN venture_data.quizzes q ON (q.org_id,q.quiz_id)=(o.org_id,o.quiz_id)
 JOIN venture_data.organizations g ON g.org_id=q.org_id
 JOIN venture_data.enrollments e ON (e.org_id,e.course_id)=(q.org_id,q.course_id)
 JOIN venture_data.people p ON p.person_id=e.person_id
 WHERE p.auth_subject=p_subject AND p.active AND p.eligible_until>clock_timestamp()
 AND g.active AND e.active AND q.published
 AND o.org_id=p_org AND o.quiz_id=p_quiz AND o.question_id=p_question
 ORDER BY o.option_id;
END $$;

CREATE FUNCTION venture_cmd.submit_answer(p_subject uuid,p_org uuid,p_attempt uuid,p_option uuid)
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
-- Ownership transfer requires schema CREATE for the target owner; revoke immediately.
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA venture_cmd FROM PUBLIC,anon,authenticated,venture_gateway,venture_worker;
GRANT USAGE ON SCHEMA venture_cmd TO venture_gateway;
GRANT EXECUTE ON FUNCTION venture_cmd.read_options(uuid,uuid,uuid,uuid),venture_cmd.submit_answer(uuid,uuid,uuid,uuid) TO venture_gateway;
-- Gateway/worker login passwords are intentionally unset; provision via secret manager
-- on staging. No role membership in function owners; worker has zero command access.
GRANT venture_reader,venture_grader TO CURRENT_USER WITH INHERIT FALSE, SET TRUE;
GRANT USAGE,CREATE ON SCHEMA venture_cmd TO venture_reader,venture_grader;
ALTER FUNCTION venture_cmd.read_options(uuid,uuid,uuid,uuid) OWNER TO venture_reader;
ALTER FUNCTION venture_cmd.submit_answer(uuid,uuid,uuid,uuid) OWNER TO venture_grader;
REVOKE CREATE ON SCHEMA venture_cmd FROM venture_reader,venture_grader;
GRANT venture_reader,venture_grader TO CURRENT_USER WITH INHERIT FALSE, SET FALSE;

-- 002_rate_limit.sql
CREATE ROLE venture_limiter NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE;
CREATE SCHEMA venture_limits;
REVOKE ALL ON SCHEMA venture_limits FROM PUBLIC,anon,authenticated,venture_gateway,venture_worker;
CREATE TABLE venture_limits.buckets (
  route text NOT NULL CHECK (route IN ('preauth','read','submit')),
  subject uuid NOT NULL,
  window_start timestamptz NOT NULL,
  hits integer NOT NULL CHECK(hits BETWEEN 1 AND 120),
  PRIMARY KEY(route,subject)
);
ALTER TABLE venture_limits.buckets ENABLE ROW LEVEL SECURITY;
ALTER TABLE venture_limits.buckets FORCE ROW LEVEL SECURITY;
GRANT USAGE ON SCHEMA venture_limits TO venture_limiter;
GRANT SELECT,INSERT,UPDATE ON venture_limits.buckets TO venture_limiter;
CREATE POLICY limiter_only ON venture_limits.buckets TO venture_limiter USING(true) WITH CHECK(true);
CREATE FUNCTION venture_cmd.take_budget(p_route text,p_subject uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE bucket_id uuid; cap integer; start_at timestamptz; accepted boolean;
BEGIN
  IF p_route IS NULL OR p_route NOT IN ('preauth','read','submit') THEN
    RAISE EXCEPTION 'invalid route' USING ERRCODE='22023';
  END IF;
  IF p_route='preauth' THEN
    IF p_subject IS NOT NULL THEN RAISE EXCEPTION 'invalid subject' USING ERRCODE='22023'; END IF;
    bucket_id := '00000000-0000-0000-0000-000000000000'; cap := 120;
  ELSE
    -- No arbitrary identities can create bucket rows. Existence only, not authorization.
    IF p_subject IS NULL OR NOT EXISTS(SELECT 1 FROM venture_data.people p WHERE p.auth_subject=p_subject AND p.active AND p.eligible_until>clock_timestamp()) THEN RETURN false; END IF;
    bucket_id := p_subject; cap := CASE p_route WHEN 'read' THEN 60 ELSE 5 END;
  END IF;
  start_at := date_trunc('minute',clock_timestamp());
  INSERT INTO venture_limits.buckets AS b(route,subject,window_start,hits)
  VALUES(p_route,bucket_id,start_at,1)
  ON CONFLICT(route,subject) DO UPDATE
    SET window_start=excluded.window_start,
        hits=CASE WHEN b.window_start<excluded.window_start THEN 1 ELSE b.hits+1 END
    WHERE b.window_start<excluded.window_start OR (b.window_start=excluded.window_start AND b.hits<cap)
  RETURNING true INTO accepted;
  RETURN coalesce(accepted,false);
END $$;
GRANT USAGE ON SCHEMA venture_data TO venture_limiter;
GRANT SELECT(auth_subject,active,eligible_until) ON venture_data.people TO venture_limiter;
CREATE POLICY limiter_subject ON venture_data.people FOR SELECT TO venture_limiter USING(true);
REVOKE ALL ON FUNCTION venture_cmd.take_budget(text,uuid) FROM PUBLIC,anon,authenticated,venture_worker,venture_gateway;
GRANT EXECUTE ON FUNCTION venture_cmd.take_budget(text,uuid) TO venture_gateway;
GRANT venture_limiter TO CURRENT_USER WITH INHERIT FALSE, SET TRUE;
GRANT USAGE,CREATE ON SCHEMA venture_cmd TO venture_limiter;
ALTER FUNCTION venture_cmd.take_budget(text,uuid) OWNER TO venture_limiter;
REVOKE CREATE ON SCHEMA venture_cmd FROM venture_limiter;
GRANT venture_limiter TO CURRENT_USER WITH INHERIT FALSE, SET FALSE;

-- 003_workspace_access.sql
CREATE ROLE venture_access_reader NOLOGIN NOINHERIT;
CREATE TABLE venture_data.platform_admins (
  person_id uuid PRIMARY KEY REFERENCES venture_data.people,
  active boolean NOT NULL DEFAULT true
);
ALTER TABLE venture_data.platform_admins ENABLE ROW LEVEL SECURITY;
ALTER TABLE venture_data.platform_admins FORCE ROW LEVEL SECURITY;
GRANT USAGE ON SCHEMA venture_data TO venture_access_reader;
GRANT SELECT(person_id,auth_subject,active,eligible_until) ON venture_data.people TO venture_access_reader;
GRANT SELECT(org_id,active) ON venture_data.organizations TO venture_access_reader;
GRANT SELECT(org_id,person_id,active) ON venture_data.enrollments,venture_data.org_members TO venture_access_reader;
GRANT SELECT(person_id,active) ON venture_data.platform_admins TO venture_access_reader;
CREATE POLICY workspace_read ON venture_data.people FOR SELECT TO venture_access_reader USING (true);
CREATE POLICY workspace_read ON venture_data.organizations FOR SELECT TO venture_access_reader USING (true);
CREATE POLICY workspace_read ON venture_data.enrollments FOR SELECT TO venture_access_reader USING (true);
CREATE POLICY workspace_read ON venture_data.org_members FOR SELECT TO venture_access_reader USING (true);
CREATE POLICY workspace_read ON venture_data.platform_admins FOR SELECT TO venture_access_reader USING (true);

-- One scoped decision per request. Admin does not inherit tenant permissions.
CREATE FUNCTION venture_cmd.has_workspace_access(p_subject uuid,p_workspace text,p_org uuid)
RETURNS boolean LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
  SELECT EXISTS (
    SELECT 1 FROM venture_data.people AS person
    WHERE person.auth_subject=p_subject AND person.active
      AND person.eligible_until>statement_timestamp()
      AND CASE p_workspace
        WHEN 'admin' THEN p_org IS NULL AND EXISTS (
          SELECT 1 FROM venture_data.platform_admins AS admin
          WHERE admin.person_id=person.person_id AND admin.active
        )
        WHEN 'organisation' THEN EXISTS (
          SELECT 1 FROM venture_data.org_members AS member
          JOIN venture_data.organizations AS org USING (org_id)
          WHERE member.person_id=person.person_id AND member.org_id=p_org
            AND member.active AND org.active
        )
        WHEN 'student' THEN EXISTS (
          SELECT 1 FROM venture_data.enrollments AS enrollment
          JOIN venture_data.organizations AS org USING (org_id)
          WHERE enrollment.person_id=person.person_id AND enrollment.org_id=p_org
            AND enrollment.active AND org.active
        )
        ELSE false
      END
  );
$$;
REVOKE ALL ON FUNCTION venture_cmd.has_workspace_access(uuid,text,uuid) FROM PUBLIC,anon,authenticated,venture_worker;
GRANT EXECUTE ON FUNCTION venture_cmd.has_workspace_access(uuid,text,uuid) TO venture_gateway;
GRANT venture_access_reader TO CURRENT_USER WITH INHERIT FALSE, SET TRUE;
GRANT USAGE,CREATE ON SCHEMA venture_cmd TO venture_access_reader;
ALTER FUNCTION venture_cmd.has_workspace_access(uuid,text,uuid) OWNER TO venture_access_reader;
REVOKE CREATE ON SCHEMA venture_cmd FROM venture_access_reader;
GRANT venture_access_reader TO CURRENT_USER WITH INHERIT FALSE, SET FALSE;

ALTER ROLE venture_gateway SET statement_timeout = '2s';
COMMENT ON SCHEMA venture_cmd IS 'venture synthetic development 20261216153203';
COMMIT;
