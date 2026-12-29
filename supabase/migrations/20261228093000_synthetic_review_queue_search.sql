BEGIN;
SET LOCAL search_path=pg_catalog,pg_temp;
GRANT venture_lab_reviewer TO CURRENT_USER WITH INHERIT FALSE, SET TRUE;
GRANT CREATE ON SCHEMA venture_cmd TO venture_lab_reviewer;
SET LOCAL ROLE venture_lab_reviewer;
CREATE FUNCTION venture_cmd.lab_review_search_page(p_subject uuid,p_org uuid,p_course uuid,p_after uuid,p_status text,p_query text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid; after_time timestamptz; result jsonb;
BEGIN
 SELECT p.person_id INTO actor FROM venture_data.people p
 JOIN venture_data.org_members m USING(person_id) JOIN venture_data.organizations o USING(org_id)
 JOIN venture_data.course_staff s USING(org_id,person_id)
 WHERE p.auth_subject=p_subject AND p.active AND p.eligible_until>clock_timestamp()
 AND m.org_id=p_org AND m.active AND o.active AND s.course_id=p_course AND s.can_grade;
 IF actor IS NULL THEN RAISE EXCEPTION 'not permitted' USING ERRCODE='42501'; END IF;
 IF p_status IS NULL OR p_status NOT IN ('all','needs_review','awaiting_release','released') OR p_query IS NULL OR char_length(p_query)>120 THEN RAISE EXCEPTION 'invalid review filters' USING ERRCODE='22023'; END IF;
 IF p_after IS NOT NULL THEN
  SELECT submitted_at INTO after_time FROM venture_data.text_lab_submissions
   WHERE org_id=p_org AND course_id=p_course AND submission_id=p_after;
  IF after_time IS NULL THEN RAISE EXCEPTION 'invalid review cursor' USING ERRCODE='22023'; END IF;
 END IF;
 WITH candidates AS (
  SELECT sub.submission_id AS "submissionId",l.title AS "labTitle",sub.person_id AS "studentId",
   sub.content,sub.submitted_at AS "submittedAt",r.score,r.feedback,(rel.submission_id IS NOT NULL) AS released
  FROM venture_data.text_lab_submissions sub JOIN venture_data.text_labs l USING(org_id,lab_id)
  JOIN venture_data.people student ON student.person_id=sub.person_id
  JOIN venture_data.enrollments e ON (e.org_id,e.course_id,e.person_id)=(sub.org_id,sub.course_id,sub.person_id)
  LEFT JOIN venture_data.lab_reviews r ON (r.org_id,r.submission_id)=(sub.org_id,sub.submission_id)
  LEFT JOIN venture_data.lab_grade_releases rel ON (rel.org_id,rel.submission_id)=(sub.org_id,sub.submission_id)
  WHERE sub.org_id=p_org AND sub.course_id=p_course AND sub.person_id<>actor
   AND (p_status='all' OR (p_status='needs_review' AND r.submission_id IS NULL) OR (p_status='awaiting_release' AND r.submission_id IS NOT NULL AND rel.submission_id IS NULL) OR (p_status='released' AND rel.submission_id IS NOT NULL))
   AND position(lower(btrim(p_query)) in lower(l.title || ' ' || sub.person_id::text))>0
   AND student.active AND student.eligible_until>clock_timestamp() AND e.active
   AND (p_after IS NULL OR (sub.submitted_at,sub.submission_id)>(after_time,p_after))
  ORDER BY sub.submitted_at,sub.submission_id LIMIT 21
 ), page AS (
  SELECT *,row_number() OVER (ORDER BY "submittedAt","submissionId") AS position FROM candidates
 )
 SELECT jsonb_build_object(
  'submissions',coalesce(jsonb_agg(to_jsonb(page)-'position' ORDER BY position) FILTER (WHERE position<=20),'[]'::jsonb),
  'nextAfter',CASE WHEN count(*)>20 THEN (jsonb_agg("submissionId" ORDER BY position)->>19) END
 ) INTO result FROM page;
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION venture_cmd.lab_review_search_page(uuid,uuid,uuid,uuid,text,text) FROM PUBLIC,anon,authenticated,venture_worker;
GRANT EXECUTE ON FUNCTION venture_cmd.lab_review_search_page(uuid,uuid,uuid,uuid,text,text) TO venture_gateway;
COMMENT ON FUNCTION venture_cmd.lab_review_search_page(uuid,uuid,uuid,uuid,text,text) IS 'venture synthetic review queue search 20261228093000';
RESET ROLE;
REVOKE CREATE ON SCHEMA venture_cmd FROM venture_lab_reviewer;
GRANT venture_lab_reviewer TO CURRENT_USER WITH INHERIT FALSE, SET FALSE;
COMMIT;
