BEGIN;
SET LOCAL search_path=pg_catalog,pg_temp;
CREATE TABLE venture_data.lab_revision_drafts (
 org_id uuid NOT NULL,course_id uuid NOT NULL,lab_id uuid NOT NULL,
 draft_version int NOT NULL CHECK(draft_version>=0),base_version int NOT NULL CHECK(base_version>=1),content jsonb,
 updated_by uuid NOT NULL REFERENCES venture_data.people,updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(org_id,lab_id),FOREIGN KEY(org_id,course_id,lab_id) REFERENCES venture_data.text_labs(org_id,course_id,lab_id),
 CHECK(content IS NULL OR jsonb_typeof(content)='object')
);
CREATE TABLE venture_data.lab_published_revisions (
 org_id uuid NOT NULL,course_id uuid NOT NULL,lab_id uuid NOT NULL,version int NOT NULL CHECK(version>=2),
 edition_lab_id uuid NOT NULL,draft_version int NOT NULL CHECK(draft_version>=1),request_id uuid NOT NULL UNIQUE,
 published_by uuid NOT NULL REFERENCES venture_data.people,published_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(org_id,lab_id,version),UNIQUE(org_id,edition_lab_id),
 FOREIGN KEY(org_id,course_id,lab_id) REFERENCES venture_data.text_labs(org_id,course_id,lab_id),
 FOREIGN KEY(org_id,course_id,edition_lab_id) REFERENCES venture_data.text_labs(org_id,course_id,lab_id),CHECK(lab_id<>edition_lab_id)
);
ALTER TABLE venture_data.lab_revision_drafts ENABLE ROW LEVEL SECURITY;
ALTER TABLE venture_data.lab_revision_drafts FORCE ROW LEVEL SECURITY;
ALTER TABLE venture_data.lab_published_revisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE venture_data.lab_published_revisions FORCE ROW LEVEL SECURITY;
REVOKE ALL ON venture_data.lab_revision_drafts,venture_data.lab_published_revisions FROM PUBLIC,anon,authenticated,venture_gateway,venture_worker;
GRANT SELECT,INSERT,UPDATE ON venture_data.lab_revision_drafts TO venture_author;
GRANT SELECT,INSERT ON venture_data.lab_published_revisions TO venture_author;
CREATE POLICY lab_revision_draft_read ON venture_data.lab_revision_drafts FOR SELECT TO venture_author USING(true);
CREATE POLICY lab_revision_draft_insert ON venture_data.lab_revision_drafts FOR INSERT TO venture_author WITH CHECK(true);
CREATE POLICY lab_revision_draft_update ON venture_data.lab_revision_drafts FOR UPDATE TO venture_author USING(true) WITH CHECK(true);
CREATE POLICY lab_revision_read ON venture_data.lab_published_revisions FOR SELECT TO venture_author USING(true);
CREATE POLICY lab_revision_insert ON venture_data.lab_published_revisions FOR INSERT TO venture_author WITH CHECK(true);
GRANT SELECT(org_id,lab_id,edition_lab_id,version) ON venture_data.lab_published_revisions TO venture_lab_student,venture_lab_reviewer;
CREATE POLICY lab_revision_metadata ON venture_data.lab_published_revisions FOR SELECT TO venture_lab_student,venture_lab_reviewer USING(true);
GRANT venture_author,venture_lab_student,venture_lab_reviewer TO CURRENT_USER WITH INHERIT FALSE,SET TRUE;
GRANT CREATE ON SCHEMA venture_cmd TO venture_author,venture_lab_student,venture_lab_reviewer;
SET LOCAL ROLE venture_author;

