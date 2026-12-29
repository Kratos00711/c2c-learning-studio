BEGIN;
SET LOCAL search_path=pg_catalog,pg_temp;
CREATE FUNCTION venture_cmd.enrollment_candidates(p_subject uuid,p_org uuid,p_course uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid;
BEGIN
 SELECT p.person_id INTO actor FROM venture_data.people p
 JOIN venture_data.org_members m ON m.person_id=p.person_id
 JOIN venture_data.organizations o ON o.org_id=m.org_id
 JOIN venture_data.course_staff s ON (s.org_id,s.person_id)=(m.org_id,m.person_id)
 WHERE p.auth_subject=p_subject AND p.active AND p.eligible_until>clock_timestamp()
 AND m.org_id=p_org AND m.active AND m.can_author AND o.active AND s.course_id=p_course;
 IF actor IS NULL THEN RAISE EXCEPTION 'not permitted' USING ERRCODE='42501'; END IF;
 RETURN (SELECT coalesce(jsonb_agg(to_jsonb(candidate)),'[]'::jsonb) FROM (
   SELECT p.person_id AS "studentId",
     CASE WHEN e.active IS TRUE THEN 'enrolled' WHEN e.active IS FALSE THEN 'inactive' ELSE 'available' END AS status
   FROM venture_data.org_members m JOIN venture_data.people p USING(person_id)
   LEFT JOIN venture_data.enrollments e ON (e.org_id,e.person_id,e.course_id)=(m.org_id,m.person_id,p_course)
   WHERE m.org_id=p_org AND m.active AND p.active AND p.eligible_until>clock_timestamp() AND p.person_id<>actor
   ORDER BY p.person_id LIMIT 100
 ) candidate);
END $$;
REVOKE ALL ON FUNCTION venture_cmd.enrollment_candidates(uuid,uuid,uuid) FROM PUBLIC,anon,authenticated,venture_worker;
GRANT EXECUTE ON FUNCTION venture_cmd.enrollment_candidates(uuid,uuid,uuid) TO venture_gateway;
COMMENT ON FUNCTION venture_cmd.enrollment_candidates(uuid,uuid,uuid) IS 'venture synthetic candidates 20261216203035';
GRANT venture_enroller TO CURRENT_USER WITH INHERIT FALSE, SET TRUE;
GRANT USAGE,CREATE ON SCHEMA venture_cmd TO venture_enroller;
ALTER FUNCTION venture_cmd.enrollment_candidates(uuid,uuid,uuid) OWNER TO venture_enroller;
REVOKE CREATE ON SCHEMA venture_cmd FROM venture_enroller;
GRANT venture_enroller TO CURRENT_USER WITH INHERIT FALSE, SET FALSE;
COMMIT;
