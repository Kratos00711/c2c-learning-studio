-- Reference migration for a FRESH disposable PostgreSQL 15+ database ONLY.
-- Not a full production schema or hosted Supabase migration. Run as local superuser.
BEGIN;
CREATE ROLE venture_gateway LOGIN NOINHERIT NOBYPASSRLS NOSUPERUSER NOCREATEDB NOCREATEROLE;
CREATE ROLE venture_worker LOGIN NOINHERIT NOBYPASSRLS NOSUPERUSER NOCREATEDB NOCREATEROLE;
CREATE ROLE venture_reader NOLOGIN NOINHERIT NOBYPASSRLS;
CREATE ROLE venture_grader NOLOGIN NOINHERIT NOBYPASSRLS;
-- Stand-ins when running outside Supabase; never grant them application access.
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon NOLOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF;
END $$;
CREATE SCHEMA venture_data;
CREATE SCHEMA venture_secret;
CREATE SCHEMA venture_cmd;
CREATE SCHEMA venture_audit;
REVOKE ALL ON SCHEMA venture_data, venture_secret, venture_cmd, venture_audit FROM PUBLIC, anon, authenticated, venture_gateway, venture_worker;
ALTER DEFAULT PRIVILEGES IN SCHEMA venture_cmd REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
-- The global default is also revoked for the creating role in this disposable DB.
ALTER DEFAULT PRIVILEGES REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;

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
GRANT USAGE,CREATE ON SCHEMA venture_cmd TO venture_reader,venture_grader;
ALTER FUNCTION venture_cmd.read_options(uuid,uuid,uuid,uuid) OWNER TO venture_reader;
ALTER FUNCTION venture_cmd.submit_answer(uuid,uuid,uuid,uuid) OWNER TO venture_grader;
REVOKE CREATE ON SCHEMA venture_cmd FROM venture_reader,venture_grader;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA venture_cmd FROM PUBLIC,anon,authenticated,venture_gateway,venture_worker;
GRANT USAGE ON SCHEMA venture_cmd TO venture_gateway;
GRANT EXECUTE ON FUNCTION venture_cmd.read_options(uuid,uuid,uuid,uuid),venture_cmd.submit_answer(uuid,uuid,uuid,uuid) TO venture_gateway;
-- Gateway/worker login passwords are intentionally unset; provision via secret manager
-- on staging. No role membership in function owners; worker has zero command access.
COMMIT;
