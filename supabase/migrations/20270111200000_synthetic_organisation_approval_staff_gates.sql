BEGIN;
SET LOCAL search_path=pg_catalog,pg_temp;

CREATE TEMP TABLE venture_staff_approval_ddl(
 owner_role name NOT NULL,
 function_signature text NOT NULL,
 definition text NOT NULL,
 restore_owner_execute boolean NOT NULL,
 PRIMARY KEY(owner_role,function_signature)
) ON COMMIT DROP;
GRANT venture_author TO CURRENT_USER WITH INHERIT FALSE,SET TRUE;
GRANT venture_enroller TO CURRENT_USER WITH INHERIT FALSE,SET TRUE;
GRANT venture_lab_reviewer TO CURRENT_USER WITH INHERIT FALSE,SET TRUE;
GRANT venture_lab_student TO CURRENT_USER WITH INHERIT FALSE,SET TRUE;
GRANT venture_quiz_results TO CURRENT_USER WITH INHERIT FALSE,SET TRUE;
GRANT venture_support_requester TO CURRENT_USER WITH INHERIT FALSE,SET TRUE;
GRANT CREATE ON SCHEMA venture_cmd TO venture_author,venture_enroller,
 venture_lab_reviewer,venture_lab_student,venture_quiz_results,
 venture_support_requester;
GRANT SELECT ON pg_temp.venture_staff_approval_ddl TO venture_author,
 venture_enroller,venture_lab_reviewer,venture_lab_student,
 venture_quiz_results,venture_support_requester;

-- These tenant commands do not pass through studio_author or a lifecycle
-- helper, so install the same row-locking organisation guard at their entry.
-- pg_get_functiondef preserves the final function body, owner, grants, and
-- comments while the explicit signature allowlist keeps the patch auditable.
DO $$
DECLARE
 signature text;
 function_oid oid;
 language_name name;
 function_volatility "char";
 argument_names text[];
 organisation_arg integer;
 definition text;
 body text;
 guarded text;
 body_start integer;
 body_end integer;
 begin_pos integer;
 owner_role name;
 restore_owner_execute boolean;
 signatures text[] := ARRAY[
  'venture_cmd.enroll_student(uuid,uuid,uuid,uuid)',
  'venture_cmd.enrollment_candidates(uuid,uuid,uuid)',
  'venture_cmd.enrollment_candidate_page(uuid,uuid,uuid,text,text,uuid)',
  'venture_cmd.lab_review_queue(uuid,uuid,uuid)',
  'venture_cmd.review_text_lab(uuid,uuid,uuid,integer,text)',
  'venture_cmd.release_lab_grade(uuid,uuid,uuid)',
  'venture_cmd.released_lab_grades(uuid,uuid)',
  'venture_cmd.propose_lab_correction(uuid,uuid,uuid,uuid,integer,text,text)',
  'venture_cmd.approve_lab_correction(uuid,uuid,uuid,uuid)',
  'venture_cmd.lab_correction_queue(uuid,uuid,uuid)',
  'venture_cmd.reject_lab_correction(uuid,uuid,uuid,uuid,text)',
  'venture_cmd.create_code_lab_with_cases(uuid,uuid,uuid,text,text,text,text,jsonb)',
  'venture_cmd.lab_review_page(uuid,uuid,uuid,uuid)',
  'venture_cmd.lab_review_search_page(uuid,uuid,uuid,uuid,text,text)',
  'venture_cmd.lab_review_search_page_v2(uuid,uuid,uuid,uuid,text,text)',
  'venture_cmd.lab_correction_page(uuid,uuid,uuid,timestamptz,uuid)',
  'venture_cmd.review_text_lab_with_rubric(uuid,uuid,uuid,jsonb,text)',
  'venture_cmd.quiz_grade_review_page(uuid,uuid,uuid,uuid)',
  'venture_cmd.release_quiz_grade(uuid,uuid,uuid)',
  'venture_cmd.studio_quiz_catalog_v2(uuid,uuid,uuid)',
  'venture_cmd.studio_lab_catalog_v2(uuid,uuid,uuid)',
  'venture_cmd.create_support_request(uuid,uuid,text,uuid,text,text,text)',
  'venture_cmd.support_request_page(uuid,uuid,text,timestamptz,uuid)'
 ];
