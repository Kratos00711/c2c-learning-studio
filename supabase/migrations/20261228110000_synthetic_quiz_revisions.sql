BEGIN;
SET LOCAL search_path=pg_catalog,pg_temp;
-- A quiz ID remains an immutable published edition. Version 1 is the original.
CREATE TABLE venture_data.quiz_revision_drafts (
 org_id uuid NOT NULL,course_id uuid NOT NULL,quiz_id uuid NOT NULL,
 draft_version int NOT NULL CHECK(draft_version>=0),base_version int NOT NULL CHECK(base_version>=1),
 title text,prompt text,options text[],correct int,
 updated_by uuid NOT NULL REFERENCES venture_data.people,updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(org_id,quiz_id),FOREIGN KEY(org_id,course_id,quiz_id) REFERENCES venture_data.quizzes(org_id,course_id,quiz_id),
 CHECK((title IS NULL AND prompt IS NULL AND options IS NULL AND correct IS NULL) OR
  (title IS NOT NULL AND prompt IS NOT NULL AND options IS NOT NULL AND correct IS NOT NULL))
);
CREATE TABLE venture_data.quiz_published_revisions (
 org_id uuid NOT NULL,course_id uuid NOT NULL,quiz_id uuid NOT NULL,version int NOT NULL CHECK(version>=2),
 edition_quiz_id uuid NOT NULL,draft_version int NOT NULL CHECK(draft_version>=1),request_id uuid NOT NULL UNIQUE,
 published_by uuid NOT NULL REFERENCES venture_data.people,published_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(org_id,quiz_id,version),UNIQUE(org_id,edition_quiz_id),
 FOREIGN KEY(org_id,course_id,quiz_id) REFERENCES venture_data.quizzes(org_id,course_id,quiz_id),
 FOREIGN KEY(org_id,course_id,edition_quiz_id) REFERENCES venture_data.quizzes(org_id,course_id,quiz_id),
 CHECK(quiz_id<>edition_quiz_id)
);
ALTER TABLE venture_data.quiz_revision_drafts ENABLE ROW LEVEL SECURITY;
ALTER TABLE venture_data.quiz_revision_drafts FORCE ROW LEVEL SECURITY;
ALTER TABLE venture_data.quiz_published_revisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE venture_data.quiz_published_revisions FORCE ROW LEVEL SECURITY;
REVOKE ALL ON venture_data.quiz_revision_drafts,venture_data.quiz_published_revisions FROM PUBLIC,anon,authenticated,venture_gateway,venture_worker;
GRANT SELECT,INSERT,UPDATE ON venture_data.quiz_revision_drafts TO venture_author;
GRANT SELECT,INSERT ON venture_data.quiz_published_revisions TO venture_author;
CREATE POLICY quiz_draft_read ON venture_data.quiz_revision_drafts FOR SELECT TO venture_author USING(true);
CREATE POLICY quiz_draft_insert ON venture_data.quiz_revision_drafts FOR INSERT TO venture_author WITH CHECK(true);
CREATE POLICY quiz_draft_update ON venture_data.quiz_revision_drafts FOR UPDATE TO venture_author USING(true) WITH CHECK(true);
CREATE POLICY quiz_revision_read ON venture_data.quiz_published_revisions FOR SELECT TO venture_author USING(true);
CREATE POLICY quiz_revision_insert ON venture_data.quiz_published_revisions FOR INSERT TO venture_author WITH CHECK(true);
GRANT SELECT(question_id) ON venture_data.studio_quizzes TO venture_author;
GRANT SELECT ON venture_data.questions,venture_data.options,venture_secret.answer_keys TO venture_author;
CREATE POLICY quiz_editor_questions ON venture_data.questions FOR SELECT TO venture_author USING(true);
CREATE POLICY quiz_editor_options ON venture_data.options FOR SELECT TO venture_author USING(true);
CREATE POLICY quiz_editor_keys ON venture_secret.answer_keys FOR SELECT TO venture_author USING(true);
GRANT SELECT(org_id,quiz_id,edition_quiz_id,version) ON venture_data.quiz_published_revisions TO venture_attempt_starter;
CREATE POLICY quiz_edition_student_metadata ON venture_data.quiz_published_revisions FOR SELECT TO venture_attempt_starter USING(true);
GRANT venture_author,venture_attempt_starter TO CURRENT_USER WITH INHERIT FALSE,SET TRUE;
GRANT CREATE ON SCHEMA venture_cmd TO venture_author,venture_attempt_starter;
SET LOCAL ROLE venture_author;

