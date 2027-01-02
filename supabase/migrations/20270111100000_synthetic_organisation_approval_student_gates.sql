BEGIN;
SET LOCAL search_path=pg_catalog,pg_temp;

-- Hosted migration sessions are not function owners. Collect generated DDL in
-- a session-local table, then execute each batch under its original owner.
CREATE TEMP TABLE venture_student_approval_ddl(
 owner_role name NOT NULL,
 function_signature text NOT NULL,
 definition text NOT NULL,
 restore_owner_execute boolean NOT NULL,
 PRIMARY KEY(owner_role,function_signature)
) ON COMMIT DROP;
GRANT venture_access_reader TO CURRENT_USER WITH INHERIT FALSE,SET TRUE;
GRANT venture_attempt_starter TO CURRENT_USER WITH INHERIT FALSE,SET TRUE;
GRANT venture_grader TO CURRENT_USER WITH INHERIT FALSE,SET TRUE;
GRANT venture_lab_reviewer TO CURRENT_USER WITH INHERIT FALSE,SET TRUE;
GRANT venture_lab_student TO CURRENT_USER WITH INHERIT FALSE,SET TRUE;
GRANT venture_quiz_results TO CURRENT_USER WITH INHERIT FALSE,SET TRUE;
GRANT venture_reader TO CURRENT_USER WITH INHERIT FALSE,SET TRUE;
GRANT CREATE ON SCHEMA venture_cmd TO venture_access_reader,venture_attempt_starter,
 venture_grader,venture_lab_reviewer,venture_lab_student,venture_quiz_results,
 venture_reader;
GRANT SELECT ON pg_temp.venture_student_approval_ddl TO venture_access_reader,
 venture_attempt_starter,venture_completion,venture_grader,venture_lab_reviewer,venture_lab_student,
 venture_quiz_results,venture_reader;

-- Add the core approval row-share gate at entry to every learner-facing
-- SECURITY DEFINER command that performs its own inline tenant check. Functions
-- already delegated to studio_author or an approval-gated lifecycle lock are
-- intentionally left intact. pg_get_functiondef + CREATE OR REPLACE preserves
-- each latest return type, body, owner and ACL; this migration changes only
-- volatility where a SQL/PLpgSQL body must call the volatile row-locking gate.
DO $$
DECLARE
  signature text;
  function_oid regprocedure;
  definition text;
  source text;
  language_name text;
  argument_names text[];
  argument_count integer;
  returns_set boolean;
  volatility "char";
  body_start integer;
  body_end integer;
  header text;
  body text;
  rewritten_body text;
  sql_body text;
  owner_role name;
  restore_owner_execute boolean;
  gate_count integer := 0;
  inherited_count integer := 0;
  signatures text[] := ARRAY[
    'venture_cmd.read_options(uuid,uuid,uuid,uuid)',
    'venture_cmd.submit_answer(uuid,uuid,uuid,uuid)',
    'venture_cmd.enrolled_quizzes(uuid,uuid)',
    'venture_cmd.enrolled_text_labs(uuid,uuid)',
    'venture_cmd.enrolled_text_labs_v2(uuid,uuid)',
    'venture_cmd.enrolled_lessons(uuid,uuid)',
    'venture_cmd.complete_lesson(uuid,uuid,uuid)',
    'venture_cmd.student_course_progress(uuid,uuid)',
    'venture_cmd.student_course_progress_v2(uuid,uuid)',
    'venture_cmd.student_course_progress_page(uuid,uuid,uuid,text)',
    'venture_cmd.student_course_lessons(uuid,uuid,uuid)',
    'venture_cmd.student_course_lessons_v2(uuid,uuid,uuid)',
    'venture_cmd.student_course_lesson_page(uuid,uuid,uuid,uuid,uuid)',
    'venture_cmd.student_course_lesson_search_page(uuid,uuid,uuid,uuid,uuid,text,text)',
    'venture_cmd.student_lessons_v2(uuid,uuid)',
    'venture_cmd.student_dashboard_lesson_page(uuid,uuid,uuid,uuid)',
    'venture_cmd.complete_lesson_revision(uuid,uuid,uuid,integer)',
    'venture_cmd.student_quiz_attempt_status(uuid,uuid)',
    'venture_cmd.student_quiz_attempt_status_v3(uuid,uuid)',
    'venture_cmd.start_studio_quiz(uuid,uuid,uuid)',
    'venture_cmd.start_studio_quiz_v2(uuid,uuid,uuid)',
    'venture_cmd.student_quiz_page(uuid,uuid,uuid)',
    'venture_cmd.student_quiz_grade_page(uuid,uuid,uuid,uuid)',
    'venture_cmd.student_lab_draft(uuid,uuid,uuid)',
    'venture_cmd.student_lab_starter(uuid,uuid,uuid)',
    'venture_cmd.student_lab_sample_cases(uuid,uuid,uuid)',
    'venture_cmd.student_lab_page(uuid,uuid,uuid)',
    'venture_cmd.student_lab_grade_page(uuid,uuid,uuid)',
    'venture_cmd.student_lab_correction_status(uuid,uuid,uuid)',
    'venture_cmd.student_notifications_page(uuid,uuid,timestamptz,uuid,text)',
    'venture_cmd.mark_student_notifications_read(uuid,uuid)',
    'venture_cmd.student_account_summary(uuid,uuid)',
    -- These learner operations derive org from an invitation or use a core
    -- lifecycle lock. The core migration gates their shared lock helper.
    'venture_cmd.student_lab_submission(uuid,uuid,uuid)',
    'venture_cmd.student_lab_submission_history_page(uuid,uuid,timestamptz,uuid)',
    'venture_cmd.student_course_cohorts(uuid,uuid,uuid,uuid)',
    'venture_cmd.student_cohort_timetable(uuid,uuid,uuid,uuid,uuid,integer,text)',
    'venture_cmd.student_completion_policy(uuid,uuid,uuid)',
    'venture_cmd.student_completion_policy_assignment(uuid,uuid,uuid)',
    'venture_cmd.completion_status(uuid,uuid,uuid,integer)',
    'venture_cmd.completion_record(uuid,uuid,uuid,integer)',
    'venture_cmd.completion_record_history(uuid,uuid,uuid,integer)',
    'venture_cmd.issue_completion_record(uuid,uuid,uuid,integer)',
    'venture_cmd.issue_completion_record_assigned(uuid,uuid,uuid,integer,integer)',
    'venture_cmd.accept_cohort_invitation(uuid,bytea)'
  ];
