BEGIN;
SET LOCAL search_path=pg_catalog,pg_temp;
CREATE TABLE venture_data.text_labs (
 org_id uuid NOT NULL, course_id uuid NOT NULL, lab_id uuid NOT NULL,
 title text NOT NULL CHECK(char_length(btrim(title)) BETWEEN 1 AND 120),
 instructions text NOT NULL CHECK(char_length(btrim(instructions)) BETWEEN 1 AND 2000),
 PRIMARY KEY(org_id,lab_id), UNIQUE(org_id,course_id,lab_id),
 FOREIGN KEY(org_id,course_id) REFERENCES venture_data.courses
);
CREATE TABLE venture_data.text_lab_submissions (
 org_id uuid NOT NULL, course_id uuid NOT NULL, lab_id uuid NOT NULL, person_id uuid NOT NULL,
 submission_id uuid NOT NULL DEFAULT gen_random_uuid(), content text NOT NULL CHECK(octet_length(content) BETWEEN 1 AND 65536),
 submitted_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(org_id,lab_id,person_id), UNIQUE(org_id,submission_id),
 FOREIGN KEY(org_id,course_id,lab_id) REFERENCES venture_data.text_labs(org_id,course_id,lab_id),
 FOREIGN KEY(org_id,course_id,person_id) REFERENCES venture_data.enrollments(org_id,course_id,person_id)
);
CREATE TABLE venture_audit.text_lab_events (
 org_id uuid NOT NULL, submission_id uuid NOT NULL, actor uuid NOT NULL,
 occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(org_id,submission_id),
 FOREIGN KEY(org_id,submission_id) REFERENCES venture_data.text_lab_submissions(org_id,submission_id),
 FOREIGN KEY(actor) REFERENCES venture_data.people
);
ALTER TABLE venture_data.text_labs ENABLE ROW LEVEL SECURITY;
ALTER TABLE venture_data.text_labs FORCE ROW LEVEL SECURITY;
ALTER TABLE venture_data.text_lab_submissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE venture_data.text_lab_submissions FORCE ROW LEVEL SECURITY;
ALTER TABLE venture_audit.text_lab_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE venture_audit.text_lab_events FORCE ROW LEVEL SECURITY;
CREATE ROLE venture_lab_student NOLOGIN NOINHERIT;
GRANT USAGE ON SCHEMA venture_data,venture_audit TO venture_lab_student;
GRANT SELECT ON venture_data.people,venture_data.organizations,venture_data.enrollments,venture_data.courses,venture_data.text_labs,venture_data.text_lab_submissions TO venture_lab_student;
GRANT INSERT ON venture_data.text_lab_submissions,venture_audit.text_lab_events TO venture_lab_student;
GRANT INSERT ON venture_data.text_labs TO venture_author;
CREATE POLICY author_lab_insert ON venture_data.text_labs FOR INSERT TO venture_author WITH CHECK(true);
DO $p$ DECLARE n text; BEGIN
 FOREACH n IN ARRAY ARRAY['people','organizations','enrollments','courses','text_labs','text_lab_submissions'] LOOP
  EXECUTE format('CREATE POLICY lab_student_read ON venture_data.%I FOR SELECT TO venture_lab_student USING (true)',n);
 END LOOP;
END $p$;
CREATE POLICY lab_submission_insert ON venture_data.text_lab_submissions FOR INSERT TO venture_lab_student WITH CHECK(true);
CREATE POLICY lab_audit_insert ON venture_audit.text_lab_events FOR INSERT TO venture_lab_student WITH CHECK(true);

