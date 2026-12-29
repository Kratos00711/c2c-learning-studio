BEGIN;
SET LOCAL search_path=pg_catalog,pg_temp;

CREATE TABLE venture_data.lab_test_cases (
 org_id uuid NOT NULL, course_id uuid NOT NULL, lab_id uuid NOT NULL,
 position integer NOT NULL CHECK(position BETWEEN 1 AND 20),
 label text NOT NULL CHECK(char_length(btrim(label)) BETWEEN 1 AND 120),
 input text NOT NULL CHECK(octet_length(input)<=4096),
 expected_output text NOT NULL CHECK(octet_length(expected_output)<=4096),
 visibility text NOT NULL CHECK(visibility IN ('sample','private')),
 PRIMARY KEY(org_id,lab_id,position),
 FOREIGN KEY(org_id,course_id,lab_id) REFERENCES venture_data.text_labs(org_id,course_id,lab_id)
);
ALTER TABLE venture_data.lab_test_cases ENABLE ROW LEVEL SECURITY;
ALTER TABLE venture_data.lab_test_cases FORCE ROW LEVEL SECURITY;
REVOKE ALL ON venture_data.lab_test_cases FROM PUBLIC,anon,authenticated,venture_gateway,venture_worker;
GRANT SELECT,INSERT ON venture_data.lab_test_cases TO venture_author;
GRANT SELECT ON venture_data.lab_test_cases TO venture_lab_student;
CREATE POLICY author_lab_case_read ON venture_data.lab_test_cases FOR SELECT TO venture_author USING(true);
CREATE POLICY author_lab_case_insert ON venture_data.lab_test_cases FOR INSERT TO venture_author WITH CHECK(true);
CREATE POLICY student_lab_sample_read ON venture_data.lab_test_cases FOR SELECT TO venture_lab_student USING(visibility='sample');

GRANT venture_author,venture_lab_student TO CURRENT_USER WITH INHERIT FALSE, SET TRUE;
GRANT CREATE ON SCHEMA venture_cmd TO venture_author,venture_lab_student;
SET LOCAL ROLE venture_author;

