BEGIN;
SET LOCAL search_path=pg_catalog,pg_temp;
CREATE TABLE venture_data.lab_drafts (
 org_id uuid NOT NULL, course_id uuid NOT NULL, lab_id uuid NOT NULL, person_id uuid NOT NULL,
 content text CHECK(content IS NULL OR octet_length(content)<=65536),
 version integer NOT NULL CHECK(version>0), updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(org_id,lab_id,person_id),
 FOREIGN KEY(org_id,course_id,lab_id) REFERENCES venture_data.text_labs(org_id,course_id,lab_id),
 FOREIGN KEY(org_id,course_id,person_id) REFERENCES venture_data.enrollments(org_id,course_id,person_id)
);
ALTER TABLE venture_data.lab_drafts ENABLE ROW LEVEL SECURITY;
ALTER TABLE venture_data.lab_drafts FORCE ROW LEVEL SECURITY;
GRANT SELECT,INSERT,UPDATE ON venture_data.lab_drafts TO venture_lab_student;
CREATE POLICY student_draft_read ON venture_data.lab_drafts FOR SELECT TO venture_lab_student USING(true);
CREATE POLICY student_draft_insert ON venture_data.lab_drafts FOR INSERT TO venture_lab_student WITH CHECK(true);
CREATE POLICY student_draft_update ON venture_data.lab_drafts FOR UPDATE TO venture_lab_student USING(true) WITH CHECK(true);
GRANT venture_lab_student TO CURRENT_USER WITH INHERIT FALSE, SET TRUE;
GRANT CREATE ON SCHEMA venture_cmd TO venture_lab_student;
SET LOCAL ROLE venture_lab_student;

-- Subject comes only from the verified server gateway. Lock order and the
-- advisory key match submit_text_lab, so saves serialize with submission.
CREATE FUNCTION venture_cmd.lock_student_lab(p_subject uuid,p_org uuid,p_lab uuid)
RETURNS TABLE(actor uuid,course uuid) LANGUAGE plpgsql VOLATILE SET search_path=pg_catalog,pg_temp AS $$
DECLARE v_actor uuid; v_course uuid;
BEGIN
 SELECT p.person_id,l.course_id INTO v_actor,v_course FROM venture_data.people p
 JOIN venture_data.text_labs l ON l.org_id=p_org AND l.lab_id=p_lab WHERE p.auth_subject=p_subject;
 IF v_actor IS NULL OR v_course IS NULL THEN RAISE EXCEPTION 'not permitted' USING ERRCODE='42501'; END IF;
 PERFORM 1 FROM venture_data.organizations WHERE org_id=p_org FOR SHARE;
 PERFORM 1 FROM venture_data.people WHERE person_id=v_actor FOR SHARE;
 PERFORM 1 FROM venture_data.enrollments WHERE org_id=p_org AND course_id=v_course AND person_id=v_actor FOR SHARE;
 PERFORM pg_advisory_xact_lock(hashtextextended(p_org::text||':'||p_lab::text||':'||v_actor::text,0));
 IF NOT EXISTS (SELECT FROM venture_data.people p JOIN venture_data.enrollments e USING(person_id)
  JOIN venture_data.organizations o USING(org_id) JOIN venture_data.text_labs l USING(org_id,course_id)
  WHERE p.person_id=v_actor AND p.auth_subject=p_subject AND p.active AND p.eligible_until>clock_timestamp()
   AND e.org_id=p_org AND e.course_id=v_course AND e.active AND o.active AND l.lab_id=p_lab)
 THEN RAISE EXCEPTION 'not permitted' USING ERRCODE='42501'; END IF;
 RETURN QUERY SELECT v_actor,v_course;
END $$;
REVOKE ALL ON FUNCTION venture_cmd.lock_student_lab(uuid,uuid,uuid) FROM PUBLIC,anon,authenticated,venture_gateway,venture_worker;