BEGIN
 FOREACH signature IN ARRAY signatures LOOP
  function_oid := signature::regprocedure;
  SELECT language.lanname,procedure.proargnames,procedure.provolatile
    INTO language_name,argument_names,function_volatility
  FROM pg_proc procedure
  JOIN pg_language language ON language.oid=procedure.prolang
  WHERE procedure.oid=function_oid;

  organisation_arg := array_position(argument_names,'p_org');
  IF organisation_arg IS NULL THEN
   RAISE EXCEPTION 'organisation argument p_org not found in %',signature;
  END IF;

  definition := pg_get_functiondef(function_oid);
  IF function_volatility<>'v' THEN
   definition := regexp_replace(definition,
    '(LANGUAGE[[:space:]]+(sql|plpgsql))[[:space:]]+(STABLE|IMMUTABLE)',
    E'\\1 VOLATILE','i');
   IF definition !~* 'LANGUAGE[[:space:]]+(sql|plpgsql)[[:space:]]+VOLATILE' THEN
    RAISE EXCEPTION 'function volatility could not be made volatile for %',signature;
   END IF;
  END IF;
  body_start := strpos(definition,'AS $function$');
  IF body_start=0 THEN RAISE EXCEPTION 'function body delimiter missing in %',signature; END IF;
  body_start := body_start + length('AS $function$');
  body_end := strpos(substring(definition FROM body_start),'$function$');
  IF body_end=0 THEN RAISE EXCEPTION 'function body terminator missing in %',signature; END IF;
  body_end := body_start + body_end - 1;
  body := substring(definition FROM body_start FOR body_end-body_start);

  IF language_name='plpgsql' THEN
   begin_pos := strpos(upper(body),E'\nBEGIN');
   IF begin_pos=0 THEN RAISE EXCEPTION 'PL/pgSQL BEGIN missing in %',signature; END IF;
   begin_pos := begin_pos + length(E'\nBEGIN');
   body := substring(body FROM 1 FOR begin_pos)
       || format(E'\n PERFORM venture_cmd.require_approved_org($%s);',organisation_arg)
       || substring(body FROM begin_pos+1);
  ELSIF language_name='sql' THEN
   body := regexp_replace(body,';?[[:space:]]*$','');
   body := format(
    E'\nWITH _approval_gate AS MATERIALIZED (\n SELECT venture_cmd.require_approved_org($%s) AS allowed\n)\nSELECT _approval_result.*\nFROM (\n%s\n) AS _approval_result\nCROSS JOIN _approval_gate\nWHERE _approval_gate.allowed;\n',
    organisation_arg,body
   );
  ELSE
   RAISE EXCEPTION 'unsupported language % in %',language_name,signature;
  END IF;

  guarded := substring(definition FROM 1 FOR body_start-1)
      || body || substring(definition FROM body_end);
  IF guarded=definition THEN RAISE EXCEPTION 'approval guard not installed in %',signature; END IF;
  SELECT pg_get_userbyid(proowner) INTO owner_role FROM pg_proc WHERE oid=function_oid;
  restore_owner_execute:=NOT has_function_privilege(owner_role,function_oid,'EXECUTE');
  INSERT INTO pg_temp.venture_staff_approval_ddl(
   owner_role,function_signature,definition,restore_owner_execute
  ) VALUES(owner_role,signature,guarded,restore_owner_execute);
 END LOOP;
END $$;

SET LOCAL ROLE venture_author;
DO $$ DECLARE item record; BEGIN
 FOR item IN SELECT * FROM pg_temp.venture_staff_approval_ddl WHERE owner_role='venture_author' LOOP
  IF item.restore_owner_execute THEN EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO %I',item.function_signature,current_user); END IF;
  EXECUTE item.definition;
  IF item.restore_owner_execute THEN EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM %I',item.function_signature,current_user); END IF;
 END LOOP;