BEGIN
  IF to_regprocedure('venture_cmd.require_approved_org(uuid)') IS NULL THEN
    RAISE EXCEPTION 'core organisation approval helper is missing';
  END IF;

  FOREACH signature IN ARRAY signatures LOOP
    function_oid := to_regprocedure(signature);
    IF function_oid IS NULL THEN
      RAISE EXCEPTION 'student approval gate function is missing: %', signature;
    END IF;

    SELECT language.lanname, proc.proargnames, proc.pronargs,
           proc.provolatile, proc.prosrc, proc.proretset
      INTO language_name, argument_names, argument_count, volatility, source, returns_set
      FROM pg_proc proc
      JOIN pg_language language ON language.oid=proc.prolang
     WHERE proc.oid=function_oid;

    -- The core migration gates these functions before the tenant action runs.
    -- Do not rewrite their lifecycle ordering or duplicate their row-share lock.
    IF position('venture_cmd.lock_' IN source)>0
       OR position('venture_cmd.studio_author(' IN source)>0 THEN
      inherited_count := inherited_count + 1;
      RAISE NOTICE 'student approval inherited from core helper: %', signature;
      CONTINUE;
    END IF;

    IF position('venture_cmd.require_approved_org(' IN source)>0 THEN
      gate_count := gate_count + 1;
      RAISE NOTICE 'student approval already present: %', signature;
      CONTINUE;
    END IF;

    IF array_position(argument_names[1:argument_count], 'p_org') IS NULL THEN
      RAISE EXCEPTION 'student gate requires explicit p_org or a core lock helper: %', signature;
    END IF;

    definition := pg_get_functiondef(function_oid);
    body_start := strpos(definition, 'AS $function$');
    IF body_start=0 THEN
      RAISE EXCEPTION 'could not locate function body for %', signature;
    END IF;
    body_start := body_start + length('AS $function$');
    body_end := strpos(substring(definition FROM body_start), '$function$') + body_start - 1;
    IF body_end<body_start THEN
      RAISE EXCEPTION 'could not locate function body terminator for %', signature;
    END IF;
    header := substring(definition FROM 1 FOR body_start-1);
    body := substring(definition FROM body_start FOR body_end-body_start);

    IF language_name='plpgsql' THEN
      rewritten_body := regexp_replace(
        body,
        E'\\mBEGIN\\M',
        E'BEGIN\n  PERFORM venture_cmd.require_approved_org(p_org);',
        'i'
      );
      IF rewritten_body=body THEN
        RAISE EXCEPTION 'could not insert top-level approval guard in %', signature;
      END IF;
    ELSIF language_name='sql' THEN
      sql_body := btrim(body);
      IF right(sql_body,1)=';' THEN
        sql_body := left(sql_body,length(sql_body)-1);
      END IF;
      IF sql_body='' THEN
        RAISE EXCEPTION 'SQL function body is empty for %', signature;
      END IF;
      IF returns_set THEN
        rewritten_body :=
          E'WITH _venture_org_approval AS MATERIALIZED (\n'
          || ' SELECT venture_cmd.require_approved_org(p_org) AS allowed'
          || E'\n)\n'
          || E'SELECT _result.*\nFROM _venture_org_approval AS _approval\n'
          || E'CROSS JOIN LATERAL (\n SELECT _inner.*\n FROM (\n'
          || sql_body
          || E'\n ) AS _inner\n WHERE _approval.allowed\n) AS _result;';
      ELSE
        rewritten_body :=
          E'WITH _venture_org_approval AS MATERIALIZED (\n'
          || ' SELECT venture_cmd.require_approved_org(p_org) AS allowed'
          || E'\n)\n'
          || E'SELECT (\n SELECT _inner.*\n FROM (\n'
          || sql_body
          || E'\n ) AS _inner\n)\nFROM _venture_org_approval AS _approval\n'
          || E'WHERE _approval.allowed;';
      END IF;
    ELSE
      RAISE EXCEPTION 'unsupported language % for student approval gate: %', language_name, signature;
    END IF;

    -- SQL/PLpgSQL STABLE or IMMUTABLE functions cannot invoke a volatile
    -- row-locking helper. Make the metadata match the guarded implementation.
    IF volatility<>'v' THEN
      header := regexp_replace(
        header,
        '(^|[[:space:]])(STABLE|IMMUTABLE)([[:space:]]|$)',
        E'\\1VOLATILE\\3',
        'i'
      );
      IF header !~* '(^|[[:space:]])VOLATILE([[:space:]]|$)' THEN
        RAISE EXCEPTION 'could not make function volatile for approval guard: %', signature;
      END IF;
    END IF;

    SELECT pg_get_userbyid(proc.proowner) INTO owner_role
      FROM pg_proc proc WHERE proc.oid=function_oid;
    restore_owner_execute:=NOT has_function_privilege(owner_role,function_oid,'EXECUTE');
    INSERT INTO pg_temp.venture_student_approval_ddl(
      owner_role,function_signature,definition,restore_owner_execute
    ) VALUES(owner_role,signature,header || rewritten_body || substring(definition FROM body_end),
             restore_owner_execute);
    gate_count := gate_count + 1;
    RAISE NOTICE 'student approval gate installed: %', signature;
  END LOOP;

  IF gate_count=0 OR inherited_count=0 THEN
    RAISE EXCEPTION 'unexpected student approval gate coverage: direct %, inherited %', gate_count, inherited_count;
  END IF;
  RAISE NOTICE 'student inline approval coverage: direct %, inherited core helpers %', gate_count, inherited_count;