CREATE FUNCTION venture_cmd.create_code_lab_with_cases(p_subject uuid,p_org uuid,p_course uuid,p_title text,p_instructions text,p_language text,p_starter text,p_cases jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE entry jsonb; lab uuid; idx integer := 0; total_bytes integer := 0;
BEGIN
 IF p_cases IS NULL OR jsonb_typeof(p_cases)<>'array'
 THEN RAISE EXCEPTION 'invalid input' USING ERRCODE='22023'; END IF;
 IF jsonb_array_length(p_cases) NOT BETWEEN 1 AND 20
 THEN RAISE EXCEPTION 'invalid input' USING ERRCODE='22023'; END IF;
 FOR entry IN SELECT value FROM jsonb_array_elements(p_cases) LOOP
  IF jsonb_typeof(entry)<>'object' OR NOT (entry ?& ARRAY['label','input','expected','visibility'])
  THEN RAISE EXCEPTION 'invalid input' USING ERRCODE='22023'; END IF;
  IF (SELECT count(*) FROM jsonb_object_keys(entry))<>4 OR
     jsonb_typeof(entry->'label')<>'string' OR jsonb_typeof(entry->'input')<>'string' OR
     jsonb_typeof(entry->'expected')<>'string' OR jsonb_typeof(entry->'visibility')<>'string' OR
     char_length(btrim(entry->>'label')) NOT BETWEEN 1 AND 120 OR
     octet_length(entry->>'input')>4096 OR octet_length(entry->>'expected')>4096 OR
     entry->>'visibility' NOT IN ('sample','private')
  THEN RAISE EXCEPTION 'invalid input' USING ERRCODE='22023'; END IF;
  total_bytes := total_bytes + octet_length(entry->>'input') + octet_length(entry->>'expected');
  IF total_bytes>32768 THEN RAISE EXCEPTION 'invalid input' USING ERRCODE='22023'; END IF;
 END LOOP;
 -- This call rechecks and holds organisation, member and assigned-course locks.
 lab := venture_cmd.create_code_lab(p_subject,p_org,p_course,p_title,p_instructions,p_language,p_starter);
 FOR entry IN SELECT value FROM jsonb_array_elements(p_cases) LOOP
  idx := idx+1;
  INSERT INTO venture_data.lab_test_cases(org_id,course_id,lab_id,position,label,input,expected_output,visibility)
  VALUES(p_org,p_course,lab,idx,btrim(entry->>'label'),entry->>'input',entry->>'expected',entry->>'visibility');
 END LOOP;
 RETURN lab;
END $$;

CREATE FUNCTION venture_cmd.studio_lab_test_cases(p_subject uuid,p_org uuid,p_lab uuid) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
 SELECT CASE WHEN EXISTS (
  SELECT FROM venture_data.text_labs l JOIN venture_data.course_staff a USING(org_id,course_id)
  WHERE l.org_id=p_org AND l.lab_id=p_lab AND a.person_id=venture_cmd.studio_author(p_subject,p_org)
 ) THEN (
  SELECT coalesce(jsonb_agg(jsonb_build_object('position',t.position,'label',t.label,'input',t.input,
    'expected',t.expected_output,'visibility',t.visibility) ORDER BY t.position),'[]'::jsonb)
  FROM venture_data.lab_test_cases t WHERE t.org_id=p_org AND t.lab_id=p_lab
 ) ELSE NULL END
$$;
REVOKE ALL ON FUNCTION venture_cmd.create_code_lab_with_cases(uuid,uuid,uuid,text,text,text,text,jsonb),venture_cmd.studio_lab_test_cases(uuid,uuid,uuid) FROM PUBLIC,anon,authenticated,venture_worker;
GRANT EXECUTE ON FUNCTION venture_cmd.create_code_lab_with_cases(uuid,uuid,uuid,text,text,text,text,jsonb),venture_cmd.studio_lab_test_cases(uuid,uuid,uuid) TO venture_gateway;
RESET ROLE;
SET LOCAL ROLE venture_lab_student;
CREATE FUNCTION venture_cmd.student_lab_sample_cases(p_subject uuid,p_org uuid,p_lab uuid) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
 SELECT CASE WHEN EXISTS (
  SELECT FROM venture_data.people p JOIN venture_data.enrollments e ON e.person_id=p.person_id
  JOIN venture_data.organizations o ON o.org_id=e.org_id
  JOIN venture_data.text_labs l ON (l.org_id,l.course_id)=(e.org_id,e.course_id)
  WHERE p.auth_subject=p_subject AND p.active AND p.eligible_until>clock_timestamp() AND e.active AND o.active
   AND l.org_id=p_org AND l.lab_id=p_lab
 ) THEN (
  SELECT coalesce(jsonb_agg(jsonb_build_object('label',t.label,'input',t.input,
    'expected',t.expected_output) ORDER BY t.position),'[]'::jsonb)
  FROM venture_data.lab_test_cases t WHERE t.org_id=p_org AND t.lab_id=p_lab AND t.visibility='sample'
 ) ELSE NULL END
$$;
REVOKE ALL ON FUNCTION venture_cmd.student_lab_sample_cases(uuid,uuid,uuid) FROM PUBLIC,anon,authenticated,venture_worker;
GRANT EXECUTE ON FUNCTION venture_cmd.student_lab_sample_cases(uuid,uuid,uuid) TO venture_gateway;
RESET ROLE;
COMMENT ON TABLE venture_data.lab_test_cases IS 'venture synthetic lab cases 20261221140000';
REVOKE CREATE ON SCHEMA venture_cmd FROM venture_author,venture_lab_student;
GRANT venture_author,venture_lab_student TO CURRENT_USER WITH INHERIT FALSE, SET FALSE;
COMMIT;
