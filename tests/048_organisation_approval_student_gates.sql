BEGIN;
CREATE TEMP TABLE student_gate_direct_signatures(signature text PRIMARY KEY) ON COMMIT DROP;
INSERT INTO student_gate_direct_signatures(signature) VALUES
 ('venture_cmd.read_options(uuid,uuid,uuid,uuid)'),
 ('venture_cmd.submit_answer(uuid,uuid,uuid,uuid)'),
 ('venture_cmd.enrolled_quizzes(uuid,uuid)'),
 ('venture_cmd.enrolled_text_labs(uuid,uuid)'),
 ('venture_cmd.enrolled_text_labs_v2(uuid,uuid)'),
 ('venture_cmd.enrolled_lessons(uuid,uuid)'),
 ('venture_cmd.complete_lesson(uuid,uuid,uuid)'),
 ('venture_cmd.student_course_progress(uuid,uuid)'),
 ('venture_cmd.student_course_progress_v2(uuid,uuid)'),
 ('venture_cmd.student_course_progress_page(uuid,uuid,uuid,text)'),
 ('venture_cmd.student_course_lessons(uuid,uuid,uuid)'),
 ('venture_cmd.student_course_lessons_v2(uuid,uuid,uuid)'),
 ('venture_cmd.student_course_lesson_page(uuid,uuid,uuid,uuid,uuid)'),
 ('venture_cmd.student_course_lesson_search_page(uuid,uuid,uuid,uuid,uuid,text,text)'),
 ('venture_cmd.student_lessons_v2(uuid,uuid)'),
 ('venture_cmd.student_dashboard_lesson_page(uuid,uuid,uuid,uuid)'),
 ('venture_cmd.complete_lesson_revision(uuid,uuid,uuid,integer)'),
 ('venture_cmd.student_quiz_attempt_status(uuid,uuid)'),
 ('venture_cmd.student_quiz_attempt_status_v3(uuid,uuid)'),
 ('venture_cmd.start_studio_quiz(uuid,uuid,uuid)'),
 ('venture_cmd.start_studio_quiz_v2(uuid,uuid,uuid)'),
 ('venture_cmd.student_completion_policy(uuid,uuid,uuid)'),
 ('venture_cmd.student_quiz_page(uuid,uuid,uuid)'),
 ('venture_cmd.student_quiz_grade_page(uuid,uuid,uuid,uuid)'),
 ('venture_cmd.student_lab_submission(uuid,uuid,uuid)'),
 ('venture_cmd.student_lab_draft(uuid,uuid,uuid)'),
 ('venture_cmd.student_lab_starter(uuid,uuid,uuid)'),
 ('venture_cmd.student_lab_sample_cases(uuid,uuid,uuid)'),
 ('venture_cmd.student_lab_page(uuid,uuid,uuid)'),
 ('venture_cmd.student_lab_grade_page(uuid,uuid,uuid)'),
 ('venture_cmd.student_notifications_page(uuid,uuid,timestamptz,uuid,text)'),
 ('venture_cmd.mark_student_notifications_read(uuid,uuid)'),
 ('venture_cmd.student_account_summary(uuid,uuid)');

GRANT SELECT ON student_gate_direct_signatures TO venture_gateway;
SELECT plan((SELECT count(*)::integer*4+8 FROM student_gate_direct_signatures));

INSERT INTO venture_data.organizations(org_id,active,approval_state)
VALUES('48100000-0000-4000-8000-000000000001',true,'pending'),
      ('48100000-0000-4000-8000-000000000002',true,'approved');
INSERT INTO venture_data.people(person_id,auth_subject,active,eligible_until)
VALUES('48100000-0000-4000-8000-000000000098',
       '48100000-0000-4000-8000-000000000099',true,clock_timestamp()+interval '1 day');
INSERT INTO venture_data.courses(org_id,course_id,title)
VALUES('48100000-0000-4000-8000-000000000002',
       '48100000-0000-4000-8000-000000000003','Approved SQL wrapper check');