CREATE FUNCTION venture_cmd.student_lab_draft(p_subject uuid,p_org uuid,p_lab uuid) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
 SELECT jsonb_build_object('version',coalesce(d.version,0),'content',d.content,'updatedAt',d.updated_at)
 FROM venture_data.people p JOIN venture_data.enrollments e ON e.person_id=p.person_id
 JOIN venture_data.organizations o ON o.org_id=e.org_id
 JOIN venture_data.text_labs l ON (l.org_id,l.course_id)=(e.org_id,e.course_id)
 LEFT JOIN venture_data.lab_drafts d ON (d.org_id,d.lab_id,d.person_id)=(l.org_id,l.lab_id,p.person_id)
 LEFT JOIN venture_data.text_lab_submissions s ON (s.org_id,s.lab_id,s.person_id)=(l.org_id,l.lab_id,p.person_id)
 WHERE p.auth_subject=p_subject AND p.active AND p.eligible_until>clock_timestamp() AND e.active AND o.active
  AND l.org_id=p_org AND l.lab_id=p_lab AND s.submission_id IS NULL
$$;

CREATE FUNCTION venture_cmd.save_lab_draft(p_subject uuid,p_org uuid,p_lab uuid,p_content text,p_expected integer)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE v_actor uuid; v_course uuid; prior venture_data.lab_drafts%ROWTYPE;
BEGIN
 IF p_content IS NULL OR octet_length(p_content)>65536 OR p_expected IS NULL OR p_expected<0 OR p_expected>=2147483647
 THEN RAISE EXCEPTION 'invalid input' USING ERRCODE='22023'; END IF;
 SELECT locked.actor,locked.course INTO v_actor,v_course FROM venture_cmd.lock_student_lab(p_subject,p_org,p_lab) locked;
 IF EXISTS(SELECT FROM venture_data.text_lab_submissions s WHERE (s.org_id,s.lab_id,s.person_id)=(p_org,p_lab,v_actor))
 THEN RAISE EXCEPTION 'draft conflict' USING ERRCODE='55000'; END IF;
 SELECT * INTO prior FROM venture_data.lab_drafts d WHERE (d.org_id,d.lab_id,d.person_id)=(p_org,p_lab,v_actor) FOR UPDATE;
 IF NOT FOUND THEN
  IF p_expected<>0 THEN RAISE EXCEPTION 'draft conflict' USING ERRCODE='55000'; END IF;
  INSERT INTO venture_data.lab_drafts(org_id,course_id,lab_id,person_id,content,version)
   VALUES(p_org,v_course,p_lab,v_actor,p_content,1) RETURNING * INTO prior;
 ELSIF prior.version=p_expected THEN
  IF prior.content IS DISTINCT FROM p_content THEN
   UPDATE venture_data.lab_drafts SET content=p_content,version=version+1,updated_at=clock_timestamp()
    WHERE (org_id,lab_id,person_id)=(p_org,p_lab,v_actor) RETURNING * INTO prior;
  END IF;
 ELSIF prior.version=p_expected+1 AND prior.content=p_content THEN
  NULL; -- Safe retry after a response was lost.
 ELSE RAISE EXCEPTION 'draft conflict' USING ERRCODE='55000';
 END IF;
 RETURN jsonb_build_object('version',prior.version,'content',prior.content,'updatedAt',prior.updated_at);
END $$;

