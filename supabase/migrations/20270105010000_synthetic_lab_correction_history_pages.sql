BEGIN;
SET LOCAL search_path=pg_catalog,pg_temp;

GRANT venture_lab_reviewer TO CURRENT_USER WITH INHERIT FALSE,SET TRUE;
GRANT CREATE ON SCHEMA venture_cmd TO venture_lab_reviewer;
CREATE INDEX lab_corrections_submission_history_idx
 ON venture_data.lab_corrections(org_id,submission_id,created_at DESC,correction_id DESC);

SET LOCAL ROLE venture_lab_reviewer;
CREATE FUNCTION venture_cmd.lab_correction_page(
 p_subject uuid,p_org uuid,p_submission uuid,p_after_created timestamptz,p_after_correction uuid
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE result jsonb;
BEGIN
 IF (p_after_created IS NULL)<>(p_after_correction IS NULL) THEN
  RAISE EXCEPTION 'invalid correction cursor' USING ERRCODE='22023';
 END IF;
 IF venture_cmd.lab_correction_actor(p_subject,p_org,p_submission) IS NULL THEN
  RAISE EXCEPTION 'not permitted' USING ERRCODE='42501';
 END IF;
 WITH bounded AS MATERIALIZED(
  SELECT c.correction_id,c.proposed_by,c.score,c.feedback,c.reason,c.created_at,
    a.approved_at,r.rejected_at,r.reason AS rejection_reason
  FROM venture_data.lab_corrections c
  LEFT JOIN venture_data.lab_correction_approvals a
   ON (a.org_id,a.submission_id,a.correction_id)=(c.org_id,c.submission_id,c.correction_id)
  LEFT JOIN venture_data.lab_correction_rejections r
   ON (r.org_id,r.submission_id,r.correction_id)=(c.org_id,c.submission_id,c.correction_id)
  WHERE c.org_id=p_org AND c.submission_id=p_submission
   AND (p_after_created IS NULL OR (c.created_at,c.correction_id)<(p_after_created,p_after_correction))
  ORDER BY c.created_at DESC,c.correction_id DESC LIMIT 26
 ),page AS(
  SELECT *,row_number() OVER(ORDER BY created_at DESC,correction_id DESC) AS position FROM bounded
 )
 SELECT jsonb_build_object(
  'corrections',coalesce(jsonb_agg(jsonb_build_object(
    'correctionId',correction_id,'proposedBy',proposed_by,'score',score,'feedback',feedback,'reason',reason,
    'createdAt',created_at,'approvedAt',approved_at,'rejectedAt',rejected_at,'rejectionReason',rejection_reason
   ) ORDER BY position) FILTER(WHERE position<=25),'[]'::jsonb),
  'nextAfter',CASE WHEN count(*)>25 THEN (
   SELECT jsonb_build_object('createdAt',to_char(created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),'correctionId',correction_id)
   FROM page WHERE position=25
  ) ELSE NULL END
 ) INTO result FROM page;
 RETURN result;
END $$;

REVOKE ALL ON FUNCTION venture_cmd.lab_correction_page(uuid,uuid,uuid,timestamptz,uuid) FROM PUBLIC,anon,authenticated,venture_worker;
GRANT EXECUTE ON FUNCTION venture_cmd.lab_correction_page(uuid,uuid,uuid,timestamptz,uuid) TO venture_gateway;
COMMENT ON FUNCTION venture_cmd.lab_correction_page(uuid,uuid,uuid,timestamptz,uuid) IS 'venture synthetic role-scoped correction history page 20270105010000';

RESET ROLE;
REVOKE CREATE ON SCHEMA venture_cmd FROM venture_lab_reviewer;
GRANT venture_lab_reviewer TO CURRENT_USER WITH INHERIT FALSE,SET FALSE;
COMMIT;