INSERT INTO venture_data.enrollments(org_id,course_id,person_id,active)
VALUES('48100000-0000-4000-8000-000000000002',
       '48100000-0000-4000-8000-000000000003',
       '48100000-0000-4000-8000-000000000098',true);
SELECT is((SELECT approval_state FROM venture_data.organizations
 WHERE org_id='48100000-0000-4000-8000-000000000001'),
 'pending','fixture organisation is pending approval');

-- Each listed function must contain the direct gate, be VOLATILE so the
-- row-share helper can run, and retain gateway-only execution privileges.
SELECT ok(proc.provolatile='v'
          AND position('venture_cmd.require_approved_org(p_org)' IN proc.prosrc)>0,
          'direct student approval guard and volatile metadata: '||signature.signature)
  FROM student_gate_direct_signatures signature
  JOIN pg_proc proc ON proc.oid=to_regprocedure(signature.signature);
SELECT ok(has_function_privilege('venture_gateway',proc.oid,'EXECUTE')
          AND NOT has_function_privilege('anon',proc.oid,'EXECUTE')
          AND NOT has_function_privilege('authenticated',proc.oid,'EXECUTE'),
          'existing restricted function grants preserved: '||signature.signature)
  FROM student_gate_direct_signatures signature
  JOIN pg_proc proc ON proc.oid=to_regprocedure(signature.signature);
SELECT ok(proc.provolatile='v'
          AND position('venture_cmd.require_approved_org(p_org)' IN proc.prosrc)>0,
          'internal student correction status remains approval-gated')
  FROM pg_proc proc
 WHERE proc.oid=to_regprocedure('venture_cmd.student_lab_correction_status(uuid,uuid,uuid)');
SELECT ok(has_function_privilege('venture_lab_student','venture_cmd.student_lab_correction_status(uuid,uuid,uuid)','EXECUTE')
          AND NOT has_function_privilege('venture_gateway','venture_cmd.student_lab_correction_status(uuid,uuid,uuid)','EXECUTE')
          AND NOT has_function_privilege('anon','venture_cmd.student_lab_correction_status(uuid,uuid,uuid)','EXECUTE'),
          'internal correction status helper keeps its existing restricted grant');
SET LOCAL ROLE venture_lab_student;
SELECT throws_ok(
 'SELECT venture_cmd.student_lab_correction_status(''48100000-0000-4000-8000-000000000099'',''48100000-0000-4000-8000-000000000001'',''48100000-0000-4000-8000-000000000099'')',
 '42501',NULL,'pending organisation denies the internal student correction-status command');
RESET ROLE;

-- Invoke every direct inline student command as the gateway, with the pending
-- organisation in its p_org argument. Gate-at-entry guarantees no fixture
-- course, quiz, lesson, attempt, submission, or notification is needed.
SET LOCAL ROLE venture_gateway;
SELECT is(venture_cmd.enrolled_quizzes(
 '48100000-0000-4000-8000-000000000099','48100000-0000-4000-8000-000000000002'),
 '[]'::jsonb,'approved SQL wrapper preserves the existing empty-list result');
