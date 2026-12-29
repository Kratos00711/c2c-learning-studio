BEGIN;
SET LOCAL search_path=pg_catalog,pg_temp;
CREATE TABLE venture_data.course_lessons (
 org_id uuid NOT NULL, course_id uuid NOT NULL, lesson_id uuid NOT NULL DEFAULT gen_random_uuid(),
 title text NOT NULL CHECK(char_length(btrim(title)) BETWEEN 1 AND 120),
 content text NOT NULL CHECK(char_length(btrim(content)) BETWEEN 1 AND 4000),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(org_id,lesson_id), UNIQUE(org_id,course_id,lesson_id),
 FOREIGN KEY(org_id,course_id) REFERENCES venture_data.courses
);
CREATE TABLE venture_data.lesson_progress (
 org_id uuid NOT NULL, course_id uuid NOT NULL, lesson_id uuid NOT NULL, person_id uuid NOT NULL,
 completed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(org_id,lesson_id,person_id),
 FOREIGN KEY(org_id,course_id,lesson_id) REFERENCES venture_data.course_lessons(org_id,course_id,lesson_id),
 FOREIGN KEY(org_id,course_id,person_id) REFERENCES venture_data.enrollments(org_id,course_id,person_id)
);
CREATE TABLE venture_audit.lesson_events (
 org_id uuid NOT NULL, lesson_id uuid NOT NULL, person_id uuid NOT NULL,
 occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(org_id,lesson_id,person_id),
 FOREIGN KEY(org_id,lesson_id,person_id) REFERENCES venture_data.lesson_progress
);
CREATE TABLE venture_audit.lesson_publication_events (
 org_id uuid NOT NULL, lesson_id uuid NOT NULL, actor uuid NOT NULL REFERENCES venture_data.people,
 occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(), PRIMARY KEY(org_id,lesson_id),
 FOREIGN KEY(org_id,lesson_id) REFERENCES venture_data.course_lessons
);
ALTER TABLE venture_data.course_lessons ENABLE ROW LEVEL SECURITY;
ALTER TABLE venture_data.course_lessons FORCE ROW LEVEL SECURITY;
ALTER TABLE venture_data.lesson_progress ENABLE ROW LEVEL SECURITY;
ALTER TABLE venture_data.lesson_progress FORCE ROW LEVEL SECURITY;
ALTER TABLE venture_audit.lesson_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE venture_audit.lesson_events FORCE ROW LEVEL SECURITY;
ALTER TABLE venture_audit.lesson_publication_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE venture_audit.lesson_publication_events FORCE ROW LEVEL SECURITY;
GRANT INSERT ON venture_data.course_lessons TO venture_author;
GRANT USAGE ON SCHEMA venture_audit TO venture_author;
GRANT INSERT ON venture_audit.lesson_publication_events TO venture_author;
GRANT SELECT ON venture_data.course_lessons,venture_data.lesson_progress TO venture_lab_student;
GRANT INSERT ON venture_data.lesson_progress,venture_audit.lesson_events TO venture_lab_student;
CREATE POLICY author_insert_lesson ON venture_data.course_lessons FOR INSERT TO venture_author WITH CHECK(true);
CREATE POLICY author_insert_lesson_event ON venture_audit.lesson_publication_events FOR INSERT TO venture_author WITH CHECK(true);
CREATE POLICY student_read_lessons ON venture_data.course_lessons FOR SELECT TO venture_lab_student USING(true);
CREATE POLICY student_read_progress ON venture_data.lesson_progress FOR SELECT TO venture_lab_student USING(true);
CREATE POLICY student_insert_progress ON venture_data.lesson_progress FOR INSERT TO venture_lab_student WITH CHECK(true);
CREATE POLICY student_insert_lesson_event ON venture_audit.lesson_events FOR INSERT TO venture_lab_student WITH CHECK(true);
GRANT venture_author,venture_lab_student TO CURRENT_USER WITH INHERIT FALSE, SET TRUE;
GRANT CREATE ON SCHEMA venture_cmd TO venture_author,venture_lab_student;
SET LOCAL ROLE venture_author;
CREATE FUNCTION venture_cmd.create_lesson(p_subject uuid,p_org uuid,p_course uuid,p_title text,p_content text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid := venture_cmd.studio_author(p_subject,p_org); lesson uuid := gen_random_uuid();
BEGIN
 IF actor IS NULL THEN RAISE EXCEPTION 'not permitted' USING ERRCODE='42501'; END IF;
 PERFORM 1 FROM venture_data.organizations WHERE org_id=p_org FOR SHARE;
 PERFORM 1 FROM venture_data.people WHERE person_id=actor FOR SHARE;
 PERFORM 1 FROM venture_data.org_members WHERE org_id=p_org AND person_id=actor FOR SHARE;
 PERFORM 1 FROM venture_data.course_staff WHERE org_id=p_org AND course_id=p_course AND person_id=actor FOR SHARE;
 IF venture_cmd.studio_author(p_subject,p_org) IS DISTINCT FROM actor OR NOT EXISTS
  (SELECT FROM venture_data.course_staff WHERE (org_id,course_id,person_id)=(p_org,p_course,actor))
 THEN RAISE EXCEPTION 'not permitted' USING ERRCODE='42501'; END IF;
 IF p_title IS NULL OR char_length(btrim(p_title)) NOT BETWEEN 1 AND 120 OR p_content IS NULL
 OR char_length(btrim(p_content)) NOT BETWEEN 1 AND 4000
 THEN RAISE EXCEPTION 'invalid input' USING ERRCODE='22023'; END IF;
 INSERT INTO venture_data.course_lessons(org_id,course_id,lesson_id,title,content)
 VALUES(p_org,p_course,lesson,btrim(p_title),btrim(p_content));
 INSERT INTO venture_audit.lesson_publication_events(org_id,lesson_id,actor) VALUES(p_org,lesson,actor);
 RETURN lesson;
END $$;
REVOKE ALL ON FUNCTION venture_cmd.create_lesson(uuid,uuid,uuid,text,text) FROM PUBLIC,anon,authenticated,venture_worker;
GRANT EXECUTE ON FUNCTION venture_cmd.create_lesson(uuid,uuid,uuid,text,text) TO venture_gateway;
RESET ROLE;
SET LOCAL ROLE venture_lab_student;
CREATE FUNCTION venture_cmd.enrolled_lessons(p_subject uuid,p_org uuid) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
 SELECT coalesce(jsonb_agg(to_jsonb(item)), '[]'::jsonb) FROM (
  SELECT l.lesson_id AS "lessonId",l.title,l.content,c.title AS "courseTitle",(progress.person_id IS NOT NULL) AS completed
  FROM venture_data.people p JOIN venture_data.enrollments e USING(person_id)
  JOIN venture_data.organizations o USING(org_id) JOIN venture_data.courses c USING(org_id,course_id)
  JOIN venture_data.course_lessons l USING(org_id,course_id)
  LEFT JOIN venture_data.lesson_progress progress ON (progress.org_id,progress.lesson_id,progress.person_id)=(l.org_id,l.lesson_id,p.person_id)
  WHERE p.auth_subject=p_subject AND p.active AND p.eligible_until>clock_timestamp() AND e.org_id=p_org AND e.active AND o.active
  ORDER BY c.title,l.created_at,l.lesson_id LIMIT 100
 ) item
$$;
CREATE FUNCTION venture_cmd.complete_lesson(p_subject uuid,p_org uuid,p_lesson uuid) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid; course uuid; created uuid;
BEGIN
 SELECT person_id INTO actor FROM venture_data.people WHERE auth_subject=p_subject;
 SELECT course_id INTO course FROM venture_data.course_lessons WHERE org_id=p_org AND lesson_id=p_lesson;
 IF actor IS NULL OR course IS NULL THEN RAISE EXCEPTION 'not permitted' USING ERRCODE='42501'; END IF;
 PERFORM 1 FROM venture_data.organizations WHERE org_id=p_org FOR SHARE;
 PERFORM 1 FROM venture_data.people WHERE person_id=actor FOR SHARE;
 PERFORM 1 FROM venture_data.enrollments WHERE org_id=p_org AND course_id=course AND person_id=actor FOR SHARE;
 IF NOT EXISTS (SELECT FROM venture_data.people p JOIN venture_data.enrollments e USING(person_id)
  JOIN venture_data.organizations o USING(org_id)
  WHERE p.person_id=actor AND p.auth_subject=p_subject AND p.active AND p.eligible_until>clock_timestamp()
  AND e.org_id=p_org AND e.course_id=course AND e.active AND o.active)
 THEN RAISE EXCEPTION 'not permitted' USING ERRCODE='42501'; END IF;
 INSERT INTO venture_data.lesson_progress(org_id,course_id,lesson_id,person_id) VALUES(p_org,course,p_lesson,actor)
 ON CONFLICT DO NOTHING RETURNING person_id INTO created;
 IF NOT EXISTS (SELECT FROM venture_data.people WHERE person_id=actor AND active AND eligible_until>clock_timestamp())
 THEN RAISE EXCEPTION 'not permitted' USING ERRCODE='42501'; END IF;
 IF created IS NOT NULL THEN
  INSERT INTO venture_audit.lesson_events(org_id,lesson_id,person_id) VALUES(p_org,p_lesson,actor);
 END IF;
 RETURN 'completed';
END $$;
REVOKE ALL ON FUNCTION venture_cmd.enrolled_lessons(uuid,uuid),venture_cmd.complete_lesson(uuid,uuid,uuid) FROM PUBLIC,anon,authenticated,venture_worker;
GRANT EXECUTE ON FUNCTION venture_cmd.enrolled_lessons(uuid,uuid),venture_cmd.complete_lesson(uuid,uuid,uuid) TO venture_gateway;
RESET ROLE;
REVOKE CREATE ON SCHEMA venture_cmd FROM venture_author,venture_lab_student;
GRANT venture_author,venture_lab_student TO CURRENT_USER WITH INHERIT FALSE, SET FALSE;
COMMENT ON TABLE venture_data.course_lessons IS 'venture synthetic lessons 20261217163104';
COMMIT;
