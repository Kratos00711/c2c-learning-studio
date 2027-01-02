BEGIN;
SET LOCAL search_path=pg_catalog,pg_temp;

-- A support-response notification carries only an opaque ticket id. Resolve
-- that id here after repeating the active student/tenant checks so a stale
-- notification cannot reveal another learner's or workspace's request.
GRANT venture_support_requester TO CURRENT_USER WITH INHERIT FALSE,SET TRUE;
GRANT USAGE,CREATE ON SCHEMA venture_cmd TO venture_support_requester;
SET LOCAL ROLE venture_support_requester;

CREATE FUNCTION venture_cmd.student_support_request_detail(
 p_subject uuid,p_org uuid,p_ticket uuid
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid; request_value jsonb;
BEGIN
 IF p_subject IS NULL OR p_org IS NULL OR p_ticket IS NULL THEN
  RAISE EXCEPTION 'invalid support request' USING ERRCODE='22023';
 END IF;
 PERFORM venture_cmd.require_approved_org(p_org);
 SELECT person_id INTO actor FROM venture_data.people
 WHERE auth_subject=p_subject AND active AND eligible_until>clock_timestamp();
 IF actor IS NULL OR NOT EXISTS(
   SELECT FROM venture_data.enrollments enrollment
   JOIN venture_data.organizations organisation USING(org_id)
   WHERE enrollment.org_id=p_org AND enrollment.person_id=actor
     AND enrollment.active AND organisation.active
 ) THEN
  RAISE EXCEPTION 'not permitted' USING ERRCODE='42501';
 END IF;
 SELECT jsonb_build_object(
   'ticketId',request.ticket_id,'category',request.category,'title',request.title,
   'details',request.details,'state',request.state,'staffResponse',request.staff_response,
   'version',request.version,
   'createdAt',to_char(request.created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
   'updatedAt',to_char(request.updated_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
 ) INTO request_value
 FROM venture_data.support_requests request
 WHERE request.ticket_id=p_ticket AND request.requester_id=actor
   AND request.org_id=p_org AND request.workspace='student';
 RETURN jsonb_build_object('request',request_value);
END $$;

REVOKE ALL ON FUNCTION venture_cmd.student_support_request_detail(uuid,uuid,uuid)
 FROM PUBLIC,anon,authenticated,venture_gateway,venture_worker;
GRANT EXECUTE ON FUNCTION venture_cmd.student_support_request_detail(uuid,uuid,uuid)
 TO venture_gateway;
COMMENT ON FUNCTION venture_cmd.student_support_request_detail(uuid,uuid,uuid)
 IS 'venture synthetic scoped student support request detail 20270114000000';

RESET ROLE;
REVOKE CREATE ON SCHEMA venture_cmd FROM venture_support_requester;
GRANT venture_support_requester TO CURRENT_USER WITH INHERIT FALSE,SET FALSE;
COMMIT;
