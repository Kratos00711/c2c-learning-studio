BEGIN;
SET LOCAL search_path=pg_catalog,pg_temp;

-- Expose only the signed-in learner's account and enrollment status.
GRANT venture_access_reader TO CURRENT_USER WITH INHERIT FALSE,SET TRUE;
GRANT CREATE ON SCHEMA venture_cmd TO venture_access_reader;
SET LOCAL ROLE venture_access_reader;
CREATE FUNCTION venture_cmd.student_account_summary(p_subject uuid,p_org uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE
 person_active boolean;
 person_eligible_until timestamptz;
 enrolled boolean;
BEGIN
 SELECT person.active,person.eligible_until,
   EXISTS(SELECT 1 FROM venture_data.enrollments enrollment
          WHERE enrollment.org_id=organisation.org_id
            AND enrollment.person_id=person.person_id AND enrollment.active)
 INTO person_active,person_eligible_until,enrolled
 FROM venture_data.people person
 JOIN venture_data.organizations organisation ON organisation.org_id=p_org AND organisation.active
 WHERE person.auth_subject=p_subject
   AND EXISTS(SELECT 1 FROM venture_data.enrollments enrollment
              WHERE enrollment.org_id=organisation.org_id AND enrollment.person_id=person.person_id);
 IF NOT FOUND THEN
   RAISE EXCEPTION USING ERRCODE='42501', MESSAGE='account summary is not available';
 END IF;
 RETURN jsonb_build_object(
   'active',person_active,
   'eligible',person_active AND person_eligible_until>statement_timestamp(),
   'eligibleUntil',person_eligible_until,
   'activeEnrollment',enrolled
 );
END $$;
REVOKE ALL ON FUNCTION venture_cmd.student_account_summary(uuid,uuid)
 FROM PUBLIC,anon,authenticated,venture_worker,venture_access_reader;
GRANT EXECUTE ON FUNCTION venture_cmd.student_account_summary(uuid,uuid) TO venture_gateway;
COMMENT ON FUNCTION venture_cmd.student_account_summary(uuid,uuid)
 IS 'venture synthetic student own account summary 20270110000000';
RESET ROLE;
REVOKE CREATE ON SCHEMA venture_cmd FROM venture_access_reader;
GRANT venture_access_reader TO CURRENT_USER WITH INHERIT FALSE,SET FALSE;
COMMIT;