END $$;

-- Apply the prepared function bodies while the matching owner role is active.
SET LOCAL ROLE venture_access_reader;
DO $$ DECLARE item record; BEGIN
 FOR item IN SELECT * FROM pg_temp.venture_student_approval_ddl WHERE owner_role='venture_access_reader' LOOP
  IF item.restore_owner_execute THEN EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO %I',item.function_signature,current_user); END IF;
  EXECUTE item.definition;
  IF item.restore_owner_execute THEN EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM %I',item.function_signature,current_user); END IF;
 END LOOP;
END $$;
RESET ROLE;
SET LOCAL ROLE venture_attempt_starter;
DO $$ DECLARE item record; BEGIN
 FOR item IN SELECT * FROM pg_temp.venture_student_approval_ddl WHERE owner_role='venture_attempt_starter' LOOP
  IF item.restore_owner_execute THEN EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO %I',item.function_signature,current_user); END IF;
  EXECUTE item.definition;
  IF item.restore_owner_execute THEN EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM %I',item.function_signature,current_user); END IF;
 END LOOP;
END $$;
RESET ROLE;
SET LOCAL ROLE venture_completion;
DO $$ DECLARE item record; BEGIN
 FOR item IN SELECT * FROM pg_temp.venture_student_approval_ddl WHERE owner_role='venture_completion' LOOP
  IF item.restore_owner_execute THEN EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO %I',item.function_signature,current_user); END IF;
  EXECUTE item.definition;
  IF item.restore_owner_execute THEN EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM %I',item.function_signature,current_user); END IF;
 END LOOP;
