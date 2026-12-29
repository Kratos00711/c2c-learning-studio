BEGIN;
SET LOCAL search_path=pg_catalog,pg_temp;

-- Version 1 remains in course_lessons. New versions are append-only.
CREATE TABLE venture_data.lesson_revision_drafts (
 org_id uuid NOT NULL, course_id uuid NOT NULL, lesson_id uuid NOT NULL,
 draft_version integer NOT NULL CHECK(draft_version>=1), base_version integer NOT NULL CHECK(base_version>=1),
 title text, content text, updated_by uuid NOT NULL REFERENCES venture_data.people(person_id),
 updated_at timestamptz NOT NULL DEFAULT clock_timestamp(), PRIMARY KEY(org_id,lesson_id),
 FOREIGN KEY(org_id,course_id,lesson_id) REFERENCES venture_data.course_lessons(org_id,course_id,lesson_id),
 CHECK((title IS NULL AND content IS NULL) OR (title IS NOT NULL AND content IS NOT NULL AND
       char_length(btrim(title)) BETWEEN 1 AND 120 AND char_length(btrim(content)) BETWEEN 1 AND 4000))
);
CREATE TABLE venture_data.lesson_published_revisions (
 org_id uuid NOT NULL, course_id uuid NOT NULL, lesson_id uuid NOT NULL,
 version integer NOT NULL CHECK(version>=2), title text NOT NULL CHECK(char_length(btrim(title)) BETWEEN 1 AND 120),
 content text NOT NULL CHECK(char_length(btrim(content)) BETWEEN 1 AND 4000),
 published_by uuid NOT NULL REFERENCES venture_data.people(person_id), published_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(org_id,lesson_id,version),
 FOREIGN KEY(org_id,course_id,lesson_id) REFERENCES venture_data.course_lessons(org_id,course_id,lesson_id)
);
CREATE TABLE venture_audit.lesson_revision_events (
 request_id uuid PRIMARY KEY, org_id uuid NOT NULL, lesson_id uuid NOT NULL, actor uuid NOT NULL REFERENCES venture_data.people(person_id),
 base_version integer NOT NULL, draft_version integer NOT NULL, published_version integer NOT NULL,
 occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 FOREIGN KEY(org_id,lesson_id,published_version) REFERENCES venture_data.lesson_published_revisions(org_id,lesson_id,version)
);
ALTER TABLE venture_data.lesson_revision_drafts ENABLE ROW LEVEL SECURITY;
ALTER TABLE venture_data.lesson_revision_drafts FORCE ROW LEVEL SECURITY;
ALTER TABLE venture_data.lesson_published_revisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE venture_data.lesson_published_revisions FORCE ROW LEVEL SECURITY;
ALTER TABLE venture_audit.lesson_revision_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE venture_audit.lesson_revision_events FORCE ROW LEVEL SECURITY;
REVOKE ALL ON venture_data.lesson_revision_drafts,venture_data.lesson_published_revisions,venture_audit.lesson_revision_events FROM PUBLIC,anon,authenticated,venture_gateway,venture_worker;
GRANT SELECT ON venture_data.course_lessons TO venture_author;
GRANT SELECT,INSERT,UPDATE ON venture_data.lesson_revision_drafts TO venture_author;
GRANT SELECT,INSERT ON venture_data.lesson_published_revisions,venture_audit.lesson_revision_events TO venture_author;
CREATE POLICY revision_author_base_read ON venture_data.course_lessons FOR SELECT TO venture_author USING(true);
CREATE POLICY revision_author_draft_read ON venture_data.lesson_revision_drafts FOR SELECT TO venture_author USING(true);
CREATE POLICY revision_author_draft_insert ON venture_data.lesson_revision_drafts FOR INSERT TO venture_author WITH CHECK(true);
CREATE POLICY revision_author_draft_update ON venture_data.lesson_revision_drafts FOR UPDATE TO venture_author USING(true) WITH CHECK(true);
CREATE POLICY revision_author_published_read ON venture_data.lesson_published_revisions FOR SELECT TO venture_author USING(true);
CREATE POLICY revision_author_published_insert ON venture_data.lesson_published_revisions FOR INSERT TO venture_author WITH CHECK(true);
CREATE POLICY revision_author_event_read ON venture_audit.lesson_revision_events FOR SELECT TO venture_author USING(true);
CREATE POLICY revision_author_event_insert ON venture_audit.lesson_revision_events FOR INSERT TO venture_author WITH CHECK(true);