CREATE FUNCTION venture_cmd.lock_lab_revision_author(p_subject uuid,p_org uuid,p_lab uuid) RETURNS uuid
LANGUAGE plpgsql VOLATILE SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid; course uuid;
BEGIN
 actor:=venture_cmd.studio_author(p_subject,p_org);
 SELECT l.course_id INTO course FROM venture_data.text_labs l WHERE l.org_id=p_org AND l.lab_id=p_lab
 AND NOT EXISTS(SELECT FROM venture_data.lab_published_revisions r WHERE r.org_id=p_org AND r.edition_lab_id=p_lab);
 IF actor IS NULL OR course IS NULL THEN RETURN NULL; END IF;
 PERFORM 1 FROM venture_data.organizations WHERE org_id=p_org FOR SHARE;
 PERFORM 1 FROM venture_data.people WHERE person_id=actor FOR SHARE;
 PERFORM 1 FROM venture_data.org_members WHERE org_id=p_org AND person_id=actor FOR SHARE;
 PERFORM 1 FROM venture_data.course_staff WHERE org_id=p_org AND course_id=course AND person_id=actor FOR SHARE;
 IF venture_cmd.studio_author(p_subject,p_org) IS DISTINCT FROM actor OR NOT EXISTS(
  SELECT FROM venture_data.course_staff WHERE (org_id,course_id,person_id)=(p_org,course,actor)) THEN RETURN NULL; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(p_org::text||':'||p_lab::text,629));
 RETURN actor;
END $$;
CREATE FUNCTION venture_cmd.normalize_lab_revision(p_content jsonb) RETURNS jsonb
LANGUAGE plpgsql IMMUTABLE SET search_path=pg_catalog,pg_temp AS $$
DECLARE entry jsonb; cases jsonb:='[]'; total_bytes int:=0;
BEGIN
 IF p_content IS NULL OR jsonb_typeof(p_content)<>'object' THEN RAISE EXCEPTION 'invalid lab draft' USING ERRCODE='22023'; END IF;
 IF NOT(p_content ?& ARRAY['title','instructions','language','starterCode','cases']) OR (SELECT count(*) FROM jsonb_object_keys(p_content))<>5
 OR jsonb_typeof(p_content->'title')<>'string' OR jsonb_typeof(p_content->'instructions')<>'string'
 OR jsonb_typeof(p_content->'language')<>'string' OR jsonb_typeof(p_content->'starterCode')<>'string'
 OR jsonb_typeof(p_content->'cases')<>'array' THEN RAISE EXCEPTION 'invalid lab draft' USING ERRCODE='22023'; END IF;
 IF char_length(btrim(p_content->>'title')) NOT BETWEEN 1 AND 120 OR char_length(btrim(p_content->>'instructions')) NOT BETWEEN 1 AND 2000
 OR p_content->>'language' NOT IN ('text','javascript','python','sql') OR octet_length(p_content->>'starterCode')>65536
 OR jsonb_array_length(p_content->'cases')>20 THEN RAISE EXCEPTION 'invalid lab draft' USING ERRCODE='22023'; END IF;
 FOR entry IN SELECT value FROM jsonb_array_elements(p_content->'cases') LOOP
  IF jsonb_typeof(entry)<>'object' THEN RAISE EXCEPTION 'invalid lab draft' USING ERRCODE='22023'; END IF;
  IF NOT(entry ?& ARRAY['label','input','expected','visibility']) OR (SELECT count(*) FROM jsonb_object_keys(entry))<>4
  OR jsonb_typeof(entry->'label')<>'string' OR jsonb_typeof(entry->'input')<>'string' OR jsonb_typeof(entry->'expected')<>'string'
  OR jsonb_typeof(entry->'visibility')<>'string' OR char_length(btrim(entry->>'label')) NOT BETWEEN 1 AND 120
  OR octet_length(entry->>'input')>4096 OR octet_length(entry->>'expected')>4096 OR entry->>'visibility' NOT IN ('sample','private')
  THEN RAISE EXCEPTION 'invalid lab draft' USING ERRCODE='22023'; END IF;
  total_bytes:=total_bytes+octet_length(entry->>'input')+octet_length(entry->>'expected');
  IF total_bytes>32768 THEN RAISE EXCEPTION 'invalid lab draft' USING ERRCODE='22023'; END IF;
  cases:=cases||jsonb_build_array(entry||jsonb_build_object('label',btrim(entry->>'label')));
 END LOOP;
 RETURN p_content||jsonb_build_object('title',btrim(p_content->>'title'),'instructions',btrim(p_content->>'instructions'),'cases',cases);
