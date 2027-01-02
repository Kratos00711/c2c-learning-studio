BEGIN;
SET LOCAL search_path=pg_catalog,pg_temp;

-- NULL preserves the historic one-attempt-per-published-edition behavior.
-- A finite value limits starts across the whole immutable quiz family.
CREATE TABLE venture_data.quiz_attempt_policies (
 org_id uuid NOT NULL,
 root_quiz_id uuid NOT NULL,
 max_attempts int CHECK(max_attempts BETWEEN 1 AND 20),
 updated_by uuid NOT NULL REFERENCES venture_data.people(person_id),
 updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(org_id,root_quiz_id),
 FOREIGN KEY(org_id,root_quiz_id) REFERENCES venture_data.quizzes(org_id,quiz_id)
);
COMMENT ON TABLE venture_data.quiz_attempt_policies IS 'venture synthetic quiz family attempt policy 20270108000000';
ALTER TABLE venture_data.quiz_attempt_policies ENABLE ROW LEVEL SECURITY;
ALTER TABLE venture_data.quiz_attempt_policies FORCE ROW LEVEL SECURITY;
REVOKE ALL ON venture_data.quiz_attempt_policies FROM PUBLIC,anon,authenticated,venture_gateway,venture_worker;
GRANT SELECT,INSERT,UPDATE ON venture_data.quiz_attempt_policies TO venture_author;
GRANT SELECT,INSERT ON venture_data.quiz_attempt_policies TO venture_attempt_starter;
CREATE POLICY quiz_attempt_policy_author_read ON venture_data.quiz_attempt_policies FOR SELECT TO venture_author USING(true);
CREATE POLICY quiz_attempt_policy_author_insert ON venture_data.quiz_attempt_policies FOR INSERT TO venture_author WITH CHECK(true);
CREATE POLICY quiz_attempt_policy_author_update ON venture_data.quiz_attempt_policies FOR UPDATE TO venture_author USING(true) WITH CHECK(true);
CREATE POLICY quiz_attempt_policy_start_read ON venture_data.quiz_attempt_policies FOR SELECT TO venture_attempt_starter USING(true);
CREATE POLICY quiz_attempt_policy_start_insert ON venture_data.quiz_attempt_policies FOR INSERT TO venture_attempt_starter WITH CHECK(true);

GRANT venture_author,venture_attempt_starter TO CURRENT_USER WITH INHERIT FALSE,SET TRUE;
GRANT CREATE ON SCHEMA venture_cmd TO venture_author,venture_attempt_starter;

SET LOCAL ROLE venture_author;
CREATE FUNCTION venture_cmd.quiz_attempt_policy_state(p_subject uuid,p_org uuid,p_root_quiz uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid; course uuid; max_value int;
BEGIN
 actor:=venture_cmd.lock_quiz_revision_author(p_subject,p_org,p_root_quiz);
 IF actor IS NULL THEN RAISE EXCEPTION 'not permitted' USING ERRCODE='42501'; END IF;
 SELECT q.course_id INTO course FROM venture_data.quizzes q
  WHERE q.org_id=p_org AND q.quiz_id=p_root_quiz;
 SELECT max_attempts INTO max_value FROM venture_data.quiz_attempt_policies
  WHERE org_id=p_org AND root_quiz_id=p_root_quiz;
 RETURN jsonb_build_object('rootQuizId',p_root_quiz,'courseId',course,'maxAttempts',max_value);
END $$;

CREATE FUNCTION venture_cmd.save_quiz_attempt_policy(p_subject uuid,p_org uuid,p_root_quiz uuid,p_max_attempts int) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid; course uuid;
BEGIN
 IF p_max_attempts IS NOT NULL AND p_max_attempts NOT BETWEEN 1 AND 20 THEN
  RAISE EXCEPTION 'invalid quiz attempt limit' USING ERRCODE='22023';
 END IF;
 actor:=venture_cmd.lock_quiz_revision_author(p_subject,p_org,p_root_quiz);
 IF actor IS NULL THEN RAISE EXCEPTION 'not permitted' USING ERRCODE='42501'; END IF;
 -- Starts take a shared advisory lock for this family. The exclusive lock
 -- orders policy writes against starts without serializing different learners.
 SELECT q.course_id INTO course FROM venture_data.quizzes q
  WHERE q.org_id=p_org AND q.quiz_id=p_root_quiz;
 IF course IS NULL THEN RAISE EXCEPTION 'not permitted' USING ERRCODE='42501'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(p_org::text||':'||p_root_quiz::text,640));
 INSERT INTO venture_data.quiz_attempt_policies(org_id,root_quiz_id,max_attempts,updated_by)
  VALUES(p_org,p_root_quiz,p_max_attempts,actor)
  ON CONFLICT(org_id,root_quiz_id) DO UPDATE
   SET max_attempts=excluded.max_attempts,updated_by=excluded.updated_by,updated_at=clock_timestamp();
 RETURN jsonb_build_object('rootQuizId',p_root_quiz,'courseId',course,'maxAttempts',p_max_attempts);