GRANT venture_author TO CURRENT_USER WITH INHERIT FALSE, SET TRUE;
GRANT CREATE ON SCHEMA venture_cmd TO venture_author;
SET LOCAL ROLE venture_author;

-- Invoker-only helper: the gateway cannot call it and receives no table grants.
CREATE FUNCTION venture_cmd.lock_lesson_revision_author(p_subject uuid,p_org uuid,p_lesson uuid) RETURNS uuid
LANGUAGE plpgsql VOLATILE SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid; course uuid;
BEGIN
 actor := venture_cmd.studio_author(p_subject,p_org);
 SELECT l.course_id INTO course FROM venture_data.course_lessons l WHERE l.org_id=p_org AND l.lesson_id=p_lesson;
 IF actor IS NULL OR course IS NULL THEN RETURN NULL; END IF;
 PERFORM 1 FROM venture_data.organizations WHERE org_id=p_org FOR SHARE;
 PERFORM 1 FROM venture_data.people WHERE person_id=actor FOR SHARE;
 PERFORM 1 FROM venture_data.org_members WHERE org_id=p_org AND person_id=actor FOR SHARE;
 PERFORM 1 FROM venture_data.course_staff WHERE org_id=p_org AND course_id=course AND person_id=actor FOR SHARE;
 IF venture_cmd.studio_author(p_subject,p_org) IS DISTINCT FROM actor OR NOT EXISTS
  (SELECT FROM venture_data.course_staff s WHERE (s.org_id,s.course_id,s.person_id)=(p_org,course,actor))
 THEN RETURN NULL; END IF;
 RETURN actor;
END $$;
REVOKE ALL ON FUNCTION venture_cmd.lock_lesson_revision_author(uuid,uuid,uuid) FROM PUBLIC,anon,authenticated,venture_gateway,venture_worker;