END $$;
CREATE FUNCTION venture_cmd.lab_revision_state(p_subject uuid,p_org uuid,p_lab uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE edition uuid; current_version int; draft venture_data.lab_revision_drafts; result jsonb;
BEGIN
 IF venture_cmd.lock_lab_revision_author(p_subject,p_org,p_lab) IS NULL THEN RAISE EXCEPTION 'not permitted' USING ERRCODE='42501'; END IF;
 SELECT * INTO draft FROM venture_data.lab_revision_drafts WHERE org_id=p_org AND lab_id=p_lab FOR SHARE;
 SELECT r.edition_lab_id,r.version INTO edition,current_version FROM venture_data.lab_published_revisions r
 WHERE r.org_id=p_org AND r.lab_id=p_lab ORDER BY r.version DESC LIMIT 1;
 edition:=coalesce(edition,p_lab);current_version:=coalesce(current_version,1);
 SELECT jsonb_build_object('title',l.title,'instructions',l.instructions,'language',coalesce(s.language,'text'),
  'starterCode',coalesce(s.starter_code,''),'cases',coalesce((SELECT jsonb_agg(item-'position' ORDER BY n)
   FROM jsonb_array_elements(venture_cmd.studio_lab_test_cases(p_subject,p_org,edition)) WITH ORDINALITY a(item,n)),'[]'::jsonb))
 INTO result FROM venture_data.text_labs l LEFT JOIN venture_data.lab_starters s USING(org_id,lab_id)
 WHERE l.org_id=p_org AND l.lab_id=edition;
 RETURN jsonb_build_object('published',result,'version',current_version,'publishedLabId',edition,'draftVersion',coalesce(draft.draft_version,0),'draft',draft.content);
END $$;
CREATE FUNCTION venture_cmd.save_lab_revision_draft(p_subject uuid,p_org uuid,p_lab uuid,p_expected int,p_content jsonb) RETURNS int
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid; course uuid; draft venture_data.lab_revision_drafts; normalized jsonb;
BEGIN
 actor:=venture_cmd.lock_lab_revision_author(p_subject,p_org,p_lab);
 IF actor IS NULL THEN RAISE EXCEPTION 'not permitted' USING ERRCODE='42501'; END IF;
 IF p_expected IS NULL OR p_expected<0 THEN RAISE EXCEPTION 'invalid lab draft' USING ERRCODE='22023'; END IF;
 normalized:=venture_cmd.normalize_lab_revision(p_content);
 SELECT course_id INTO course FROM venture_data.text_labs WHERE org_id=p_org AND lab_id=p_lab;
 INSERT INTO venture_data.lab_revision_drafts(org_id,course_id,lab_id,draft_version,base_version,updated_by)
 VALUES(p_org,course,p_lab,0,1,actor) ON CONFLICT DO NOTHING;
 SELECT * INTO STRICT draft FROM venture_data.lab_revision_drafts WHERE org_id=p_org AND lab_id=p_lab FOR UPDATE;
 IF draft.draft_version=p_expected+1 AND draft.updated_by=actor AND draft.content=normalized THEN RETURN draft.draft_version; END IF;
 IF draft.draft_version<>p_expected THEN RAISE EXCEPTION 'lab draft changed' USING ERRCODE='55000'; END IF;
 UPDATE venture_data.lab_revision_drafts SET content=normalized,draft_version=draft_version+1,updated_by=actor,updated_at=clock_timestamp()
 WHERE org_id=p_org AND lab_id=p_lab RETURNING draft_version INTO p_expected;
 RETURN p_expected;
END $$;
CREATE FUNCTION venture_cmd.publish_lab_revision(p_subject uuid,p_org uuid,p_lab uuid,p_expected int,p_request uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid; draft venture_data.lab_revision_drafts; prior venture_data.lab_published_revisions; edition uuid; next_version int;
BEGIN
 actor:=venture_cmd.lock_lab_revision_author(p_subject,p_org,p_lab);
 IF actor IS NULL THEN RAISE EXCEPTION 'not permitted' USING ERRCODE='42501'; END IF;
 IF p_expected IS NULL OR p_expected<1 OR p_request IS NULL THEN RAISE EXCEPTION 'invalid publish request' USING ERRCODE='22023'; END IF;
 SELECT * INTO draft FROM venture_data.lab_revision_drafts WHERE org_id=p_org AND lab_id=p_lab FOR UPDATE;
 PERFORM pg_advisory_xact_lock(hashtextextended('lab-publish:'||p_request::text,629));
 SELECT * INTO prior FROM venture_data.lab_published_revisions WHERE request_id=p_request;
 IF FOUND THEN
  IF prior.org_id<>p_org OR prior.lab_id<>p_lab OR prior.published_by<>actor OR prior.draft_version<>p_expected THEN
   RAISE EXCEPTION 'publish request changed' USING ERRCODE='55000'; END IF;
  RETURN jsonb_build_object('labId',prior.edition_lab_id,'version',prior.version);
 END IF;
 IF draft.lab_id IS NULL OR draft.content IS NULL OR draft.draft_version<>p_expected THEN RAISE EXCEPTION 'lab draft changed' USING ERRCODE='55000'; END IF;
 next_version:=draft.base_version+1;
 IF jsonb_array_length(draft.content->'cases')>0 THEN
  edition:=venture_cmd.create_code_lab_with_cases(p_subject,p_org,draft.course_id,draft.content->>'title',draft.content->>'instructions',draft.content->>'language',draft.content->>'starterCode',draft.content->'cases');
 ELSE
  edition:=venture_cmd.create_code_lab(p_subject,p_org,draft.course_id,draft.content->>'title',draft.content->>'instructions',draft.content->>'language',draft.content->>'starterCode');
 END IF;
 INSERT INTO venture_data.lab_published_revisions(org_id,course_id,lab_id,version,edition_lab_id,draft_version,request_id,published_by)
 VALUES(p_org,draft.course_id,p_lab,next_version,edition,p_expected,p_request,actor);
 UPDATE venture_data.lab_revision_drafts SET content=NULL,draft_version=draft_version+1,base_version=next_version,updated_by=actor,updated_at=clock_timestamp()
 WHERE org_id=p_org AND lab_id=p_lab;
 RETURN jsonb_build_object('labId',edition,'version',next_version);
END $$;
CREATE FUNCTION venture_cmd.lab_revision_history(p_subject uuid,p_org uuid,p_lab uuid,p_before int) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE result jsonb;
BEGIN
 IF venture_cmd.lock_lab_revision_author(p_subject,p_org,p_lab) IS NULL THEN RAISE EXCEPTION 'not permitted' USING ERRCODE='42501'; END IF;
 IF p_before<1 THEN RAISE EXCEPTION 'invalid version cursor' USING ERRCODE='22023'; END IF;
 WITH versions AS (
  SELECT r.version,r.edition_lab_id AS "labId",l.title,r.published_at AS "publishedAt"
  FROM venture_data.lab_published_revisions r JOIN venture_data.text_labs l ON (l.org_id,l.lab_id)=(r.org_id,r.edition_lab_id)
  WHERE r.org_id=p_org AND r.lab_id=p_lab AND r.version<coalesce(p_before,2147483647)
  UNION ALL SELECT 1,p_lab,l.title,NULL::timestamptz FROM venture_data.text_labs l
  WHERE l.org_id=p_org AND l.lab_id=p_lab AND coalesce(p_before,2147483647)>1
 ), page AS (SELECT *,row_number() OVER(ORDER BY version DESC) AS position FROM versions ORDER BY version DESC LIMIT 21)
 SELECT jsonb_build_object('versions',coalesce(jsonb_agg(to_jsonb(page)-'position' ORDER BY version DESC) FILTER(WHERE position<=20),'[]'::jsonb),
  'nextBeforeVersion',CASE WHEN count(*)>20 THEN min(version) FILTER(WHERE position<=20) END) INTO result FROM page;
 RETURN result;
END $$;
CREATE FUNCTION venture_cmd.studio_lab_catalog_v2(p_subject uuid,p_org uuid,p_course uuid) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
 SELECT coalesce(jsonb_agg(item||jsonb_build_object('rootLabId',coalesce(r.lab_id,(item->>'labId')::uuid),'edition',coalesce(r.version,1)) ORDER BY n),'[]'::jsonb)
 FROM jsonb_array_elements(venture_cmd.studio_lab_catalog(p_subject,p_org,p_course)) WITH ORDINALITY a(item,n)
 LEFT JOIN venture_data.lab_published_revisions r ON r.org_id=p_org AND r.edition_lab_id=(item->>'labId')::uuid
$$;
REVOKE ALL ON FUNCTION venture_cmd.lock_lab_revision_author(uuid,uuid,uuid),venture_cmd.normalize_lab_revision(jsonb) FROM PUBLIC,anon,authenticated,venture_gateway,venture_worker;
REVOKE ALL ON FUNCTION venture_cmd.lab_revision_state(uuid,uuid,uuid),venture_cmd.save_lab_revision_draft(uuid,uuid,uuid,int,jsonb),venture_cmd.publish_lab_revision(uuid,uuid,uuid,int,uuid),
 venture_cmd.lab_revision_history(uuid,uuid,uuid,int),venture_cmd.studio_lab_catalog_v2(uuid,uuid,uuid) FROM PUBLIC,anon,authenticated,venture_worker;
GRANT EXECUTE ON FUNCTION venture_cmd.lab_revision_state(uuid,uuid,uuid),venture_cmd.save_lab_revision_draft(uuid,uuid,uuid,int,jsonb),venture_cmd.publish_lab_revision(uuid,uuid,uuid,int,uuid),
 venture_cmd.lab_revision_history(uuid,uuid,uuid,int),venture_cmd.studio_lab_catalog_v2(uuid,uuid,uuid) TO venture_gateway;
COMMENT ON FUNCTION venture_cmd.lab_revision_state(uuid,uuid,uuid) IS 'venture synthetic lab revisions 20261228130000';
RESET ROLE;
SET LOCAL ROLE venture_lab_student;
CREATE FUNCTION venture_cmd.enrolled_text_labs_v2(p_subject uuid,p_org uuid) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
 SELECT coalesce(jsonb_agg(item||jsonb_build_object('rootLabId',coalesce(r.lab_id,(item->>'labId')::uuid),'edition',coalesce(r.version,1)) ORDER BY n),'[]'::jsonb)
 FROM jsonb_array_elements(venture_cmd.enrolled_text_labs(p_subject,p_org)) WITH ORDINALITY a(item,n)
 LEFT JOIN venture_data.lab_published_revisions r ON r.org_id=p_org AND r.edition_lab_id=(item->>'labId')::uuid
$$;
REVOKE ALL ON FUNCTION venture_cmd.enrolled_text_labs_v2(uuid,uuid) FROM PUBLIC,anon,authenticated,venture_worker;
GRANT EXECUTE ON FUNCTION venture_cmd.enrolled_text_labs_v2(uuid,uuid) TO venture_gateway;
RESET ROLE;
SET LOCAL ROLE venture_lab_reviewer;
CREATE FUNCTION venture_cmd.lab_review_search_page_v2(p_subject uuid,p_org uuid,p_course uuid,p_after uuid,p_status text,p_query text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE page jsonb; items jsonb;
BEGIN
 page:=venture_cmd.lab_review_search_page(p_subject,p_org,p_course,p_after,p_status,p_query);
 SELECT coalesce(jsonb_agg(item||jsonb_build_object('labId',s.lab_id,'rootLabId',coalesce(r.lab_id,s.lab_id),'edition',coalesce(r.version,1)) ORDER BY n),'[]'::jsonb)
 INTO items FROM jsonb_array_elements(page->'submissions') WITH ORDINALITY a(item,n)
 JOIN venture_data.text_lab_submissions s ON s.org_id=p_org AND s.submission_id=(item->>'submissionId')::uuid
 LEFT JOIN venture_data.lab_published_revisions r ON r.org_id=p_org AND r.edition_lab_id=s.lab_id;
 RETURN page||jsonb_build_object('submissions',items);
END $$;
REVOKE ALL ON FUNCTION venture_cmd.lab_review_search_page_v2(uuid,uuid,uuid,uuid,text,text) FROM PUBLIC,anon,authenticated,venture_worker;
GRANT EXECUTE ON FUNCTION venture_cmd.lab_review_search_page_v2(uuid,uuid,uuid,uuid,text,text) TO venture_gateway;
RESET ROLE;
REVOKE CREATE ON SCHEMA venture_cmd FROM venture_author,venture_lab_student,venture_lab_reviewer;
GRANT venture_author,venture_lab_student,venture_lab_reviewer TO CURRENT_USER WITH INHERIT FALSE,SET FALSE;
COMMIT;