CREATE FUNCTION venture_cmd.lock_quiz_revision_author(p_subject uuid,p_org uuid,p_quiz uuid) RETURNS uuid
LANGUAGE plpgsql VOLATILE SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid; course uuid;
BEGIN
 actor:=venture_cmd.studio_author(p_subject,p_org);
 SELECT q.course_id INTO course FROM venture_data.quizzes q JOIN venture_data.studio_quizzes s USING(org_id,quiz_id)
 WHERE q.org_id=p_org AND q.quiz_id=p_quiz
 AND NOT EXISTS(SELECT FROM venture_data.quiz_published_revisions r WHERE r.org_id=p_org AND r.edition_quiz_id=p_quiz);
 IF actor IS NULL OR course IS NULL THEN RETURN NULL; END IF;
 PERFORM 1 FROM venture_data.organizations WHERE org_id=p_org FOR SHARE;
 PERFORM 1 FROM venture_data.people WHERE person_id=actor FOR SHARE;
 PERFORM 1 FROM venture_data.org_members WHERE org_id=p_org AND person_id=actor FOR SHARE;
 PERFORM 1 FROM venture_data.course_staff WHERE org_id=p_org AND course_id=course AND person_id=actor FOR SHARE;
 IF venture_cmd.studio_author(p_subject,p_org) IS DISTINCT FROM actor OR NOT EXISTS(
  SELECT FROM venture_data.course_staff WHERE (org_id,course_id,person_id)=(p_org,course,actor)) THEN RETURN NULL; END IF;
 -- Also coordinates the first draft's absence with state/history reads.
 PERFORM pg_advisory_xact_lock(hashtextextended(p_org::text||':'||p_quiz::text,628));
 RETURN actor;
END $$;