END $$;
RESET ROLE;
SET LOCAL ROLE venture_enroller;
DO $$ DECLARE item record; BEGIN
 FOR item IN SELECT * FROM pg_temp.venture_staff_approval_ddl WHERE owner_role='venture_enroller' LOOP
  IF item.restore_owner_execute THEN EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO %I',item.function_signature,current_user); END IF;
  EXECUTE item.definition;
  IF item.restore_owner_execute THEN EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM %I',item.function_signature,current_user); END IF;
 END LOOP;
END $$;
RESET ROLE;
SET LOCAL ROLE venture_lab_reviewer;
DO $$ DECLARE item record; BEGIN
 FOR item IN SELECT * FROM pg_temp.venture_staff_approval_ddl WHERE owner_role='venture_lab_reviewer' LOOP
  IF item.restore_owner_execute THEN EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO %I',item.function_signature,current_user); END IF;
  EXECUTE item.definition;
  IF item.restore_owner_execute THEN EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM %I',item.function_signature,current_user); END IF;
 END LOOP;
END $$;
RESET ROLE;
SET LOCAL ROLE venture_lab_student;
DO $$ DECLARE item record; BEGIN
 FOR item IN SELECT * FROM pg_temp.venture_staff_approval_ddl WHERE owner_role='venture_lab_student' LOOP
  IF item.restore_owner_execute THEN EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO %I',item.function_signature,current_user); END IF;
  EXECUTE item.definition;
  IF item.restore_owner_execute THEN EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM %I',item.function_signature,current_user); END IF;
 END LOOP;
END $$;
RESET ROLE;
SET LOCAL ROLE venture_quiz_results;
DO $$ DECLARE item record; BEGIN
 FOR item IN SELECT * FROM pg_temp.venture_staff_approval_ddl WHERE owner_role='venture_quiz_results' LOOP
  IF item.restore_owner_execute THEN EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO %I',item.function_signature,current_user); END IF;
  EXECUTE item.definition;
  IF item.restore_owner_execute THEN EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM %I',item.function_signature,current_user); END IF;
 END LOOP;
END $$;
RESET ROLE;
SET LOCAL ROLE venture_support_requester;
DO $$ DECLARE item record; BEGIN
 FOR item IN SELECT * FROM pg_temp.venture_staff_approval_ddl WHERE owner_role='venture_support_requester' LOOP
  IF item.restore_owner_execute THEN EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO %I',item.function_signature,current_user); END IF;
  EXECUTE item.definition;
  IF item.restore_owner_execute THEN EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM %I',item.function_signature,current_user); END IF;
 END LOOP;
END $$;
RESET ROLE;

DO $$ DECLARE item record; proc_oid oid; BEGIN
 FOR item IN SELECT function_signature FROM pg_temp.venture_staff_approval_ddl LOOP
  proc_oid:=to_regprocedure(item.function_signature);
  IF NOT EXISTS(SELECT FROM pg_proc WHERE oid=proc_oid AND provolatile='v'
    AND position('venture_cmd.require_approved_org(' IN prosrc)>0) THEN
   RAISE EXCEPTION 'approval guard verification failed after replacing %',item.function_signature;
  END IF;
 END LOOP;
END $$;

REVOKE CREATE ON SCHEMA venture_cmd FROM venture_author,venture_enroller,
 venture_lab_reviewer,venture_lab_student,venture_quiz_results,
 venture_support_requester;
GRANT venture_author TO CURRENT_USER WITH INHERIT FALSE,SET FALSE;
GRANT venture_enroller TO CURRENT_USER WITH INHERIT FALSE,SET FALSE;
GRANT venture_lab_reviewer TO CURRENT_USER WITH INHERIT FALSE,SET FALSE;
GRANT venture_lab_student TO CURRENT_USER WITH INHERIT FALSE,SET FALSE;
GRANT venture_quiz_results TO CURRENT_USER WITH INHERIT FALSE,SET FALSE;
GRANT venture_support_requester TO CURRENT_USER WITH INHERIT FALSE,SET FALSE;

COMMIT;
