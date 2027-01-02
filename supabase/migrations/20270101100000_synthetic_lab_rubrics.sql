BEGIN;
SET LOCAL search_path=pg_catalog,pg_temp;

-- Rubrics are versioned with each immutable lab edition. Scores are stored as
-- a snapshot on the review so later editions cannot change released feedback.
CREATE TABLE venture_data.lab_rubric_criteria (
 org_id uuid NOT NULL,course_id uuid NOT NULL,lab_id uuid NOT NULL,criterion_id uuid NOT NULL,
 position smallint NOT NULL CHECK(position BETWEEN 1 AND 10),label text NOT NULL CHECK(char_length(label) BETWEEN 1 AND 80),
 description text NOT NULL CHECK(char_length(description)<=500),max_points smallint NOT NULL CHECK(max_points BETWEEN 1 AND 100),
 PRIMARY KEY(org_id,lab_id,criterion_id),UNIQUE(org_id,lab_id,position),
 FOREIGN KEY(org_id,course_id,lab_id) REFERENCES venture_data.text_labs(org_id,course_id,lab_id)
);
ALTER TABLE venture_data.lab_rubric_criteria ENABLE ROW LEVEL SECURITY;
ALTER TABLE venture_data.lab_rubric_criteria FORCE ROW LEVEL SECURITY;
REVOKE ALL ON venture_data.lab_rubric_criteria FROM PUBLIC,anon,authenticated,venture_gateway,venture_worker;
GRANT SELECT,INSERT ON venture_data.lab_rubric_criteria TO venture_author;
GRANT SELECT ON venture_data.lab_rubric_criteria TO venture_lab_student,venture_lab_reviewer;
CREATE POLICY author_lab_rubric_read ON venture_data.lab_rubric_criteria FOR SELECT TO venture_author USING(true);
CREATE POLICY author_lab_rubric_insert ON venture_data.lab_rubric_criteria FOR INSERT TO venture_author WITH CHECK(true);
CREATE POLICY student_lab_rubric_read ON venture_data.lab_rubric_criteria FOR SELECT TO venture_lab_student USING(true);
CREATE POLICY reviewer_lab_rubric_read ON venture_data.lab_rubric_criteria FOR SELECT TO venture_lab_reviewer USING(true);
ALTER TABLE venture_data.lab_reviews ADD COLUMN rubric_scores jsonb NOT NULL DEFAULT '[]'::jsonb
 CHECK(jsonb_typeof(rubric_scores)='array' AND jsonb_array_length(rubric_scores)<=10);
GRANT SELECT(rubric_scores) ON venture_data.lab_reviews TO venture_lab_student;
GRANT SELECT(rubric_scores) ON venture_data.lab_reviews TO venture_lab_reviewer;

-- Existing drafts predate rubrics; the empty array preserves their meaning.
UPDATE venture_data.lab_revision_drafts SET content=content||jsonb_build_object('rubric','[]'::jsonb)
 WHERE content IS NOT NULL AND NOT(content ? 'rubric');

