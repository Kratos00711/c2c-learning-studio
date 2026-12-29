BEGIN;
SET LOCAL search_path=pg_catalog,pg_temp;
GRANT venture_enroller TO CURRENT_USER WITH INHERIT FALSE, SET TRUE;
GRANT CREATE ON SCHEMA venture_cmd TO venture_enroller;
SET LOCAL ROLE venture_enroller;

CREATE FUNCTION venture_cmd.enrollment_candidate_page(p_subject uuid,p_org uuid,p_course uuid,p_prefix text,p_status text,p_after uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid; lower_id uuid; upper_id uuid; page_result jsonb;
BEGIN
 IF p_prefix IS NULL OR p_prefix !~ '^[0-9a-f]{0,32}$' OR p_status IS NULL OR
  p_status NOT IN ('all','available','enrolled','inactive') THEN
  RAISE EXCEPTION 'invalid directory filters' USING ERRCODE='22023';
 END IF;
 SELECT p.person_id INTO actor FROM venture_data.people p
 JOIN venture_data.org_members m ON m.person_id=p.person_id
 JOIN venture_data.organizations o ON o.org_id=m.org_id
 JOIN venture_data.course_staff s ON (s.org_id,s.person_id)=(m.org_id,m.person_id)
 WHERE p.auth_subject=p_subject AND p.active AND p.eligible_until>statement_timestamp()
  AND m.org_id=p_org AND m.active AND m.can_author AND o.active AND s.course_id=p_course;
 IF actor IS NULL THEN RAISE EXCEPTION 'not permitted' USING ERRCODE='42501'; END IF;

 -- An ID prefix is a UUID range, so the membership key remains usable for search and paging.
 lower_id := rpad(p_prefix,32,'0')::uuid;
 upper_id := rpad(p_prefix,32,'f')::uuid;
 WITH bounded AS (
  SELECT m.person_id,CASE WHEN e.active IS TRUE THEN 'enrolled' WHEN e.active IS FALSE THEN 'inactive' ELSE 'available' END AS status
  FROM venture_data.org_members m JOIN venture_data.people p USING(person_id)
  LEFT JOIN venture_data.enrollments e ON (e.org_id,e.person_id,e.course_id)=(m.org_id,m.person_id,p_course)
  WHERE m.org_id=p_org AND m.active AND p.active AND p.eligible_until>statement_timestamp() AND m.person_id<>actor
   AND m.person_id BETWEEN lower_id AND upper_id AND (p_after IS NULL OR m.person_id>p_after)
   AND (p_status='all' OR (p_status='available' AND e.person_id IS NULL)
        OR (p_status='enrolled' AND e.active IS TRUE) OR (p_status='inactive' AND e.active IS FALSE))
  ORDER BY m.person_id LIMIT 26
 ), page AS (
  SELECT b.*,row_number() OVER (ORDER BY person_id) AS position FROM bounded b
 )
 SELECT jsonb_build_object(
  'members',coalesce(jsonb_agg(jsonb_build_object('studentId',person_id,'status',status) ORDER BY position)
    FILTER (WHERE position<=25),'[]'::jsonb),
  'nextAfter',CASE WHEN count(*)>25 THEN max(person_id::text) FILTER (WHERE position=25) END
 ) INTO page_result FROM page;
 RETURN page_result;
END $$;
REVOKE ALL ON FUNCTION venture_cmd.enrollment_candidate_page(uuid,uuid,uuid,text,text,uuid) FROM PUBLIC,anon,authenticated,venture_worker;
GRANT EXECUTE ON FUNCTION venture_cmd.enrollment_candidate_page(uuid,uuid,uuid,text,text,uuid) TO venture_gateway;
COMMENT ON FUNCTION venture_cmd.enrollment_candidate_page(uuid,uuid,uuid,text,text,uuid) IS 'venture synthetic enrollment directory pages 20261226200433';
RESET ROLE;
REVOKE CREATE ON SCHEMA venture_cmd FROM venture_enroller;
GRANT venture_enroller TO CURRENT_USER WITH INHERIT FALSE, SET FALSE;
COMMIT;
