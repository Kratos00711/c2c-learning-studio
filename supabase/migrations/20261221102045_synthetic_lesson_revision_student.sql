BEGIN;
SET LOCAL search_path=pg_catalog,pg_temp;
CREATE TABLE venture_data.lesson_revision_progress (
 org_id uuid NOT NULL, course_id uuid NOT NULL, lesson_id uuid NOT NULL, version integer NOT NULL CHECK(version>=2),
 person_id uuid NOT NULL, completed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(org_id,lesson_id,version,person_id),
 FOREIGN KEY(org_id,lesson_id,version) REFERENCES venture_data.lesson_published_revisions(org_id,lesson_id,version),
 FOREIGN KEY(org_id,course_id,lesson_id) REFERENCES venture_data.course_lessons(org_id,course_id,lesson_id),
 FOREIGN KEY(org_id,course_id,person_id) REFERENCES venture_data.enrollments(org_id,course_id,person_id)
);
CREATE TABLE venture_audit.lesson_revision_progress_events (
 org_id uuid NOT NULL, lesson_id uuid NOT NULL, version integer NOT NULL, person_id uuid NOT NULL,
 occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(), PRIMARY KEY(org_id,lesson_id,version,person_id),
 FOREIGN KEY(org_id,lesson_id,version,person_id) REFERENCES venture_data.lesson_revision_progress(org_id,lesson_id,version,person_id)
);
ALTER TABLE venture_data.lesson_revision_progress ENABLE ROW LEVEL SECURITY;
ALTER TABLE venture_data.lesson_revision_progress FORCE ROW LEVEL SECURITY;
ALTER TABLE venture_audit.lesson_revision_progress_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE venture_audit.lesson_revision_progress_events FORCE ROW LEVEL SECURITY;
REVOKE ALL ON venture_data.lesson_revision_progress,venture_audit.lesson_revision_progress_events FROM PUBLIC,anon,authenticated,venture_gateway,venture_worker;
GRANT SELECT ON venture_data.lesson_published_revisions TO venture_lab_student;
GRANT SELECT,INSERT ON venture_data.lesson_revision_progress TO venture_lab_student;
GRANT INSERT ON venture_audit.lesson_revision_progress_events TO venture_lab_student;
CREATE POLICY revision_student_published_read ON venture_data.lesson_published_revisions FOR SELECT TO venture_lab_student USING(true);
CREATE POLICY revision_student_progress_read ON venture_data.lesson_revision_progress FOR SELECT TO venture_lab_student USING(true);
CREATE POLICY revision_student_progress_insert ON venture_data.lesson_revision_progress FOR INSERT TO venture_lab_student WITH CHECK(true);
CREATE POLICY revision_student_event_insert ON venture_audit.lesson_revision_progress_events FOR INSERT TO venture_lab_student WITH CHECK(true);
GRANT venture_lab_student TO CURRENT_USER WITH INHERIT FALSE, SET TRUE;
GRANT CREATE ON SCHEMA venture_cmd TO venture_lab_student;
SET LOCAL ROLE venture_lab_student;