WITH signatures AS (
 SELECT signature, to_regprocedure(signature) AS function_oid
 FROM student_gate_direct_signatures
), resolved AS (
 SELECT signatures.signature, namespace.nspname, proc.proname, proc.proargtypes
 FROM signatures
 JOIN pg_proc proc ON proc.oid=signatures.function_oid
 JOIN pg_namespace namespace ON namespace.oid=proc.pronamespace
), arguments AS (
 SELECT resolved.signature, resolved.nspname, resolved.proname,
        string_agg(
          CASE
            WHEN input.ordinality=1 THEN quote_literal('48100000-0000-4000-8000-000000000099')||'::uuid'
            WHEN input.ordinality=2 THEN quote_literal('48100000-0000-4000-8000-000000000001')||'::uuid'
            WHEN format_type(input.type_oid,NULL)='uuid' THEN quote_literal('48100000-0000-4000-8000-000000000099')||'::uuid'
            WHEN format_type(input.type_oid,NULL)='text' THEN quote_literal('')||'::text'
            WHEN format_type(input.type_oid,NULL)='integer' THEN '0::integer'
            WHEN format_type(input.type_oid,NULL)='boolean' THEN 'false'
            WHEN format_type(input.type_oid,NULL)='timestamp with time zone' THEN quote_literal('2000-01-01 00:00:00+00')||'::timestamptz'
            WHEN format_type(input.type_oid,NULL)='bytea' THEN 'decode('''',''hex'')'
            WHEN format_type(input.type_oid,NULL)='jsonb' THEN '''{}''::jsonb'
            ELSE NULL
          END,
          ', ' ORDER BY input.ordinality
        ) AS arguments,
        count(*) FILTER (WHERE CASE
          WHEN input.ordinality IN (1,2) THEN false
          WHEN format_type(input.type_oid,NULL) IN ('uuid','text','integer','boolean','timestamp with time zone','bytea','jsonb') THEN false
          ELSE true END)::integer AS unsupported_types
 FROM resolved
 CROSS JOIN LATERAL unnest(resolved.proargtypes::oid[]) WITH ORDINALITY AS input(type_oid,ordinality)
 GROUP BY resolved.signature,resolved.nspname,resolved.proname
)
SELECT ok(unsupported_types=0,'test arguments are mapped for '||signature)
FROM arguments;
WITH signatures AS (
 SELECT signature, to_regprocedure(signature) AS function_oid
 FROM student_gate_direct_signatures
), resolved AS (
 SELECT signatures.signature, namespace.nspname, proc.proname, proc.proargtypes
 FROM signatures
 JOIN pg_proc proc ON proc.oid=signatures.function_oid
 JOIN pg_namespace namespace ON namespace.oid=proc.pronamespace
), arguments AS (
 SELECT resolved.signature, resolved.nspname, resolved.proname,
        string_agg(
          CASE
            WHEN input.ordinality=1 THEN quote_literal('48100000-0000-4000-8000-000000000099')||'::uuid'
            WHEN input.ordinality=2 THEN quote_literal('48100000-0000-4000-8000-000000000001')||'::uuid'
            WHEN format_type(input.type_oid,NULL)='uuid' THEN quote_literal('48100000-0000-4000-8000-000000000099')||'::uuid'
            WHEN format_type(input.type_oid,NULL)='text' THEN quote_literal('')||'::text'
            WHEN format_type(input.type_oid,NULL)='integer' THEN '0::integer'
            WHEN format_type(input.type_oid,NULL)='boolean' THEN 'false'
            WHEN format_type(input.type_oid,NULL)='timestamp with time zone' THEN quote_literal('2000-01-01 00:00:00+00')||'::timestamptz'
            WHEN format_type(input.type_oid,NULL)='bytea' THEN 'decode('''',''hex'')'
            WHEN format_type(input.type_oid,NULL)='jsonb' THEN '''{}''::jsonb'
            ELSE NULL
          END,
          ', ' ORDER BY input.ordinality
        ) AS arguments
 FROM resolved
 CROSS JOIN LATERAL unnest(resolved.proargtypes::oid[]) WITH ORDINALITY AS input(type_oid,ordinality)
 GROUP BY resolved.signature,resolved.nspname,resolved.proname
)
SELECT throws_ok(
  format('SELECT %I.%I(%s)',nspname,proname,arguments),
  '42501',NULL,'pending organisation denies direct student command '||signature
)
FROM arguments;
RESET ROLE;

SELECT is((SELECT count(*)::integer FROM venture_data.attempts
           WHERE org_id='48100000-0000-4000-8000-000000000001'),0,
          'pending direct quiz calls did not create attempts');
SELECT is((SELECT count(*)::integer FROM venture_data.lesson_progress
           WHERE org_id='48100000-0000-4000-8000-000000000001'),0,
          'pending direct lesson calls did not create progress');
SELECT is((SELECT count(*)::integer FROM venture_data.text_lab_submissions
           WHERE org_id='48100000-0000-4000-8000-000000000001'),0,
          'pending direct lab calls did not create submissions');
SELECT * FROM finish();
ROLLBACK;