CREATE FUNCTION venture_cmd.quiz_revision_state(p_subject uuid,p_org uuid,p_quiz uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE edition uuid:=p_quiz; current_version int:=1; result jsonb; draft venture_data.quiz_revision_drafts;
BEGIN
 IF venture_cmd.lock_quiz_revision_author(p_subject,p_org,p_quiz) IS NULL THEN RAISE EXCEPTION 'not permitted' USING ERRCODE='42501'; END IF;
 -- A shared draft-row lock gives a coherent head/draft view during publication.
 SELECT * INTO draft FROM venture_data.quiz_revision_drafts WHERE org_id=p_org AND quiz_id=p_quiz FOR SHARE;
 SELECT r.edition_quiz_id,r.version INTO edition,current_version FROM venture_data.quiz_published_revisions r
 WHERE r.org_id=p_org AND r.quiz_id=p_quiz ORDER BY r.version DESC LIMIT 1;
 edition:=coalesce(edition,p_quiz); current_version:=coalesce(current_version,1);
 SELECT jsonb_build_object('title',s.title,'prompt',q.prompt,'options',o.labels,'correct',o.correct)
 INTO result FROM venture_data.studio_quizzes s JOIN venture_data.questions q USING(org_id,quiz_id,question_id)
 JOIN venture_secret.answer_keys k USING(org_id,quiz_id,question_id)
 CROSS JOIN LATERAL (SELECT array_agg(opt.label ORDER BY opt.option_id) AS labels,
  array_position(array_agg(opt.option_id ORDER BY opt.option_id),k.correct_option_id)-1 AS correct
  FROM venture_data.options opt WHERE (opt.org_id,opt.quiz_id,opt.question_id)=(q.org_id,q.quiz_id,q.question_id)) o
 WHERE s.org_id=p_org AND s.quiz_id=edition;
 RETURN jsonb_build_object('published',result,'version',current_version,'publishedQuizId',edition,
  'draftVersion',coalesce(draft.draft_version,0),'draft',CASE WHEN draft.title IS NOT NULL THEN
   jsonb_build_object('title',draft.title,'prompt',draft.prompt,'options',draft.options,'correct',draft.correct) END);
END $$;

CREATE FUNCTION venture_cmd.save_quiz_revision_draft(p_subject uuid,p_org uuid,p_quiz uuid,p_expected int,p_title text,p_prompt text,p_options text[],p_correct int) RETURNS int
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid; course uuid; draft venture_data.quiz_revision_drafts; normalized text[];
BEGIN
 actor:=venture_cmd.lock_quiz_revision_author(p_subject,p_org,p_quiz);
 IF actor IS NULL THEN RAISE EXCEPTION 'not permitted' USING ERRCODE='42501'; END IF;
 IF p_expected IS NULL OR p_expected<0 OR p_title IS NULL OR char_length(btrim(p_title)) NOT BETWEEN 1 AND 120
 OR p_prompt IS NULL OR char_length(btrim(p_prompt)) NOT BETWEEN 1 AND 500
 OR coalesce(array_ndims(p_options),0)<>1 OR array_lower(p_options,1)<>1 OR cardinality(p_options) NOT BETWEEN 2 AND 4
 OR p_correct IS NULL OR p_correct NOT BETWEEN 0 AND cardinality(p_options)-1
 OR EXISTS(SELECT FROM unnest(p_options) x WHERE x IS NULL OR char_length(btrim(x)) NOT BETWEEN 1 AND 120)
 OR (SELECT count(DISTINCT btrim(x)) FROM unnest(p_options) x)<>cardinality(p_options)
 THEN RAISE EXCEPTION 'invalid quiz draft' USING ERRCODE='22023'; END IF;
 SELECT array_agg(btrim(x) ORDER BY n) INTO normalized FROM unnest(p_options) WITH ORDINALITY a(x,n);
 SELECT course_id INTO course FROM venture_data.quizzes WHERE org_id=p_org AND quiz_id=p_quiz;
 INSERT INTO venture_data.quiz_revision_drafts(org_id,course_id,quiz_id,draft_version,base_version,updated_by)
 VALUES(p_org,course,p_quiz,0,1,actor) ON CONFLICT DO NOTHING;
 SELECT * INTO STRICT draft FROM venture_data.quiz_revision_drafts WHERE org_id=p_org AND quiz_id=p_quiz FOR UPDATE;
 IF draft.draft_version=p_expected+1 AND draft.updated_by=actor AND draft.title=btrim(p_title)
 AND draft.prompt=btrim(p_prompt) AND draft.options=normalized AND draft.correct=p_correct THEN RETURN draft.draft_version; END IF;
 IF draft.draft_version<>p_expected THEN RAISE EXCEPTION 'quiz draft changed' USING ERRCODE='55000'; END IF;
 UPDATE venture_data.quiz_revision_drafts SET title=btrim(p_title),prompt=btrim(p_prompt),options=normalized,correct=p_correct,
  draft_version=draft_version+1,updated_by=actor,updated_at=clock_timestamp() WHERE org_id=p_org AND quiz_id=p_quiz
 RETURNING draft_version INTO p_expected;
 RETURN p_expected;
END $$;

CREATE FUNCTION venture_cmd.publish_quiz_revision(p_subject uuid,p_org uuid,p_quiz uuid,p_expected int,p_request uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid; draft venture_data.quiz_revision_drafts; prior venture_data.quiz_published_revisions; edition uuid; next_version int;
BEGIN
 actor:=venture_cmd.lock_quiz_revision_author(p_subject,p_org,p_quiz);
 IF actor IS NULL THEN RAISE EXCEPTION 'not permitted' USING ERRCODE='42501'; END IF;
 IF p_expected IS NULL OR p_expected<1 OR p_request IS NULL THEN RAISE EXCEPTION 'invalid publish request' USING ERRCODE='22023'; END IF;
 SELECT * INTO draft FROM venture_data.quiz_revision_drafts WHERE org_id=p_org AND quiz_id=p_quiz FOR UPDATE;
 PERFORM pg_advisory_xact_lock(hashtextextended('quiz-publish:'||p_request::text,628));
 SELECT * INTO prior FROM venture_data.quiz_published_revisions WHERE request_id=p_request;
 IF FOUND THEN
  IF prior.org_id<>p_org OR prior.quiz_id<>p_quiz OR prior.published_by<>actor OR prior.draft_version<>p_expected THEN
   RAISE EXCEPTION 'publish request changed' USING ERRCODE='55000'; END IF;
  RETURN jsonb_build_object('quizId',prior.edition_quiz_id,'version',prior.version);
 END IF;
 IF draft.quiz_id IS NULL OR draft.title IS NULL OR draft.draft_version<>p_expected THEN RAISE EXCEPTION 'quiz draft changed' USING ERRCODE='55000'; END IF;
 next_version:=draft.base_version+1;
 edition:=venture_cmd.create_studio_quiz(p_subject,p_org,draft.course_id,draft.title,draft.prompt,draft.options,draft.correct);
 INSERT INTO venture_data.quiz_published_revisions(org_id,course_id,quiz_id,version,edition_quiz_id,draft_version,request_id,published_by)
 VALUES(p_org,draft.course_id,p_quiz,next_version,edition,p_expected,p_request,actor);
 UPDATE venture_data.quiz_revision_drafts SET title=NULL,prompt=NULL,options=NULL,correct=NULL,
  draft_version=draft_version+1,base_version=next_version,updated_by=actor,updated_at=clock_timestamp()
 WHERE org_id=p_org AND quiz_id=p_quiz;
 RETURN jsonb_build_object('quizId',edition,'version',next_version);
END $$;

CREATE FUNCTION venture_cmd.quiz_revision_history(p_subject uuid,p_org uuid,p_quiz uuid,p_before int) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE result jsonb;
BEGIN
 IF venture_cmd.lock_quiz_revision_author(p_subject,p_org,p_quiz) IS NULL THEN RAISE EXCEPTION 'not permitted' USING ERRCODE='42501'; END IF;
 IF p_before<1 THEN RAISE EXCEPTION 'invalid version cursor' USING ERRCODE='22023'; END IF;
 WITH versions AS (
  SELECT r.version,r.edition_quiz_id AS "quizId",s.title,r.published_at AS "publishedAt"
  FROM venture_data.quiz_published_revisions r JOIN venture_data.studio_quizzes s ON (s.org_id,s.quiz_id)=(r.org_id,r.edition_quiz_id)
  WHERE r.org_id=p_org AND r.quiz_id=p_quiz AND r.version<coalesce(p_before,2147483647)
  UNION ALL SELECT 1,p_quiz,s.title,NULL::timestamptz FROM venture_data.studio_quizzes s
   WHERE s.org_id=p_org AND s.quiz_id=p_quiz AND coalesce(p_before,2147483647)>1
 ), page AS (SELECT *,row_number() OVER(ORDER BY version DESC) AS position FROM versions ORDER BY version DESC LIMIT 21)
 SELECT jsonb_build_object('versions',coalesce(jsonb_agg(to_jsonb(page)-'position' ORDER BY version DESC) FILTER(WHERE position<=20),'[]'::jsonb),
  'nextBeforeVersion',CASE WHEN count(*)>20 THEN min(version) FILTER(WHERE position<=20) END) INTO result FROM page;
 RETURN result;
END $$;
CREATE FUNCTION venture_cmd.studio_quiz_catalog_v2(p_subject uuid,p_org uuid,p_course uuid) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
 SELECT coalesce(jsonb_agg(item || jsonb_build_object('rootQuizId',coalesce(r.quiz_id,(item->>'quizId')::uuid),'edition',coalesce(r.version,1)) ORDER BY n),'[]'::jsonb)
 FROM jsonb_array_elements(venture_cmd.studio_quiz_catalog(p_subject,p_org,p_course)) WITH ORDINALITY a(item,n)
 LEFT JOIN venture_data.quiz_published_revisions r ON r.org_id=p_org AND r.edition_quiz_id=(item->>'quizId')::uuid
$$;
REVOKE ALL ON FUNCTION venture_cmd.lock_quiz_revision_author(uuid,uuid,uuid) FROM PUBLIC,anon,authenticated,venture_gateway,venture_worker;
REVOKE ALL ON FUNCTION venture_cmd.quiz_revision_state(uuid,uuid,uuid),venture_cmd.save_quiz_revision_draft(uuid,uuid,uuid,int,text,text,text[],int),
 venture_cmd.publish_quiz_revision(uuid,uuid,uuid,int,uuid),venture_cmd.quiz_revision_history(uuid,uuid,uuid,int),venture_cmd.studio_quiz_catalog_v2(uuid,uuid,uuid) FROM PUBLIC,anon,authenticated,venture_worker;
GRANT EXECUTE ON FUNCTION venture_cmd.quiz_revision_state(uuid,uuid,uuid),venture_cmd.save_quiz_revision_draft(uuid,uuid,uuid,int,text,text,text[],int),
 venture_cmd.publish_quiz_revision(uuid,uuid,uuid,int,uuid),venture_cmd.quiz_revision_history(uuid,uuid,uuid,int),venture_cmd.studio_quiz_catalog_v2(uuid,uuid,uuid) TO venture_gateway;
COMMENT ON FUNCTION venture_cmd.quiz_revision_state(uuid,uuid,uuid) IS 'venture synthetic quiz revisions 20261228110000';
RESET ROLE;
SET LOCAL ROLE venture_attempt_starter;
CREATE FUNCTION venture_cmd.student_quiz_attempt_status_v3(p_subject uuid,p_org uuid) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
 SELECT coalesce(jsonb_agg(item || jsonb_build_object('rootQuizId',coalesce(r.quiz_id,(item->>'quizId')::uuid),'edition',coalesce(r.version,1)) ORDER BY n),'[]'::jsonb)
 FROM jsonb_array_elements(venture_cmd.student_quiz_attempt_status(p_subject,p_org)) WITH ORDINALITY a(item,n)
 LEFT JOIN venture_data.quiz_published_revisions r ON r.org_id=p_org AND r.edition_quiz_id=(item->>'quizId')::uuid
$$;
REVOKE ALL ON FUNCTION venture_cmd.student_quiz_attempt_status_v3(uuid,uuid) FROM PUBLIC,anon,authenticated,venture_worker;
GRANT EXECUTE ON FUNCTION venture_cmd.student_quiz_attempt_status_v3(uuid,uuid) TO venture_gateway;
RESET ROLE;
REVOKE CREATE ON SCHEMA venture_cmd FROM venture_author,venture_attempt_starter;
GRANT venture_author,venture_attempt_starter TO CURRENT_USER WITH INHERIT FALSE,SET FALSE;
COMMIT;