END $$;
RESET ROLE;
SET LOCAL ROLE venture_grader;
DO $$ DECLARE item record; BEGIN
 FOR item IN SELECT * FROM pg_temp.venture_student_approval_ddl WHERE owner_role='venture_grader' LOOP
  IF item.restore_owner_execute THEN EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO %I',item.function_signature,current_user); END IF;
  EXECUTE item.definition;
  IF item.restore_owner_execute THEN EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM %I',item.function_signature,current_user); END IF;
 END LOOP;
END $$;
RESET ROLE;
SET LOCAL ROLE venture_lab_reviewer;
DO $$ DECLARE item record; BEGIN
 FOR item IN SELECT * FROM pg_temp.venture_student_approval_ddl WHERE owner_role='venture_lab_reviewer' LOOP
  IF item.restore_owner_execute THEN EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO %I',item.function_signature,current_user); END IF;
  EXECUTE item.definition;
  IF item.restore_owner_execute THEN EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM %I',item.function_signature,current_user); END IF;
 END LOOP;
END $$;
RESET ROLE;
SET LOCAL ROLE venture_lab_student;
DO $$ DECLARE item record; BEGIN
 FOR item IN SELECT * FROM pg_temp.venture_student_approval_ddl WHERE owner_role='venture_lab_student' LOOP
  IF item.restore_owner_execute THEN EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO %I',item.function_signature,current_user); END IF;
  EXECUTE item.definition;
  IF item.restore_owner_execute THEN EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM %I',item.function_signature,current_user); END IF;
 END LOOP;
END $$;
RESET ROLE;
SET LOCAL ROLE venture_quiz_results;
DO $$ DECLARE item record; BEGIN
 FOR item IN SELECT * FROM pg_temp.venture_student_approval_ddl WHERE owner_role='venture_quiz_results' LOOP
  IF item.restore_owner_execute THEN EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO %I',item.function_signature,current_user); END IF;
  EXECUTE item.definition;
  IF item.restore_owner_execute THEN EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM %I',item.function_signature,current_user); END IF;
 END LOOP;
END $$;
RESET ROLE;
SET LOCAL ROLE venture_reader;
DO $$ DECLARE item record; BEGIN
 FOR item IN SELECT * FROM pg_temp.venture_student_approval_ddl WHERE owner_role='venture_reader' LOOP
  IF item.restore_owner_execute THEN EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO %I',item.function_signature,current_user); END IF;
  EXECUTE item.definition;
  IF item.restore_owner_execute THEN EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM %I',item.function_signature,current_user); END IF;
 END LOOP;
END $$;
RESET ROLE;

DO $$
DECLARE item record; function_oid oid;
BEGIN
 FOR item IN SELECT function_signature FROM pg_temp.venture_student_approval_ddl LOOP
  function_oid:=to_regprocedure(item.function_signature);
  IF NOT EXISTS(SELECT FROM pg_proc proc WHERE proc.oid=function_oid AND proc.provolatile='v'
    AND position('venture_cmd.require_approved_org(p_org)' IN proc.prosrc)>0) THEN
   RAISE EXCEPTION 'approval guard verification failed after replacing %',item.function_signature;
  END IF;
 END LOOP;
END $$;

REVOKE CREATE ON SCHEMA venture_cmd FROM venture_access_reader,venture_attempt_starter,
 venture_grader,venture_lab_reviewer,venture_lab_student,venture_quiz_results,
 venture_reader;
GRANT venture_access_reader TO CURRENT_USER WITH INHERIT FALSE,SET FALSE;
GRANT venture_attempt_starter TO CURRENT_USER WITH INHERIT FALSE,SET FALSE;
GRANT venture_grader TO CURRENT_USER WITH INHERIT FALSE,SET FALSE;
GRANT venture_lab_reviewer TO CURRENT_USER WITH INHERIT FALSE,SET FALSE;
GRANT venture_lab_student TO CURRENT_USER WITH INHERIT FALSE,SET FALSE;
GRANT venture_quiz_results TO CURRENT_USER WITH INHERIT FALSE,SET FALSE;
GRANT venture_reader TO CURRENT_USER WITH INHERIT FALSE,SET FALSE;

COMMIT;
