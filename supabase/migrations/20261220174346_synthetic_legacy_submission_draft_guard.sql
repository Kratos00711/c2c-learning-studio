BEGIN;
SET LOCAL search_path=pg_catalog,pg_temp;
GRANT venture_lab_student TO CURRENT_USER WITH INHERIT FALSE, SET TRUE;
GRANT CREATE ON SCHEMA venture_cmd TO venture_lab_student;
SET LOCAL ROLE venture_lab_student;

-- Internal helper: callers must first authenticate and hold lock_student_lab's
-- enrollment and advisory locks. The gateway cannot invoke this helper.
CREATE FUNCTION venture_cmd.finish_locked_text_lab(p_org uuid,p_course uuid,p_lab uuid,p_actor uuid,p_content text)
RETURNS uuid LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
DECLARE prior record; receipt uuid;
BEGIN
 INSERT INTO venture_data.text_lab_submissions(org_id,course_id,lab_id,person_id,content)
 VALUES(p_org,p_course,p_lab,p_actor,p_content) ON CONFLICT(org_id,lab_id,person_id) DO NOTHING RETURNING submission_id INTO receipt;
 IF receipt IS NULL THEN
  SELECT s.submission_id,s.content INTO prior FROM venture_data.text_lab_submissions s
   WHERE (s.org_id,s.lab_id,s.person_id)=(p_org,p_lab,p_actor);
  IF prior.content=p_content THEN RETURN prior.submission_id; END IF;
  RAISE EXCEPTION 'submission already final' USING ERRCODE='55000';
 END IF;
 UPDATE venture_data.lab_drafts SET content=NULL,version=version+1,updated_at=clock_timestamp()
  WHERE (org_id,lab_id,person_id)=(p_org,p_lab,p_actor) AND content IS NOT NULL;
 INSERT INTO venture_audit.text_lab_events(org_id,submission_id,actor) VALUES(p_org,receipt,p_actor);
 RETURN receipt;
END $$;
REVOKE ALL ON FUNCTION venture_cmd.finish_locked_text_lab(uuid,uuid,uuid,uuid,text) FROM PUBLIC,anon,authenticated,venture_gateway,venture_worker;
COMMENT ON FUNCTION venture_cmd.finish_locked_text_lab(uuid,uuid,uuid,uuid,text) IS 'venture synthetic legacy draft guard 20261220174346';

CREATE OR REPLACE FUNCTION venture_cmd.submit_text_lab(p_subject uuid,p_org uuid,p_lab uuid,p_content text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE v_actor uuid; v_course uuid; prior record;
BEGIN
 IF p_content IS NULL OR octet_length(p_content) NOT BETWEEN 1 AND 65536 OR btrim(p_content)=''
 THEN RAISE EXCEPTION 'invalid input' USING ERRCODE='22023'; END IF;
 SELECT locked.actor,locked.course INTO v_actor,v_course FROM venture_cmd.lock_student_lab(p_subject,p_org,p_lab) locked;
 SELECT s.submission_id,s.content INTO prior FROM venture_data.text_lab_submissions s
  WHERE (s.org_id,s.lab_id,s.person_id)=(p_org,p_lab,v_actor);
 IF FOUND THEN
  IF prior.content=p_content THEN RETURN prior.submission_id; END IF;
  RAISE EXCEPTION 'submission already final' USING ERRCODE='55000';
 END IF;
 IF EXISTS(SELECT FROM venture_data.lab_drafts d WHERE (d.org_id,d.lab_id,d.person_id)=(p_org,p_lab,v_actor) AND d.content IS NOT NULL)
 THEN RAISE EXCEPTION 'draft conflict' USING ERRCODE='55000'; END IF;
 RETURN venture_cmd.finish_locked_text_lab(p_org,v_course,p_lab,v_actor,p_content);
END $$;

CREATE OR REPLACE FUNCTION venture_cmd.submit_versioned_text_lab(p_subject uuid,p_org uuid,p_lab uuid,p_content text,p_expected integer)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE v_actor uuid; v_course uuid; current_version integer; prior record;
BEGIN
 IF p_content IS NULL OR octet_length(p_content) NOT BETWEEN 1 AND 65536 OR btrim(p_content)=''
  OR p_expected IS NULL OR p_expected<0 OR p_expected>=2147483647
 THEN RAISE EXCEPTION 'invalid input' USING ERRCODE='22023'; END IF;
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
 RETURN venture_cmd.finish_locked_text_lab(p_org,v_course,p_lab,v_actor,p_content);
END $$;

RESET ROLE;
REVOKE CREATE ON SCHEMA venture_cmd FROM venture_lab_student;
GRANT venture_lab_student TO CURRENT_USER WITH INHERIT FALSE, SET FALSE;
COMMIT;