END $$;
REVOKE ALL ON FUNCTION venture_cmd.quiz_attempt_policy_state(uuid,uuid,uuid),venture_cmd.save_quiz_attempt_policy(uuid,uuid,uuid,int)
 FROM PUBLIC,anon,authenticated,venture_worker;
GRANT EXECUTE ON FUNCTION venture_cmd.quiz_attempt_policy_state(uuid,uuid,uuid),venture_cmd.save_quiz_attempt_policy(uuid,uuid,uuid,int) TO venture_gateway;
COMMENT ON FUNCTION venture_cmd.quiz_attempt_policy_state(uuid,uuid,uuid) IS 'venture synthetic quiz family attempt policy 20270108000000';
COMMENT ON FUNCTION venture_cmd.save_quiz_attempt_policy(uuid,uuid,uuid,int) IS 'venture synthetic quiz family attempt policy 20270108000000';
RESET ROLE;

SET LOCAL ROLE venture_attempt_starter;
CREATE OR REPLACE FUNCTION venture_cmd.start_studio_quiz(p_subject uuid,p_org uuid,p_quiz uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid; course uuid; question uuid; prompt_text text; attempt record; root_quiz uuid; max_value int; used int;
BEGIN
 SELECT p.person_id,e.course_id,sq.question_id,qn.prompt,coalesce(revision.quiz_id,p_quiz)
  INTO actor,course,question,prompt_text,root_quiz
 FROM venture_data.people p JOIN venture_data.enrollments e USING(person_id)
 JOIN venture_data.organizations o USING(org_id)
 JOIN venture_data.quizzes q USING(org_id,course_id)
 JOIN venture_data.studio_quizzes sq USING(org_id,quiz_id)
 JOIN venture_data.questions qn USING(org_id,quiz_id,question_id)
 LEFT JOIN venture_data.quiz_published_revisions revision
  ON revision.org_id=q.org_id AND revision.edition_quiz_id=q.quiz_id
 WHERE p.auth_subject=p_subject AND p.active AND p.eligible_until>clock_timestamp()
  AND e.org_id=p_org AND e.active AND o.active AND q.quiz_id=p_quiz AND q.published;
 IF NOT FOUND THEN RAISE EXCEPTION 'not permitted' USING ERRCODE='42501'; END IF;

 -- Keep the existing lifecycle coordination and recheck after waits. These
 -- row locks make concurrent identity, organisation, enrollment, and quiz
 -- revocation visible before a new attempt can be created.
 PERFORM 1 FROM venture_data.organizations WHERE org_id=p_org FOR SHARE;
 PERFORM 1 FROM venture_data.people WHERE person_id=actor FOR SHARE;
 PERFORM 1 FROM venture_data.enrollments WHERE org_id=p_org AND course_id=course AND person_id=actor FOR SHARE;
 PERFORM 1 FROM venture_data.quizzes WHERE org_id=p_org AND quiz_id=p_quiz FOR SHARE;
 PERFORM 1 FROM venture_data.quizzes WHERE org_id=p_org AND quiz_id=root_quiz FOR SHARE;
 IF NOT EXISTS(SELECT FROM venture_data.people p JOIN venture_data.enrollments e USING(person_id)
   JOIN venture_data.organizations o USING(org_id) JOIN venture_data.quizzes q USING(org_id,course_id)
   WHERE p.person_id=actor AND p.auth_subject=p_subject AND p.active AND p.eligible_until>clock_timestamp()
    AND e.org_id=p_org AND e.course_id=course AND e.active AND o.active AND q.quiz_id=p_quiz AND q.published)
 THEN RAISE EXCEPTION 'not permitted' USING ERRCODE='42501'; END IF;

 -- Serialize policy edits against starts with a shared family lock, then
 -- serialize starts only for this learner and family (not every learner).
 PERFORM 1 FROM venture_data.quizzes WHERE org_id=p_org AND quiz_id=root_quiz FOR SHARE;
 PERFORM pg_advisory_xact_lock_shared(hashtextextended(p_org::text||':'||root_quiz::text,640));
 PERFORM pg_advisory_xact_lock(hashtextextended(p_org::text||':'||root_quiz::text||':'||actor::text,641));
 INSERT INTO venture_data.quiz_attempt_policies(org_id,root_quiz_id,max_attempts,updated_by)
  VALUES(p_org,root_quiz,NULL,actor) ON CONFLICT(org_id,root_quiz_id) DO NOTHING;
 SELECT max_attempts INTO max_value FROM venture_data.quiz_attempt_policies
  WHERE org_id=p_org AND root_quiz_id=root_quiz;

 -- Reopening the same edition is idempotent even when the family quota is full.
 SELECT a.attempt_id,a.deadline,a.submitted_at INTO attempt FROM venture_data.attempts a
  WHERE (a.org_id,a.quiz_id,a.person_id)=(p_org,p_quiz,actor) AND a.workflow_attempt;
 IF NOT FOUND THEN
  IF max_value IS NOT NULL THEN
   SELECT count(*)::int INTO used FROM venture_data.attempts a
    LEFT JOIN venture_data.quiz_published_revisions r ON r.org_id=a.org_id AND r.edition_quiz_id=a.quiz_id
    WHERE a.org_id=p_org AND a.person_id=actor AND a.workflow_attempt
     AND coalesce(r.quiz_id,a.quiz_id)=root_quiz;
   IF used>=max_value THEN RAISE EXCEPTION 'quiz family attempt limit reached' USING ERRCODE='P6401'; END IF;
  END IF;
  INSERT INTO venture_data.attempts(org_id,course_id,quiz_id,attempt_id,person_id,question_id,deadline,workflow_attempt)
   VALUES(p_org,course,p_quiz,gen_random_uuid(),actor,question,clock_timestamp()+interval '30 minutes',true)
   ON CONFLICT (org_id,quiz_id,person_id) WHERE workflow_attempt DO NOTHING;
  IF NOT EXISTS(SELECT FROM venture_data.people p JOIN venture_data.enrollments e USING(person_id)
    JOIN venture_data.organizations o USING(org_id) JOIN venture_data.quizzes q USING(org_id,course_id)
    WHERE p.person_id=actor AND p.auth_subject=p_subject AND p.active AND p.eligible_until>clock_timestamp()
     AND e.org_id=p_org AND e.course_id=course AND e.active AND o.active AND q.quiz_id=p_quiz AND q.published)
  THEN RAISE EXCEPTION 'not permitted' USING ERRCODE='42501'; END IF;
  SELECT a.attempt_id,a.deadline,a.submitted_at INTO STRICT attempt FROM venture_data.attempts a
   WHERE (a.org_id,a.quiz_id,a.person_id)=(p_org,p_quiz,actor) AND a.workflow_attempt;
 END IF;
 RETURN jsonb_build_object('attemptId',attempt.attempt_id,'prompt',prompt_text,
  'deadline',attempt.deadline,'submitted',attempt.submitted_at IS NOT NULL,'options',
  (SELECT jsonb_agg(jsonb_build_object('optionId',o.option_id,'label',o.label) ORDER BY o.option_id)
   FROM venture_data.options o WHERE (o.org_id,o.quiz_id,o.question_id)=(p_org,p_quiz,question)));
END $$;
REVOKE ALL ON FUNCTION venture_cmd.start_studio_quiz(uuid,uuid,uuid) FROM PUBLIC,anon,authenticated,venture_worker;
GRANT EXECUTE ON FUNCTION venture_cmd.start_studio_quiz(uuid,uuid,uuid) TO venture_gateway;

CREATE OR REPLACE FUNCTION venture_cmd.student_quiz_page(p_subject uuid,p_org uuid,p_after uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE result jsonb;
BEGIN
 WITH snapshot AS MATERIALIZED(SELECT clock_timestamp() AS now_at),bounded AS MATERIALIZED(
  SELECT q.quiz_id,sq.title,c.title AS course_title,a.attempt_id,a.deadline,a.submitted_at,snapshot.now_at,
   coalesce(revision.quiz_id,q.quiz_id) AS root_quiz_id,coalesce(revision.version,1) AS edition,
   policy.max_attempts,
   CASE WHEN policy.max_attempts IS NULL THEN CASE WHEN a.attempt_id IS NULL THEN 0 ELSE 1 END
    ELSE (SELECT count(*)::int FROM venture_data.attempts family_attempt
     LEFT JOIN venture_data.quiz_published_revisions family_revision
      ON family_revision.org_id=family_attempt.org_id AND family_revision.edition_quiz_id=family_attempt.quiz_id
     WHERE family_attempt.org_id=q.org_id AND family_attempt.person_id=p.person_id AND family_attempt.workflow_attempt
      AND coalesce(family_revision.quiz_id,family_attempt.quiz_id)=coalesce(revision.quiz_id,q.quiz_id))
   END AS attempts_used
  FROM venture_data.people p JOIN venture_data.enrollments e USING(person_id)
  JOIN venture_data.organizations o USING(org_id) JOIN venture_data.courses c USING(org_id,course_id)
  JOIN venture_data.quizzes q USING(org_id,course_id) JOIN venture_data.studio_quizzes sq USING(org_id,quiz_id)
  LEFT JOIN venture_data.attempts a ON (a.org_id,a.quiz_id,a.person_id)=(q.org_id,q.quiz_id,p.person_id) AND a.workflow_attempt
  LEFT JOIN venture_data.quiz_published_revisions revision ON revision.org_id=q.org_id AND revision.edition_quiz_id=q.quiz_id
  LEFT JOIN venture_data.quiz_attempt_policies policy ON policy.org_id=q.org_id AND policy.root_quiz_id=coalesce(revision.quiz_id,q.quiz_id)
  CROSS JOIN snapshot
  WHERE p.auth_subject=p_subject AND p.active AND p.eligible_until>snapshot.now_at
   AND e.org_id=p_org AND e.active AND o.active AND q.published AND (p_after IS NULL OR q.quiz_id>p_after)
  ORDER BY q.quiz_id LIMIT 26
 ),page AS(SELECT *,row_number() OVER(ORDER BY quiz_id) AS position FROM bounded)
 SELECT jsonb_build_object(
  'quizzes',coalesce(jsonb_agg(jsonb_build_object('quizId',quiz_id,'title',title,'courseTitle',course_title,
   'status',CASE WHEN submitted_at IS NOT NULL THEN 'submitted' WHEN attempt_id IS NULL THEN 'not_started' WHEN deadline<=now_at THEN 'closed' ELSE 'in_progress' END,
   'deadline',deadline,'submittedAt',submitted_at,'receipt',CASE WHEN submitted_at IS NOT NULL THEN attempt_id ELSE NULL END,
   'serverTime',now_at,'rootQuizId',root_quiz_id,'edition',edition,'maxAttempts',max_attempts,
   'attemptsUsed',attempts_used,'attemptsRemaining',CASE WHEN max_attempts IS NULL THEN NULL ELSE greatest(max_attempts-attempts_used,0) END)
   ORDER BY position) FILTER(WHERE position<=25),'[]'::jsonb),
  'nextAfter',CASE WHEN count(*)>25 THEN (SELECT quiz_id::text FROM page WHERE position=25) ELSE NULL END
 ) INTO result FROM page;
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION venture_cmd.student_quiz_page(uuid,uuid,uuid) FROM PUBLIC,anon,authenticated,venture_worker;
GRANT EXECUTE ON FUNCTION venture_cmd.student_quiz_page(uuid,uuid,uuid) TO venture_gateway;
COMMENT ON FUNCTION venture_cmd.start_studio_quiz(uuid,uuid,uuid) IS 'venture synthetic quiz family attempt policy start guard 20270108000000';
COMMENT ON FUNCTION venture_cmd.student_quiz_page(uuid,uuid,uuid) IS 'venture synthetic student quiz page family attempt metadata 20270108000000';
RESET ROLE;
REVOKE CREATE ON SCHEMA venture_cmd FROM venture_author,venture_attempt_starter;
GRANT venture_author,venture_attempt_starter TO CURRENT_USER WITH INHERIT FALSE,SET FALSE;
COMMIT;
