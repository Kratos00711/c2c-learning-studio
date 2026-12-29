BEGIN;
SET LOCAL search_path=pg_catalog,pg_temp;

-- Immutable author-provided starter data. Existing text labs have no row.
CREATE TABLE venture_data.lab_starters (
 org_id uuid NOT NULL, course_id uuid NOT NULL, lab_id uuid NOT NULL,
 language text NOT NULL CHECK(language IN ('text','javascript','python','sql')),
 starter_code text NOT NULL CHECK(octet_length(starter_code)<=65536),
 published_by uuid NOT NULL REFERENCES venture_data.people(person_id),
 PRIMARY KEY(org_id,lab_id),
 FOREIGN KEY(org_id,course_id,lab_id) REFERENCES venture_data.text_labs(org_id,course_id,lab_id)
);
ALTER TABLE venture_data.lab_starters ENABLE ROW LEVEL SECURITY;
ALTER TABLE venture_data.lab_starters FORCE ROW LEVEL SECURITY;
REVOKE ALL ON venture_data.lab_starters FROM PUBLIC,anon,authenticated,venture_gateway,venture_worker;
GRANT SELECT,INSERT ON venture_data.lab_starters TO venture_author;
GRANT SELECT ON venture_data.lab_starters TO venture_lab_student;
CREATE POLICY author_lab_starter_read ON venture_data.lab_starters FOR SELECT TO venture_author USING(true);
CREATE POLICY author_lab_starter_insert ON venture_data.lab_starters FOR INSERT TO venture_author WITH CHECK(true);
CREATE POLICY student_lab_starter_read ON venture_data.lab_starters FOR SELECT TO venture_lab_student USING(true);

GRANT venture_author,venture_lab_student TO CURRENT_USER WITH INHERIT FALSE, SET TRUE;
GRANT CREATE ON SCHEMA venture_cmd TO venture_author,venture_lab_student;
SET LOCAL ROLE venture_author;

-- The existing author command holds lifecycle locks and rechecks the actor.
-- Both rows commit atomically; published starters cannot be edited in place.
CREATE FUNCTION venture_cmd.create_code_lab(p_subject uuid,p_org uuid,p_course uuid,p_title text,p_instructions text,p_language text,p_starter text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid; lab uuid;
BEGIN
 IF p_language IS NULL OR p_language NOT IN ('text','javascript','python','sql') OR p_starter IS NULL OR octet_length(p_starter)>65536
 THEN RAISE EXCEPTION 'invalid input' USING ERRCODE='22023'; END IF;
 lab := venture_cmd.create_text_lab(p_subject,p_org,p_course,p_title,p_instructions);
 actor := venture_cmd.studio_author(p_subject,p_org);
 IF actor IS NULL THEN RAISE EXCEPTION 'not permitted' USING ERRCODE='42501'; END IF;
 INSERT INTO venture_data.lab_starters(org_id,course_id,lab_id,language,starter_code,published_by)
 VALUES(p_org,p_course,lab,p_language,p_starter,actor);
 RETURN lab;
END $$;

CREATE FUNCTION venture_cmd.studio_lab_starter(p_subject uuid,p_org uuid,p_lab uuid) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
 SELECT jsonb_build_object('language',coalesce(s.language,'text'),'starterCode',coalesce(s.starter_code,''))
 FROM venture_data.text_labs l JOIN venture_data.course_staff a USING(org_id,course_id)
 LEFT JOIN venture_data.lab_starters s USING(org_id,lab_id)
 WHERE l.org_id=p_org AND l.lab_id=p_lab AND a.person_id=venture_cmd.studio_author(p_subject,p_org)
$$;
REVOKE ALL ON FUNCTION venture_cmd.create_code_lab(uuid,uuid,uuid,text,text,text,text),venture_cmd.studio_lab_starter(uuid,uuid,uuid) FROM PUBLIC,anon,authenticated,venture_worker;
GRANT EXECUTE ON FUNCTION venture_cmd.create_code_lab(uuid,uuid,uuid,text,text,text,text),venture_cmd.studio_lab_starter(uuid,uuid,uuid) TO venture_gateway;
RESET ROLE;
SET LOCAL ROLE venture_lab_student;
CREATE FUNCTION venture_cmd.student_lab_starter(p_subject uuid,p_org uuid,p_lab uuid) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
 SELECT jsonb_build_object('language',coalesce(s.language,'text'),'starterCode',coalesce(s.starter_code,''))
 FROM venture_data.people p JOIN venture_data.enrollments e ON e.person_id=p.person_id
 JOIN venture_data.organizations o ON o.org_id=e.org_id
 JOIN venture_data.text_labs l ON (l.org_id,l.course_id)=(e.org_id,e.course_id)
 LEFT JOIN venture_data.lab_starters s ON (s.org_id,s.lab_id)=(l.org_id,l.lab_id)
 WHERE p.auth_subject=p_subject AND p.active AND p.eligible_until>clock_timestamp()
  AND e.active AND o.active AND l.org_id=p_org AND l.lab_id=p_lab
$$;
REVOKE ALL ON FUNCTION venture_cmd.student_lab_starter(uuid,uuid,uuid) FROM PUBLIC,anon,authenticated,venture_worker;
GRANT EXECUTE ON FUNCTION venture_cmd.student_lab_starter(uuid,uuid,uuid) TO venture_gateway;
RESET ROLE;
COMMENT ON TABLE venture_data.lab_starters IS 'venture synthetic lab starters 20261221130000';
REVOKE CREATE ON SCHEMA venture_cmd FROM venture_author,venture_lab_student;
GRANT venture_author,venture_lab_student TO CURRENT_USER WITH INHERIT FALSE, SET FALSE;
COMMIT;