-- Internal projection: no client can invoke this helper directly.
CREATE FUNCTION venture_cmd.visible_lesson_revisions(p_subject uuid,p_org uuid,p_course uuid)
RETURNS TABLE(v_course uuid,v_course_title text,v_lesson uuid,v_title text,v_content text,v_version integer,v_completed boolean,v_created timestamptz)
LANGUAGE sql STABLE SET search_path=pg_catalog,pg_temp AS $$
 SELECT c.course_id,c.title,l.lesson_id,coalesce(rev.title,l.title),coalesce(rev.content,l.content),coalesce(rev.version,1),
  CASE WHEN rev.version IS NULL THEN old_progress.person_id IS NOT NULL ELSE new_progress.person_id IS NOT NULL END,l.created_at
 FROM venture_data.people p JOIN venture_data.enrollments e ON e.person_id=p.person_id
 JOIN venture_data.organizations o ON o.org_id=e.org_id
 JOIN venture_data.courses c ON (c.org_id,c.course_id)=(e.org_id,e.course_id)
 JOIN venture_data.course_lessons l ON (l.org_id,l.course_id)=(c.org_id,c.course_id)
 LEFT JOIN LATERAL (SELECT r.version,r.title,r.content FROM venture_data.lesson_published_revisions r
  WHERE r.org_id=l.org_id AND r.lesson_id=l.lesson_id ORDER BY r.version DESC LIMIT 1) rev ON true
 LEFT JOIN venture_data.lesson_progress old_progress ON (old_progress.org_id,old_progress.lesson_id,old_progress.person_id)=(l.org_id,l.lesson_id,p.person_id)
 LEFT JOIN venture_data.lesson_revision_progress new_progress ON (new_progress.org_id,new_progress.lesson_id,new_progress.version,new_progress.person_id)=(l.org_id,l.lesson_id,rev.version,p.person_id)
 WHERE p.auth_subject=p_subject AND p.active AND p.eligible_until>clock_timestamp() AND e.org_id=p_org
  AND (p_course IS NULL OR e.course_id=p_course) AND e.active AND o.active
$$;
REVOKE ALL ON FUNCTION venture_cmd.visible_lesson_revisions(uuid,uuid,uuid) FROM PUBLIC,anon,authenticated,venture_gateway,venture_worker;

CREATE FUNCTION venture_cmd.student_course_lessons_v2(p_subject uuid,p_org uuid,p_course uuid) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
 SELECT coalesce(jsonb_agg(item.value ORDER BY item.v_created,item.v_lesson),'[]'::jsonb) FROM (
  SELECT v.v_created,v.v_lesson,jsonb_build_object('lessonId',v.v_lesson,'title',v.v_title,'content',v.v_content,'version',v.v_version,'completed',v.v_completed) AS value
  FROM venture_cmd.visible_lesson_revisions(p_subject,p_org,p_course) v WHERE p_course IS NOT NULL
  ORDER BY v.v_created,v.v_lesson LIMIT 100
 ) item
$$;
CREATE FUNCTION venture_cmd.student_lessons_v2(p_subject uuid,p_org uuid) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
 SELECT coalesce(jsonb_agg(item.value ORDER BY item.v_course_title,item.v_created,item.v_lesson),'[]'::jsonb) FROM (
  SELECT v.v_course_title,v.v_created,v.v_lesson,jsonb_build_object('lessonId',v.v_lesson,'courseId',v.v_course,'courseTitle',v.v_course_title,
   'title',v.v_title,'content',v.v_content,'version',v.v_version,'completed',v.v_completed) AS value
  FROM venture_cmd.visible_lesson_revisions(p_subject,p_org,NULL) v ORDER BY v.v_course_title,v.v_created,v.v_lesson LIMIT 100
 ) item
$$;
CREATE FUNCTION venture_cmd.student_course_progress_v2(p_subject uuid,p_org uuid) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
 SELECT coalesce(jsonb_agg(item.value ORDER BY item.title NULLS LAST,item.course_id),'[]'::jsonb) FROM (
  SELECT c.title,c.course_id,jsonb_build_object('courseId',c.course_id,'courseTitle',c.title,
   'lessonCount',summary.lesson_count,'completedCount',summary.completed_count) AS value
  FROM venture_data.people p JOIN venture_data.enrollments e ON e.person_id=p.person_id
  JOIN venture_data.organizations o ON o.org_id=e.org_id JOIN venture_data.courses c ON (c.org_id,c.course_id)=(e.org_id,e.course_id)
  CROSS JOIN LATERAL (SELECT count(*) AS lesson_count,count(*) FILTER(WHERE v.v_completed) AS completed_count
   FROM venture_cmd.visible_lesson_revisions(p_subject,p_org,c.course_id) v) summary
  WHERE p.auth_subject=p_subject AND p.active AND p.eligible_until>clock_timestamp() AND e.org_id=p_org AND e.active AND o.active
  ORDER BY c.title NULLS LAST,c.course_id LIMIT 100
 ) item