GRANT venture_author TO CURRENT_USER WITH INHERIT FALSE,SET TRUE;
GRANT CREATE ON SCHEMA venture_cmd TO venture_author;
SET LOCAL ROLE venture_author;
CREATE OR REPLACE FUNCTION venture_cmd.normalize_lab_revision(p_content jsonb) RETURNS jsonb
LANGUAGE plpgsql IMMUTABLE SET search_path=pg_catalog,pg_temp AS $$
DECLARE entry jsonb; cases jsonb:='[]'; rubric jsonb:='[]'; total_bytes int:=0; points int:=0; seen uuid[]:='{}'; criterion uuid;
BEGIN
 IF p_content IS NULL OR jsonb_typeof(p_content)<>'object' OR NOT(p_content ?& ARRAY['title','instructions','language','starterCode','cases','rubric'])
 OR (SELECT count(*) FROM jsonb_object_keys(p_content))<>6 OR jsonb_typeof(p_content->'title')<>'string' OR jsonb_typeof(p_content->'instructions')<>'string'
 OR jsonb_typeof(p_content->'language')<>'string' OR jsonb_typeof(p_content->'starterCode')<>'string' OR jsonb_typeof(p_content->'cases')<>'array'
 OR jsonb_typeof(p_content->'rubric')<>'array' THEN RAISE EXCEPTION 'invalid lab draft' USING ERRCODE='22023'; END IF;
 IF char_length(btrim(p_content->>'title')) NOT BETWEEN 1 AND 120 OR char_length(btrim(p_content->>'instructions')) NOT BETWEEN 1 AND 2000
 OR p_content->>'language' NOT IN ('text','javascript','python','sql') OR octet_length(p_content->>'starterCode')>65536
 OR jsonb_array_length(p_content->'cases')>20 OR jsonb_array_length(p_content->'rubric')>10 THEN RAISE EXCEPTION 'invalid lab draft' USING ERRCODE='22023'; END IF;
 FOR entry IN SELECT value FROM jsonb_array_elements(p_content->'cases') LOOP
  IF jsonb_typeof(entry)<>'object' OR NOT(entry ?& ARRAY['label','input','expected','visibility']) OR (SELECT count(*) FROM jsonb_object_keys(entry))<>4
  OR jsonb_typeof(entry->'label')<>'string' OR jsonb_typeof(entry->'input')<>'string' OR jsonb_typeof(entry->'expected')<>'string'
  OR jsonb_typeof(entry->'visibility')<>'string' OR char_length(btrim(entry->>'label')) NOT BETWEEN 1 AND 120
  OR octet_length(entry->>'input')>4096 OR octet_length(entry->>'expected')>4096 OR entry->>'visibility' NOT IN ('sample','private')
  THEN RAISE EXCEPTION 'invalid lab draft' USING ERRCODE='22023'; END IF;
  total_bytes:=total_bytes+octet_length(entry->>'input')+octet_length(entry->>'expected');
  IF total_bytes>32768 THEN RAISE EXCEPTION 'invalid lab draft' USING ERRCODE='22023'; END IF;
  cases:=cases||jsonb_build_array(entry||jsonb_build_object('label',btrim(entry->>'label')));
 END LOOP;
 FOR entry IN SELECT value FROM jsonb_array_elements(p_content->'rubric') LOOP
  IF jsonb_typeof(entry)<>'object' OR NOT(entry ?& ARRAY['id','label','description','maxPoints']) OR (SELECT count(*) FROM jsonb_object_keys(entry))<>4
  OR jsonb_typeof(entry->'id')<>'string' OR jsonb_typeof(entry->'label')<>'string' OR jsonb_typeof(entry->'description')<>'string'
  OR jsonb_typeof(entry->'maxPoints')<>'number' OR entry->>'maxPoints' !~ '^[0-9]{1,3}$'
  OR char_length(btrim(entry->>'label')) NOT BETWEEN 1 AND 80 OR char_length(btrim(entry->>'description'))>500
  OR (entry->>'maxPoints')::int NOT BETWEEN 1 AND 100 THEN RAISE EXCEPTION 'invalid lab draft' USING ERRCODE='22023'; END IF;
  BEGIN criterion:=(entry->>'id')::uuid; EXCEPTION WHEN invalid_text_representation THEN RAISE EXCEPTION 'invalid lab draft' USING ERRCODE='22023'; END;
  IF criterion=ANY(seen) THEN RAISE EXCEPTION 'invalid lab draft' USING ERRCODE='22023'; END IF;
  seen:=array_append(seen,criterion); points:=points+(entry->>'maxPoints')::int;
  rubric:=rubric||jsonb_build_array(jsonb_build_object('id',criterion,'label',btrim(entry->>'label'),'description',btrim(entry->>'description'),'maxPoints',(entry->>'maxPoints')::int));
 END LOOP;
 IF jsonb_array_length(p_content->'rubric')>0 AND points<>100 THEN RAISE EXCEPTION 'invalid lab draft' USING ERRCODE='22023'; END IF;
 RETURN p_content||jsonb_build_object('title',btrim(p_content->>'title'),'instructions',btrim(p_content->>'instructions'),'cases',cases,'rubric',rubric);