CREATE FUNCTION venture_cmd.create_text_lab(p_subject uuid,p_org uuid,p_course uuid,p_title text,p_instructions text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid := venture_cmd.studio_author(p_subject,p_org); lab uuid := gen_random_uuid();
BEGIN
 IF actor IS NULL OR NOT EXISTS(SELECT FROM venture_data.course_staff WHERE (org_id,course_id,person_id)=(p_org,p_course,actor))
 THEN RAISE EXCEPTION 'not permitted' USING ERRCODE='42501'; END IF;
 IF p_title IS NULL OR char_length(btrim(p_title)) NOT BETWEEN 1 AND 120 OR p_instructions IS NULL
 OR char_length(btrim(p_instructions)) NOT BETWEEN 1 AND 2000
 THEN RAISE EXCEPTION 'invalid input' USING ERRCODE='22023'; END IF;
 INSERT INTO venture_data.text_labs VALUES(p_org,p_course,lab,btrim(p_title),btrim(p_instructions));
 RETURN lab;
END $$;

CREATE FUNCTION venture_cmd.enrolled_text_labs(p_subject uuid,p_org uuid) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
 SELECT coalesce(jsonb_agg(to_jsonb(lab)),'[]'::jsonb) FROM (
  SELECT l.lab_id AS "labId", l.title, l.instructions, c.title AS "courseTitle",
    (s.submission_id IS NOT NULL) AS submitted
  FROM venture_data.people p JOIN venture_data.enrollments e USING(person_id)
  JOIN venture_data.organizations o USING(org_id) JOIN venture_data.courses c USING(org_id,course_id)
  JOIN venture_data.text_labs l USING(org_id,course_id)
  LEFT JOIN venture_data.text_lab_submissions s ON (s.org_id,s.lab_id,s.person_id)=(l.org_id,l.lab_id,p.person_id)
  WHERE p.auth_subject=p_subject AND p.active AND p.eligible_until>clock_timestamp()
    AND e.org_id=p_org AND e.active AND o.active
  ORDER BY c.title,l.title,l.lab_id LIMIT 100
 ) lab
$$;

CREATE FUNCTION venture_cmd.submit_text_lab(p_subject uuid,p_org uuid,p_lab uuid,p_content text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid; course uuid; prior record; receipt uuid;
BEGIN
 IF p_content IS NULL OR octet_length(p_content) NOT BETWEEN 1 AND 65536 OR btrim(p_content)=''
 THEN RAISE EXCEPTION 'invalid input' USING ERRCODE='22023'; END IF;
 SELECT p.person_id,e.course_id INTO actor,course FROM venture_data.people p
 JOIN venture_data.enrollments e USING(person_id) JOIN venture_data.organizations o USING(org_id)
 JOIN venture_data.text_labs l USING(org_id,course_id)
 WHERE p.auth_subject=p_subject AND p.active AND p.eligible_until>clock_timestamp()
 AND e.active AND o.active AND l.org_id=p_org AND l.lab_id=p_lab;
 IF NOT FOUND THEN RAISE EXCEPTION 'not permitted' USING ERRCODE='42501'; END IF;
 INSERT INTO venture_data.text_lab_submissions(org_id,course_id,lab_id,person_id,content)
 VALUES(p_org,course,p_lab,actor,p_content) ON CONFLICT(org_id,lab_id,person_id) DO NOTHING RETURNING submission_id INTO receipt;
 IF receipt IS NULL THEN
  SELECT s.submission_id,s.content INTO prior FROM venture_data.text_lab_submissions s
  WHERE (s.org_id,s.lab_id,s.person_id)=(p_org,p_lab,actor);
  IF prior.content=p_content THEN RETURN prior.submission_id; END IF;
  RAISE EXCEPTION 'submission already final' USING ERRCODE='55000';
 END IF;
 INSERT INTO venture_audit.text_lab_events(org_id,submission_id,actor) VALUES(p_org,receipt,actor);
 RETURN receipt;
END $$;
REVOKE ALL ON FUNCTION venture_cmd.create_text_lab(uuid,uuid,uuid,text,text),
 venture_cmd.enrolled_text_labs(uuid,uuid),venture_cmd.submit_text_lab(uuid,uuid,uuid,text)
 FROM PUBLIC,anon,authenticated,venture_worker;
GRANT EXECUTE ON FUNCTION venture_cmd.create_text_lab(uuid,uuid,uuid,text,text),
 venture_cmd.enrolled_text_labs(uuid,uuid),venture_cmd.submit_text_lab(uuid,uuid,uuid,text) TO venture_gateway;
COMMENT ON TABLE venture_data.text_labs IS 'venture synthetic text labs 20261216210514';
GRANT venture_author,venture_lab_student TO CURRENT_USER WITH INHERIT FALSE, SET TRUE;
GRANT USAGE,CREATE ON SCHEMA venture_cmd TO venture_author,venture_lab_student;
ALTER FUNCTION venture_cmd.create_text_lab(uuid,uuid,uuid,text,text) OWNER TO venture_author;
ALTER FUNCTION venture_cmd.enrolled_text_labs(uuid,uuid) OWNER TO venture_lab_student;
ALTER FUNCTION venture_cmd.submit_text_lab(uuid,uuid,uuid,text) OWNER TO venture_lab_student;
REVOKE CREATE ON SCHEMA venture_cmd FROM venture_author,venture_lab_student;
GRANT venture_author,venture_lab_student TO CURRENT_USER WITH INHERIT FALSE, SET FALSE;
COMMIT;
