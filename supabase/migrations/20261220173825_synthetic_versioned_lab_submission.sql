BEGIN;
SET LOCAL search_path=pg_catalog,pg_temp;
GRANT venture_lab_student TO CURRENT_USER WITH INHERIT FALSE, SET TRUE;
GRANT CREATE ON SCHEMA venture_cmd TO venture_lab_student;
SET LOCAL ROLE venture_lab_student;
CREATE FUNCTION venture_cmd.submit_versioned_text_lab(p_subject uuid,p_org uuid,p_lab uuid,p_content text,p_expected integer)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE v_actor uuid; v_course uuid; current_version integer; prior record;
BEGIN
 IF p_content IS NULL OR octet_length(p_content) NOT BETWEEN 1 AND 65536 OR btrim(p_content)=''
  OR p_expected IS NULL OR p_expected<0 OR p_expected>=2147483647
 THEN RAISE EXCEPTION 'invalid input' USING ERRCODE='22023'; END IF;
 -- This obtains the same tenant/person/enrollment and advisory locks as saves.
 SELECT locked.actor,locked.course INTO v_actor,v_course FROM venture_cmd.lock_student_lab(p_subject,p_org,p_lab) locked;
 SELECT s.submission_id,s.content INTO prior FROM venture_data.text_lab_submissions s
  WHERE (s.org_id,s.lab_id,s.person_id)=(p_org,p_lab,v_actor);
 IF FOUND THEN
  IF prior.content=p_content THEN RETURN prior.submission_id; END IF;
  RAISE EXCEPTION 'draft conflict' USING ERRCODE='55000';
 END IF;
 SELECT d.version INTO current_version FROM venture_data.lab_drafts d
  WHERE (d.org_id,d.lab_id,d.person_id)=(p_org,p_lab,v_actor);
 IF coalesce(current_version,0)<>p_expected THEN RAISE EXCEPTION 'draft conflict' USING ERRCODE='55000'; END IF;
 RETURN venture_cmd.submit_text_lab(p_subject,p_org,p_lab,p_content);
END $$;
REVOKE ALL ON FUNCTION venture_cmd.submit_versioned_text_lab(uuid,uuid,uuid,text,integer) FROM PUBLIC,anon,authenticated,venture_worker;
GRANT EXECUTE ON FUNCTION venture_cmd.submit_versioned_text_lab(uuid,uuid,uuid,text,integer) TO venture_gateway;
COMMENT ON FUNCTION venture_cmd.submit_versioned_text_lab(uuid,uuid,uuid,text,integer) IS 'venture synthetic versioned lab submission 20261220173825';
RESET ROLE;
REVOKE CREATE ON SCHEMA venture_cmd FROM venture_lab_student;
GRANT venture_lab_student TO CURRENT_USER WITH INHERIT FALSE, SET FALSE;
COMMIT;