$$;

CREATE FUNCTION venture_cmd.complete_lesson_revision(p_subject uuid,p_org uuid,p_lesson uuid,p_expected integer) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid; course uuid; head integer; created uuid;
BEGIN
 IF p_expected IS NULL OR p_expected<1 THEN RAISE EXCEPTION 'invalid input' USING ERRCODE='22023'; END IF;
 SELECT person_id INTO actor FROM venture_data.people WHERE auth_subject=p_subject;
 SELECT course_id INTO course FROM venture_data.course_lessons WHERE org_id=p_org AND lesson_id=p_lesson;
 IF actor IS NULL OR course IS NULL THEN RAISE EXCEPTION 'not permitted' USING ERRCODE='42501'; END IF;
 PERFORM 1 FROM venture_data.organizations WHERE org_id=p_org FOR SHARE;
 PERFORM 1 FROM venture_data.people WHERE person_id=actor FOR SHARE;
 PERFORM 1 FROM venture_data.enrollments WHERE org_id=p_org AND course_id=course AND person_id=actor FOR SHARE;
 PERFORM pg_advisory_xact_lock(hashtextextended('venture-lesson-revision:'||p_org::text||':'||p_lesson::text,0));
 IF NOT EXISTS (SELECT FROM venture_data.people p JOIN venture_data.enrollments e USING(person_id)
  JOIN venture_data.organizations o USING(org_id)
  WHERE p.person_id=actor AND p.auth_subject=p_subject AND p.active AND p.eligible_until>clock_timestamp()
   AND e.org_id=p_org AND e.course_id=course AND e.active AND o.active)
 THEN RAISE EXCEPTION 'not permitted' USING ERRCODE='42501'; END IF;
 SELECT coalesce(max(version),1) INTO head FROM venture_data.lesson_published_revisions WHERE org_id=p_org AND lesson_id=p_lesson;
 IF head<>p_expected THEN RAISE EXCEPTION 'revision conflict' USING ERRCODE='55000'; END IF;
 IF head=1 THEN
  INSERT INTO venture_data.lesson_progress(org_id,course_id,lesson_id,person_id) VALUES(p_org,course,p_lesson,actor)
   ON CONFLICT DO NOTHING RETURNING person_id INTO created;
  IF created IS NOT NULL THEN INSERT INTO venture_audit.lesson_events(org_id,lesson_id,person_id) VALUES(p_org,p_lesson,actor); END IF;
 ELSE
  INSERT INTO venture_data.lesson_revision_progress(org_id,course_id,lesson_id,version,person_id) VALUES(p_org,course,p_lesson,head,actor)
   ON CONFLICT DO NOTHING RETURNING person_id INTO created;
  IF created IS NOT NULL THEN INSERT INTO venture_audit.lesson_revision_progress_events(org_id,lesson_id,version,person_id) VALUES(p_org,p_lesson,head,actor); END IF;
 END IF;
 RETURN 'completed';
END $$;
REVOKE ALL ON FUNCTION venture_cmd.student_course_lessons_v2(uuid,uuid,uuid),venture_cmd.student_lessons_v2(uuid,uuid),venture_cmd.student_course_progress_v2(uuid,uuid),venture_cmd.complete_lesson_revision(uuid,uuid,uuid,integer) FROM PUBLIC,anon,authenticated,venture_worker;
GRANT EXECUTE ON FUNCTION venture_cmd.student_course_lessons_v2(uuid,uuid,uuid),venture_cmd.student_lessons_v2(uuid,uuid),venture_cmd.student_course_progress_v2(uuid,uuid),venture_cmd.complete_lesson_revision(uuid,uuid,uuid,integer) TO venture_gateway;
RESET ROLE;
COMMENT ON TABLE venture_data.lesson_revision_progress IS 'venture synthetic lesson revision student 20261221102045';
REVOKE CREATE ON SCHEMA venture_cmd FROM venture_lab_student;
GRANT venture_lab_student TO CURRENT_USER WITH INHERIT FALSE, SET FALSE;
COMMIT;