CREATE FUNCTION venture_cmd.discard_lab_draft(p_subject uuid,p_org uuid,p_lab uuid,p_expected integer)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE v_actor uuid; v_course uuid; prior venture_data.lab_drafts%ROWTYPE;
BEGIN
 IF p_expected IS NULL OR p_expected<0 OR p_expected>=2147483647 THEN RAISE EXCEPTION 'invalid input' USING ERRCODE='22023'; END IF;
 SELECT locked.actor,locked.course INTO v_actor,v_course FROM venture_cmd.lock_student_lab(p_subject,p_org,p_lab) locked;
 IF EXISTS(SELECT FROM venture_data.text_lab_submissions s WHERE (s.org_id,s.lab_id,s.person_id)=(p_org,p_lab,v_actor))
 THEN RAISE EXCEPTION 'draft conflict' USING ERRCODE='55000'; END IF;
 SELECT * INTO prior FROM venture_data.lab_drafts d WHERE (d.org_id,d.lab_id,d.person_id)=(p_org,p_lab,v_actor) FOR UPDATE;
 IF NOT FOUND THEN
  IF p_expected<>0 THEN RAISE EXCEPTION 'draft conflict' USING ERRCODE='55000'; END IF;
  RETURN jsonb_build_object('version',0,'content',NULL,'updatedAt',NULL);
 ELSIF prior.version=p_expected THEN
  IF prior.content IS NOT NULL THEN
   UPDATE venture_data.lab_drafts SET content=NULL,version=version+1,updated_at=clock_timestamp()
    WHERE (org_id,lab_id,person_id)=(p_org,p_lab,v_actor) RETURNING * INTO prior;
  END IF;
 ELSIF prior.version=p_expected+1 AND prior.content IS NULL THEN
  NULL;
 ELSE RAISE EXCEPTION 'draft conflict' USING ERRCODE='55000';
 END IF;
 RETURN jsonb_build_object('version',prior.version,'content',prior.content,'updatedAt',prior.updated_at);
END $$;

CREATE OR REPLACE FUNCTION venture_cmd.submit_text_lab(p_subject uuid,p_org uuid,p_lab uuid,p_content text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE v_actor uuid; v_course uuid; prior record; receipt uuid;
BEGIN
 IF p_content IS NULL OR octet_length(p_content) NOT BETWEEN 1 AND 65536 OR btrim(p_content)=''
 THEN RAISE EXCEPTION 'invalid input' USING ERRCODE='22023'; END IF;
 SELECT locked.actor,locked.course INTO v_actor,v_course FROM venture_cmd.lock_student_lab(p_subject,p_org,p_lab) locked;
 INSERT INTO venture_data.text_lab_submissions(org_id,course_id,lab_id,person_id,content)
 VALUES(p_org,v_course,p_lab,v_actor,p_content) ON CONFLICT(org_id,lab_id,person_id) DO NOTHING RETURNING submission_id INTO receipt;
 IF receipt IS NULL THEN
  SELECT s.submission_id,s.content INTO prior FROM venture_data.text_lab_submissions s WHERE (s.org_id,s.lab_id,s.person_id)=(p_org,p_lab,v_actor);
  IF prior.content=p_content THEN RETURN prior.submission_id; END IF;
  RAISE EXCEPTION 'submission already final' USING ERRCODE='55000';
 END IF;
 UPDATE venture_data.lab_drafts SET content=NULL,version=version+1,updated_at=clock_timestamp()
  WHERE (org_id,lab_id,person_id)=(p_org,p_lab,v_actor) AND content IS NOT NULL;
 INSERT INTO venture_audit.text_lab_events(org_id,submission_id,actor) VALUES(p_org,receipt,v_actor);
 RETURN receipt;
END $$;

REVOKE ALL ON FUNCTION venture_cmd.student_lab_draft(uuid,uuid,uuid),venture_cmd.save_lab_draft(uuid,uuid,uuid,text,integer),
 venture_cmd.discard_lab_draft(uuid,uuid,uuid,integer) FROM PUBLIC,anon,authenticated,venture_worker;
GRANT EXECUTE ON FUNCTION venture_cmd.student_lab_draft(uuid,uuid,uuid),venture_cmd.save_lab_draft(uuid,uuid,uuid,text,integer),
 venture_cmd.discard_lab_draft(uuid,uuid,uuid,integer) TO venture_gateway;
COMMENT ON FUNCTION venture_cmd.student_lab_draft(uuid,uuid,uuid) IS 'venture synthetic lab drafts 20261220150437';
RESET ROLE;
REVOKE CREATE ON SCHEMA venture_cmd FROM venture_lab_student;
GRANT venture_lab_student TO CURRENT_USER WITH INHERIT FALSE, SET FALSE;
COMMIT;