END $$;

CREATE OR REPLACE FUNCTION venture_cmd.lab_revision_state(p_subject uuid,p_org uuid,p_lab uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE edition uuid; current_version int; draft venture_data.lab_revision_drafts; result jsonb;
BEGIN
 IF venture_cmd.lock_lab_revision_author(p_subject,p_org,p_lab) IS NULL THEN RAISE EXCEPTION 'not permitted' USING ERRCODE='42501'; END IF;
 SELECT * INTO draft FROM venture_data.lab_revision_drafts WHERE org_id=p_org AND lab_id=p_lab FOR SHARE;
 SELECT r.edition_lab_id,r.version INTO edition,current_version FROM venture_data.lab_published_revisions r WHERE r.org_id=p_org AND r.lab_id=p_lab ORDER BY r.version DESC LIMIT 1;
 edition:=coalesce(edition,p_lab);current_version:=coalesce(current_version,1);
 SELECT jsonb_build_object('title',l.title,'instructions',l.instructions,'language',coalesce(s.language,'text'),'starterCode',coalesce(s.starter_code,''),
  'cases',coalesce((SELECT jsonb_agg(item-'position' ORDER BY n) FROM jsonb_array_elements(venture_cmd.studio_lab_test_cases(p_subject,p_org,edition)) WITH ORDINALITY a(item,n)),'[]'::jsonb),
  'rubric',coalesce((SELECT jsonb_agg(jsonb_build_object('id',criterion_id,'label',label,'description',description,'maxPoints',max_points) ORDER BY position)
    FROM venture_data.lab_rubric_criteria WHERE org_id=p_org AND lab_id=edition),'[]'::jsonb))
 INTO result FROM venture_data.text_labs l LEFT JOIN venture_data.lab_starters s USING(org_id,lab_id) WHERE l.org_id=p_org AND l.lab_id=edition;
 RETURN jsonb_build_object('published',result,'version',current_version,'publishedLabId',edition,'draftVersion',coalesce(draft.draft_version,0),'draft',draft.content);
END $$;

CREATE OR REPLACE FUNCTION venture_cmd.lab_revision_edition(p_subject uuid,p_org uuid,p_lab uuid,p_version int) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE edition uuid; content jsonb;
BEGIN
 IF venture_cmd.lock_lab_revision_author(p_subject,p_org,p_lab) IS NULL THEN RAISE EXCEPTION 'not permitted' USING ERRCODE='42501'; END IF;
 IF p_version IS NULL OR p_version<1 THEN RAISE EXCEPTION 'invalid edition' USING ERRCODE='22023'; END IF;
 IF p_version=1 THEN edition:=p_lab;
 ELSE SELECT r.edition_lab_id INTO edition FROM venture_data.lab_published_revisions r WHERE r.org_id=p_org AND r.lab_id=p_lab AND r.version=p_version; END IF;
 IF edition IS NULL THEN RETURN NULL; END IF;
 SELECT jsonb_build_object('title',l.title,'instructions',l.instructions,'language',coalesce(s.language,'text'),'starterCode',coalesce(s.starter_code,''),
  'cases',coalesce((SELECT jsonb_agg(item-'position' ORDER BY n) FROM jsonb_array_elements(venture_cmd.studio_lab_test_cases(p_subject,p_org,edition)) WITH ORDINALITY a(item,n)),'[]'::jsonb),
  'rubric',coalesce((SELECT jsonb_agg(jsonb_build_object('id',r.criterion_id,'label',r.label,'description',r.description,'maxPoints',r.max_points) ORDER BY r.position)
   FROM venture_data.lab_rubric_criteria r WHERE r.org_id=p_org AND r.lab_id=edition),'[]'::jsonb))
 INTO content FROM venture_data.text_labs l LEFT JOIN venture_data.lab_starters s USING(org_id,lab_id) WHERE l.org_id=p_org AND l.lab_id=edition;
 IF content IS NULL THEN RETURN NULL; END IF;
 RETURN jsonb_build_object('labId',edition,'version',p_version,'content',content);
END $$;

CREATE OR REPLACE FUNCTION venture_cmd.publish_lab_revision(p_subject uuid,p_org uuid,p_lab uuid,p_expected int,p_request uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid; draft venture_data.lab_revision_drafts; prior venture_data.lab_published_revisions; edition uuid; next_version int; entry jsonb; position int:=0;
BEGIN
 actor:=venture_cmd.lock_lab_revision_author(p_subject,p_org,p_lab);
 IF actor IS NULL THEN RAISE EXCEPTION 'not permitted' USING ERRCODE='42501'; END IF;
 IF p_expected IS NULL OR p_expected<1 OR p_request IS NULL THEN RAISE EXCEPTION 'invalid publish request' USING ERRCODE='22023'; END IF;
 SELECT * INTO draft FROM venture_data.lab_revision_drafts WHERE org_id=p_org AND lab_id=p_lab FOR UPDATE;
 PERFORM pg_advisory_xact_lock(hashtextextended('lab-publish:'||p_request::text,629));
 SELECT * INTO prior FROM venture_data.lab_published_revisions WHERE request_id=p_request;
 IF FOUND THEN
  IF prior.org_id<>p_org OR prior.lab_id<>p_lab OR prior.published_by<>actor OR prior.draft_version<>p_expected THEN RAISE EXCEPTION 'publish request changed' USING ERRCODE='55000'; END IF;
  RETURN jsonb_build_object('labId',prior.edition_lab_id,'version',prior.version);
 END IF;
 IF draft.lab_id IS NULL OR draft.content IS NULL OR draft.draft_version<>p_expected THEN RAISE EXCEPTION 'lab draft changed' USING ERRCODE='55000'; END IF;
 next_version:=draft.base_version+1;
 IF jsonb_array_length(draft.content->'cases')>0 THEN
  edition:=venture_cmd.create_code_lab_with_cases(p_subject,p_org,draft.course_id,draft.content->>'title',draft.content->>'instructions',draft.content->>'language',draft.content->>'starterCode',draft.content->'cases');
 ELSE edition:=venture_cmd.create_code_lab(p_subject,p_org,draft.course_id,draft.content->>'title',draft.content->>'instructions',draft.content->>'language',draft.content->>'starterCode'); END IF;
 FOR entry IN SELECT value FROM jsonb_array_elements(draft.content->'rubric') LOOP
  position:=position+1;
  INSERT INTO venture_data.lab_rubric_criteria(org_id,course_id,lab_id,criterion_id,position,label,description,max_points)
  VALUES(p_org,draft.course_id,edition,(entry->>'id')::uuid,position,entry->>'label',entry->>'description',(entry->>'maxPoints')::int);
 END LOOP;
 INSERT INTO venture_data.lab_published_revisions(org_id,course_id,lab_id,version,edition_lab_id,draft_version,request_id,published_by)
 VALUES(p_org,draft.course_id,p_lab,next_version,edition,p_expected,p_request,actor);
 UPDATE venture_data.lab_revision_drafts SET content=NULL,draft_version=draft_version+1,base_version=next_version,updated_by=actor,updated_at=clock_timestamp() WHERE org_id=p_org AND lab_id=p_lab;
 RETURN jsonb_build_object('labId',edition,'version',next_version);
END $$;
COMMENT ON FUNCTION venture_cmd.normalize_lab_revision(jsonb) IS 'venture synthetic immutable lab rubric normalization 20270101100000';
RESET ROLE;

GRANT venture_lab_student TO CURRENT_USER WITH INHERIT FALSE,SET TRUE;
GRANT CREATE ON SCHEMA venture_cmd TO venture_lab_student;
SET LOCAL ROLE venture_lab_student;
CREATE OR REPLACE FUNCTION venture_cmd.student_lab_starter(p_subject uuid,p_org uuid,p_lab uuid) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
 SELECT jsonb_build_object('language',coalesce(s.language,'text'),'starterCode',coalesce(s.starter_code,''),'rubric',coalesce((
  SELECT jsonb_agg(jsonb_build_object('id',r.criterion_id,'label',r.label,'description',r.description,'maxPoints',r.max_points) ORDER BY r.position)
  FROM venture_data.lab_rubric_criteria r WHERE r.org_id=p_org AND r.lab_id=l.lab_id),'[]'::jsonb))
 FROM venture_data.people p JOIN venture_data.enrollments e ON e.person_id=p.person_id JOIN venture_data.organizations o ON o.org_id=e.org_id
 JOIN venture_data.text_labs l ON (l.org_id,l.course_id)=(e.org_id,e.course_id) LEFT JOIN venture_data.lab_starters s ON (s.org_id,s.lab_id)=(l.org_id,l.lab_id)
 WHERE p.auth_subject=p_subject AND p.active AND p.eligible_until>clock_timestamp() AND e.active AND o.active AND l.org_id=p_org AND l.lab_id=p_lab
$$;
RESET ROLE;

GRANT venture_author TO CURRENT_USER WITH INHERIT FALSE,SET TRUE;
GRANT CREATE ON SCHEMA venture_cmd TO venture_author;
SET LOCAL ROLE venture_author;
CREATE OR REPLACE FUNCTION venture_cmd.studio_lab_starter(p_subject uuid,p_org uuid,p_lab uuid) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
 SELECT jsonb_build_object('language',coalesce(s.language,'text'),'starterCode',coalesce(s.starter_code,''),'rubric',coalesce((
  SELECT jsonb_agg(jsonb_build_object('id',r.criterion_id,'label',r.label,'description',r.description,'maxPoints',r.max_points) ORDER BY r.position)
  FROM venture_data.lab_rubric_criteria r WHERE r.org_id=p_org AND r.lab_id=l.lab_id),'[]'::jsonb))
 FROM venture_data.text_labs l JOIN venture_data.course_staff a USING(org_id,course_id) LEFT JOIN venture_data.lab_starters s USING(org_id,lab_id)
 WHERE l.org_id=p_org AND l.lab_id=p_lab AND a.person_id=venture_cmd.studio_author(p_subject,p_org)
$$;
RESET ROLE;

GRANT venture_lab_reviewer TO CURRENT_USER WITH INHERIT FALSE,SET TRUE;
GRANT CREATE ON SCHEMA venture_cmd TO venture_lab_reviewer;
SET LOCAL ROLE venture_lab_reviewer;
CREATE OR REPLACE FUNCTION venture_cmd.review_text_lab(p_subject uuid,p_org uuid,p_submission uuid,p_score int,p_feedback text) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid; existing record;
BEGIN
 IF p_score IS NULL OR p_score NOT BETWEEN 0 AND 100 OR p_feedback IS NULL OR char_length(p_feedback)>2000 THEN RAISE EXCEPTION 'invalid input' USING ERRCODE='22023'; END IF;
 actor:=venture_cmd.lab_review_actor(p_subject,p_org,p_submission);
 IF actor IS NULL THEN RAISE EXCEPTION 'not permitted' USING ERRCODE='42501'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(p_org::text||':'||p_submission::text,0));
 IF venture_cmd.lab_review_actor(p_subject,p_org,p_submission) IS DISTINCT FROM actor THEN RAISE EXCEPTION 'not permitted' USING ERRCODE='42501'; END IF;
 IF EXISTS(SELECT FROM venture_data.text_lab_submissions s JOIN venture_data.lab_rubric_criteria r USING(org_id,lab_id) WHERE s.org_id=p_org AND s.submission_id=p_submission)
 THEN RAISE EXCEPTION 'rubric review required' USING ERRCODE='22023'; END IF;
 INSERT INTO venture_data.lab_reviews(org_id,submission_id,reviewer,score,feedback,rubric_scores) VALUES(p_org,p_submission,actor,p_score,p_feedback,'[]') ON CONFLICT DO NOTHING;
 IF NOT FOUND THEN SELECT reviewer,score,feedback,rubric_scores INTO existing FROM venture_data.lab_reviews WHERE org_id=p_org AND submission_id=p_submission;
  IF existing.reviewer=actor AND existing.score=p_score AND existing.feedback=p_feedback AND existing.rubric_scores='[]' THEN RETURN 'reviewed'; END IF;
  RAISE EXCEPTION 'review already final' USING ERRCODE='55000'; END IF;
 INSERT INTO venture_audit.lab_review_events(org_id,submission_id,action,actor) VALUES(p_org,p_submission,'review',actor); RETURN 'reviewed';
END $$;

CREATE FUNCTION venture_cmd.review_text_lab_with_rubric(p_subject uuid,p_org uuid,p_submission uuid,p_scores jsonb,p_feedback text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid; lab uuid; total int; snapshot jsonb; prior record; item jsonb; expected_count int; seen uuid[]:='{}'; criterion uuid; score int;
BEGIN
 IF p_feedback IS NULL OR char_length(p_feedback)>2000 OR p_scores IS NULL OR jsonb_typeof(p_scores)<>'array' OR jsonb_array_length(p_scores)>10
 THEN RAISE EXCEPTION 'invalid input' USING ERRCODE='22023'; END IF;
 actor:=venture_cmd.lab_review_actor(p_subject,p_org,p_submission);
 IF actor IS NULL THEN RAISE EXCEPTION 'not permitted' USING ERRCODE='42501'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(p_org::text||':'||p_submission::text,0));
 IF venture_cmd.lab_review_actor(p_subject,p_org,p_submission) IS DISTINCT FROM actor THEN RAISE EXCEPTION 'not permitted' USING ERRCODE='42501'; END IF;
 SELECT lab_id INTO lab FROM venture_data.text_lab_submissions WHERE org_id=p_org AND submission_id=p_submission;
 SELECT count(*) INTO expected_count FROM venture_data.lab_rubric_criteria WHERE org_id=p_org AND lab_id=lab;
 IF expected_count=0 OR jsonb_array_length(p_scores)<>expected_count THEN RAISE EXCEPTION 'invalid rubric score' USING ERRCODE='22023'; END IF;
 FOR item IN SELECT value FROM jsonb_array_elements(p_scores) LOOP
  IF jsonb_typeof(item)<>'object' OR NOT(item ?& ARRAY['criterionId','score']) OR (SELECT count(*) FROM jsonb_object_keys(item))<>2
  OR jsonb_typeof(item->'criterionId')<>'string' OR jsonb_typeof(item->'score')<>'number' OR item->>'score' !~ '^[0-9]{1,3}$'
  THEN RAISE EXCEPTION 'invalid rubric score' USING ERRCODE='22023'; END IF;
  BEGIN criterion:=(item->>'criterionId')::uuid; EXCEPTION WHEN invalid_text_representation THEN RAISE EXCEPTION 'invalid rubric score' USING ERRCODE='22023'; END;
  score:=(item->>'score')::int;
  IF criterion=ANY(seen) OR NOT EXISTS(SELECT FROM venture_data.lab_rubric_criteria r WHERE r.org_id=p_org AND r.lab_id=lab AND r.criterion_id=criterion AND score BETWEEN 0 AND r.max_points)
  THEN RAISE EXCEPTION 'invalid rubric score' USING ERRCODE='22023'; END IF;
  seen:=array_append(seen,criterion);
 END LOOP;
 IF (SELECT count(*) FROM venture_data.lab_rubric_criteria r WHERE r.org_id=p_org AND r.lab_id=lab AND r.criterion_id=ANY(seen))<>expected_count
 THEN RAISE EXCEPTION 'invalid rubric score' USING ERRCODE='22023'; END IF;
 SELECT sum((score_row.value->>'score')::int),jsonb_agg(jsonb_build_object('id',r.criterion_id,'label',r.label,'description',r.description,'maxPoints',r.max_points,'score',(score_row.value->>'score')::int) ORDER BY r.position)
 INTO total,snapshot FROM jsonb_array_elements(p_scores) score_row(value) JOIN venture_data.lab_rubric_criteria r ON r.org_id=p_org AND r.lab_id=lab AND r.criterion_id=(score_row.value->>'criterionId')::uuid;
 INSERT INTO venture_data.lab_reviews(org_id,submission_id,reviewer,score,feedback,rubric_scores) VALUES(p_org,p_submission,actor,total,p_feedback,snapshot) ON CONFLICT DO NOTHING;
 IF NOT FOUND THEN SELECT saved.reviewer,saved.score,saved.feedback,saved.rubric_scores INTO prior FROM venture_data.lab_reviews saved WHERE saved.org_id=p_org AND saved.submission_id=p_submission;
  IF prior.reviewer=actor AND prior.score=total AND prior.feedback=p_feedback AND prior.rubric_scores=snapshot THEN RETURN jsonb_build_object('score',total,'rubricScores',snapshot); END IF;
  RAISE EXCEPTION 'review already final' USING ERRCODE='55000'; END IF;
 INSERT INTO venture_audit.lab_review_events(org_id,submission_id,action,actor) VALUES(p_org,p_submission,'review',actor);
 RETURN jsonb_build_object('score',total,'rubricScores',snapshot);
END $$;

CREATE OR REPLACE FUNCTION venture_cmd.lab_review_search_page_v2(p_subject uuid,p_org uuid,p_course uuid,p_after uuid,p_status text,p_query text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE page jsonb; items jsonb;
BEGIN
 page:=venture_cmd.lab_review_search_page(p_subject,p_org,p_course,p_after,p_status,p_query);
 SELECT coalesce(jsonb_agg(item||jsonb_build_object('labId',s.lab_id,'rootLabId',coalesce(r.lab_id,s.lab_id),'edition',coalesce(r.version,1),
  'rubric',coalesce((SELECT jsonb_agg(jsonb_build_object('id',c.criterion_id,'label',c.label,'description',c.description,'maxPoints',c.max_points) ORDER BY c.position) FROM venture_data.lab_rubric_criteria c WHERE c.org_id=p_org AND c.lab_id=s.lab_id),'[]'::jsonb),
  'rubricScores',coalesce((SELECT review.rubric_scores FROM venture_data.lab_reviews review WHERE review.org_id=p_org AND review.submission_id=s.submission_id),'[]'::jsonb)) ORDER BY n),'[]'::jsonb)
 INTO items FROM jsonb_array_elements(page->'submissions') WITH ORDINALITY a(item,n)
 JOIN venture_data.text_lab_submissions s ON s.org_id=p_org AND s.submission_id=(item->>'submissionId')::uuid
 LEFT JOIN venture_data.lab_published_revisions r ON r.org_id=p_org AND r.edition_lab_id=s.lab_id;
 RETURN page||jsonb_build_object('submissions',items);
END $$;
REVOKE ALL ON FUNCTION venture_cmd.review_text_lab_with_rubric(uuid,uuid,uuid,jsonb,text) FROM PUBLIC,anon,authenticated,venture_worker;
GRANT EXECUTE ON FUNCTION venture_cmd.review_text_lab_with_rubric(uuid,uuid,uuid,jsonb,text) TO venture_gateway;
RESET ROLE;

GRANT venture_lab_student TO CURRENT_USER WITH INHERIT FALSE,SET TRUE;
GRANT CREATE ON SCHEMA venture_cmd TO venture_lab_student;
SET LOCAL ROLE venture_lab_student;
CREATE OR REPLACE FUNCTION venture_cmd.student_lab_grade_page(p_subject uuid,p_org uuid,p_after uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE result jsonb;
BEGIN
 WITH bounded AS MATERIALIZED(
  SELECT l.lab_id,l.title,c.title AS course_title,r.version AS edition,coalesce(approved.score,review.score) AS score,coalesce(approved.feedback,review.feedback) AS feedback,
   coalesce(approved.approved_at,released.released_at) AS released_at,coalesce(correction_status.result->>'status','none') AS correction_status,
   (correction_status.result->>'updatedAt')::timestamptz AS correction_updated_at,
   CASE WHEN approved.score IS NULL THEN review.rubric_scores ELSE '[]'::jsonb END AS rubric_scores
  FROM venture_data.people p JOIN venture_data.enrollments e USING(person_id) JOIN venture_data.organizations o USING(org_id) JOIN venture_data.courses c USING(org_id,course_id)
  JOIN venture_data.text_labs l USING(org_id,course_id)
  JOIN venture_data.text_lab_submissions submission ON (submission.org_id,submission.course_id,submission.lab_id,submission.person_id)=(e.org_id,e.course_id,l.lab_id,p.person_id)
  JOIN venture_data.lab_grade_releases released ON released.org_id=submission.org_id AND released.submission_id=submission.submission_id
  JOIN venture_data.lab_reviews review ON review.org_id=submission.org_id AND review.submission_id=submission.submission_id
  LEFT JOIN LATERAL(SELECT correction.score,correction.feedback,approval.approved_at FROM venture_data.lab_corrections correction
   JOIN venture_data.lab_correction_approvals approval ON (approval.org_id,approval.correction_id)=(correction.org_id,correction.correction_id)
   WHERE correction.org_id=submission.org_id AND correction.submission_id=submission.submission_id ORDER BY approval.approved_at DESC,correction.correction_id DESC LIMIT 1) approved ON true
  LEFT JOIN LATERAL(SELECT venture_cmd.student_lab_correction_status(p_subject,p_org,submission.submission_id) AS result) correction_status ON true
  LEFT JOIN venture_data.lab_published_revisions r ON r.org_id=l.org_id AND r.edition_lab_id=l.lab_id
  WHERE p.auth_subject=p_subject AND p.active AND p.eligible_until>clock_timestamp() AND e.org_id=p_org AND e.active AND o.active AND (p_after IS NULL OR l.lab_id>p_after)
  ORDER BY l.lab_id LIMIT 26
 ),page AS(SELECT *,row_number() OVER(ORDER BY lab_id) AS position FROM bounded)
 SELECT jsonb_build_object('grades',coalesce(jsonb_agg(jsonb_build_object('labId',lab_id,'title',title,'courseTitle',course_title,'edition',coalesce(edition,1),'score',score,
  'feedback',feedback,'releasedAt',released_at,'correctionStatus',correction_status,'correctionUpdatedAt',correction_updated_at,'rubricScores',rubric_scores) ORDER BY position) FILTER(WHERE position<=25),'[]'::jsonb),
  'nextAfter',CASE WHEN count(*)>25 THEN (SELECT lab_id::text FROM page WHERE position=25) ELSE NULL END) INTO result FROM page;
 RETURN result;
END $$;
COMMENT ON FUNCTION venture_cmd.student_lab_grade_page(uuid,uuid,uuid) IS 'venture synthetic student rubric grade projection 20270101100000';
RESET ROLE;

REVOKE CREATE ON SCHEMA venture_cmd FROM venture_author,venture_lab_student,venture_lab_reviewer;
GRANT venture_author,venture_lab_student,venture_lab_reviewer TO CURRENT_USER WITH INHERIT FALSE,SET FALSE;
COMMENT ON TABLE venture_data.lab_rubric_criteria IS 'Immutable ordered criteria for a versioned synthetic lab edition';
COMMIT;