CREATE FUNCTION venture_cmd.lesson_revision_state(p_subject uuid,p_org uuid,p_lesson uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid; head integer; base_title text; base_content text; draft record;
BEGIN
 actor := venture_cmd.lock_lesson_revision_author(p_subject,p_org,p_lesson);
 IF actor IS NULL THEN RAISE EXCEPTION 'not permitted' USING ERRCODE='42501'; END IF;
 SELECT coalesce(max(version),1) INTO head FROM venture_data.lesson_published_revisions WHERE org_id=p_org AND lesson_id=p_lesson;
 IF head=1 THEN SELECT l.title,l.content INTO base_title,base_content FROM venture_data.course_lessons l WHERE l.org_id=p_org AND l.lesson_id=p_lesson;
 ELSE SELECT r.title,r.content INTO base_title,base_content FROM venture_data.lesson_published_revisions r WHERE r.org_id=p_org AND r.lesson_id=p_lesson AND r.version=head; END IF;
 SELECT d.draft_version,d.base_version,d.title,d.content INTO draft FROM venture_data.lesson_revision_drafts d WHERE d.org_id=p_org AND d.lesson_id=p_lesson;
 RETURN jsonb_build_object('publishedVersion',head,'publishedTitle',base_title,'publishedContent',base_content,
  'draftVersion',coalesce(draft.draft_version,0),'draftBaseVersion',draft.base_version,'draftTitle',draft.title,'draftContent',draft.content);
END $$;

CREATE FUNCTION venture_cmd.save_lesson_revision_draft(p_subject uuid,p_org uuid,p_lesson uuid,p_base integer,p_expected integer,p_title text,p_content text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid; course uuid; head integer; draft record; normalized_title text; normalized_content text;
BEGIN
 IF p_base IS NULL OR p_base<1 OR p_expected IS NULL OR p_expected<0 OR p_expected>=2147483647 OR
    p_title IS NULL OR char_length(btrim(p_title)) NOT BETWEEN 1 AND 120 OR p_content IS NULL OR char_length(btrim(p_content)) NOT BETWEEN 1 AND 4000
 THEN RAISE EXCEPTION 'invalid input' USING ERRCODE='22023'; END IF;
 normalized_title := btrim(p_title); normalized_content := btrim(p_content);
 actor := venture_cmd.lock_lesson_revision_author(p_subject,p_org,p_lesson);
 IF actor IS NULL THEN RAISE EXCEPTION 'not permitted' USING ERRCODE='42501'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('venture-lesson-revision:'||p_org::text||':'||p_lesson::text,0));
 IF venture_cmd.lock_lesson_revision_author(p_subject,p_org,p_lesson) IS DISTINCT FROM actor THEN RAISE EXCEPTION 'not permitted' USING ERRCODE='42501'; END IF;
 SELECT l.course_id INTO course FROM venture_data.course_lessons l WHERE l.org_id=p_org AND l.lesson_id=p_lesson;
 SELECT coalesce(max(version),1) INTO head FROM venture_data.lesson_published_revisions WHERE org_id=p_org AND lesson_id=p_lesson;
 IF head<>p_base THEN RAISE EXCEPTION 'revision conflict' USING ERRCODE='55000'; END IF;
 SELECT d.draft_version,d.base_version,d.title,d.content INTO draft FROM venture_data.lesson_revision_drafts d WHERE d.org_id=p_org AND d.lesson_id=p_lesson FOR UPDATE;
 IF NOT FOUND THEN
  IF p_expected<>0 THEN RAISE EXCEPTION 'revision conflict' USING ERRCODE='55000'; END IF;
  INSERT INTO venture_data.lesson_revision_drafts(org_id,course_id,lesson_id,draft_version,base_version,title,content,updated_by)
   VALUES(p_org,course,p_lesson,1,head,normalized_title,normalized_content,actor);
  RETURN jsonb_build_object('draftVersion',1,'baseVersion',head,'title',normalized_title,'content',normalized_content);
 END IF;
 IF draft.draft_version=p_expected+1 AND draft.base_version=head AND draft.title=normalized_title AND draft.content=normalized_content THEN
  RETURN jsonb_build_object('draftVersion',draft.draft_version,'baseVersion',head,'title',draft.title,'content',draft.content);
 END IF;
 IF draft.draft_version<>p_expected THEN RAISE EXCEPTION 'revision conflict' USING ERRCODE='55000'; END IF;
 UPDATE venture_data.lesson_revision_drafts SET draft_version=draft_version+1,base_version=head,title=normalized_title,content=normalized_content,updated_by=actor,updated_at=clock_timestamp()
  WHERE org_id=p_org AND lesson_id=p_lesson RETURNING draft_version INTO p_expected;
 RETURN jsonb_build_object('draftVersion',p_expected,'baseVersion',head,'title',normalized_title,'content',normalized_content);
END $$;

CREATE FUNCTION venture_cmd.publish_lesson_revision(p_subject uuid,p_org uuid,p_lesson uuid,p_base integer,p_expected integer,p_request uuid) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid; course uuid; head integer; draft record; prior record; next_version integer;
BEGIN
 IF p_base IS NULL OR p_base<1 OR p_expected IS NULL OR p_expected<1 OR p_expected>=2147483647 OR p_request IS NULL
 THEN RAISE EXCEPTION 'invalid input' USING ERRCODE='22023'; END IF;
 actor := venture_cmd.lock_lesson_revision_author(p_subject,p_org,p_lesson);
 IF actor IS NULL THEN RAISE EXCEPTION 'not permitted' USING ERRCODE='42501'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('venture-lesson-request:'||p_request::text,0));
 PERFORM pg_advisory_xact_lock(hashtextextended('venture-lesson-revision:'||p_org::text||':'||p_lesson::text,0));
 IF venture_cmd.lock_lesson_revision_author(p_subject,p_org,p_lesson) IS DISTINCT FROM actor THEN RAISE EXCEPTION 'not permitted' USING ERRCODE='42501'; END IF;
 SELECT e.org_id,e.lesson_id,e.actor,e.base_version,e.draft_version,e.published_version INTO prior FROM venture_audit.lesson_revision_events e WHERE e.request_id=p_request;
 IF FOUND THEN
  IF prior.org_id IS DISTINCT FROM p_org OR prior.lesson_id IS DISTINCT FROM p_lesson OR prior.actor IS DISTINCT FROM actor OR
     prior.base_version IS DISTINCT FROM p_base OR prior.draft_version IS DISTINCT FROM p_expected
  THEN RAISE EXCEPTION 'revision conflict' USING ERRCODE='55000'; END IF;
  RETURN prior.published_version;
 END IF;
 SELECT l.course_id INTO course FROM venture_data.course_lessons l WHERE l.org_id=p_org AND l.lesson_id=p_lesson;
 SELECT coalesce(max(version),1) INTO head FROM venture_data.lesson_published_revisions WHERE org_id=p_org AND lesson_id=p_lesson;
 SELECT d.draft_version,d.base_version,d.title,d.content INTO draft FROM venture_data.lesson_revision_drafts d WHERE d.org_id=p_org AND d.lesson_id=p_lesson FOR UPDATE;
 IF NOT FOUND OR head<>p_base OR draft.base_version<>head OR draft.draft_version<>p_expected OR draft.title IS NULL OR draft.content IS NULL OR head>=2147483647
 THEN RAISE EXCEPTION 'revision conflict' USING ERRCODE='55000'; END IF;
 next_version := head+1;
 INSERT INTO venture_data.lesson_published_revisions(org_id,course_id,lesson_id,version,title,content,published_by)
  VALUES(p_org,course,p_lesson,next_version,draft.title,draft.content,actor);
 INSERT INTO venture_audit.lesson_revision_events(request_id,org_id,lesson_id,actor,base_version,draft_version,published_version)
  VALUES(p_request,p_org,p_lesson,actor,p_base,p_expected,next_version);
 UPDATE venture_data.lesson_revision_drafts SET draft_version=draft_version+1,base_version=next_version,title=NULL,content=NULL,updated_by=actor,updated_at=clock_timestamp()
  WHERE org_id=p_org AND lesson_id=p_lesson;
 RETURN next_version;
END $$;

REVOKE ALL ON FUNCTION venture_cmd.lesson_revision_state(uuid,uuid,uuid),venture_cmd.save_lesson_revision_draft(uuid,uuid,uuid,integer,integer,text,text),venture_cmd.publish_lesson_revision(uuid,uuid,uuid,integer,integer,uuid) FROM PUBLIC,anon,authenticated,venture_worker;
GRANT EXECUTE ON FUNCTION venture_cmd.lesson_revision_state(uuid,uuid,uuid),venture_cmd.save_lesson_revision_draft(uuid,uuid,uuid,integer,integer,text,text),venture_cmd.publish_lesson_revision(uuid,uuid,uuid,integer,integer,uuid) TO venture_gateway;
RESET ROLE;
COMMENT ON TABLE venture_data.lesson_revision_drafts IS 'venture synthetic lesson revision authoring 20261221101603';
REVOKE CREATE ON SCHEMA venture_cmd FROM venture_author;
GRANT venture_author TO CURRENT_USER WITH INHERIT FALSE, SET FALSE;
COMMIT;
