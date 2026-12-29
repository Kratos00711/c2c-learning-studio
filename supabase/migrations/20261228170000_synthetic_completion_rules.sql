BEGIN;
SET LOCAL search_path=pg_catalog,pg_temp;
CREATE TABLE venture_data.course_completion_policies (
 org_id uuid NOT NULL, course_id uuid NOT NULL, version int NOT NULL CHECK(version>0),
 published_by uuid NOT NULL REFERENCES venture_data.people, published_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 request_id uuid NOT NULL, rules jsonb NOT NULL, snapshot jsonb NOT NULL,
 PRIMARY KEY(org_id,course_id,version), UNIQUE(org_id,request_id),
 FOREIGN KEY(org_id,course_id) REFERENCES venture_data.courses
);
CREATE TABLE venture_data.completion_quiz_requirements (
 org_id uuid NOT NULL,course_id uuid NOT NULL,version int NOT NULL,quiz_id uuid NOT NULL,
 minimum_score int NOT NULL CHECK(minimum_score BETWEEN 1 AND 100),
 PRIMARY KEY(org_id,course_id,version,quiz_id),
 FOREIGN KEY(org_id,course_id,version) REFERENCES venture_data.course_completion_policies,
 FOREIGN KEY(org_id,course_id,quiz_id) REFERENCES venture_data.quizzes(org_id,course_id,quiz_id)
);
CREATE TABLE venture_data.completion_lab_requirements (
 org_id uuid NOT NULL,course_id uuid NOT NULL,version int NOT NULL,lab_id uuid NOT NULL,
 minimum_score int NOT NULL CHECK(minimum_score BETWEEN 1 AND 100),
 PRIMARY KEY(org_id,course_id,version,lab_id),
 FOREIGN KEY(org_id,course_id,version) REFERENCES venture_data.course_completion_policies,
 FOREIGN KEY(org_id,course_id,lab_id) REFERENCES venture_data.text_labs(org_id,course_id,lab_id)
);
DO $$ DECLARE name text; BEGIN
 FOREACH name IN ARRAY ARRAY['course_completion_policies','completion_quiz_requirements','completion_lab_requirements'] LOOP
  EXECUTE format('ALTER TABLE venture_data.%I ENABLE ROW LEVEL SECURITY',name);
  EXECUTE format('ALTER TABLE venture_data.%I FORCE ROW LEVEL SECURITY',name);
  EXECUTE format('REVOKE ALL ON venture_data.%I FROM PUBLIC,anon,authenticated,venture_gateway,venture_worker',name);
  EXECUTE format('GRANT SELECT,INSERT ON venture_data.%I TO venture_author',name);
  EXECUTE format('CREATE POLICY completion_author_read ON venture_data.%I FOR SELECT TO venture_author USING(true)',name);
  EXECUTE format('CREATE POLICY completion_author_insert ON venture_data.%I FOR INSERT TO venture_author WITH CHECK(true)',name);
 END LOOP;
END $$;
GRANT SELECT ON venture_data.course_completion_policies TO venture_lab_student;
CREATE POLICY completion_student_read ON venture_data.course_completion_policies FOR SELECT TO venture_lab_student USING(true);
GRANT venture_author,venture_lab_student TO CURRENT_USER WITH INHERIT FALSE,SET TRUE;
GRANT CREATE ON SCHEMA venture_cmd TO venture_author,venture_lab_student;
SET LOCAL ROLE venture_author;

CREATE FUNCTION venture_cmd.lock_completion_author(p_subject uuid,p_org uuid,p_course uuid) RETURNS uuid
LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid:=venture_cmd.studio_author(p_subject,p_org);
BEGIN
 IF actor IS NULL OR p_course IS NULL THEN RETURN NULL; END IF;
 PERFORM 1 FROM venture_data.organizations WHERE org_id=p_org FOR SHARE;
 PERFORM 1 FROM venture_data.people WHERE person_id=actor FOR SHARE;
 PERFORM 1 FROM venture_data.org_members WHERE org_id=p_org AND person_id=actor FOR SHARE;
 PERFORM 1 FROM venture_data.course_staff WHERE org_id=p_org AND course_id=p_course AND person_id=actor FOR SHARE;
 IF venture_cmd.studio_author(p_subject,p_org) IS DISTINCT FROM actor OR NOT EXISTS(
  SELECT FROM venture_data.course_staff WHERE (org_id,course_id,person_id)=(p_org,p_course,actor)) THEN RETURN NULL; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(p_org::text||':'||p_course::text,630));
 RETURN actor;
END $$;
REVOKE ALL ON FUNCTION venture_cmd.lock_completion_author(uuid,uuid,uuid) FROM PUBLIC,anon,authenticated,venture_gateway,venture_worker;

CREATE FUNCTION venture_cmd.course_completion_policy(p_subject uuid,p_org uuid,p_course uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE result jsonb;
BEGIN
 IF venture_cmd.lock_completion_author(p_subject,p_org,p_course) IS NULL THEN RAISE EXCEPTION 'not permitted' USING ERRCODE='42501'; END IF;
 SELECT snapshot INTO result FROM venture_data.course_completion_policies WHERE org_id=p_org AND course_id=p_course ORDER BY version DESC LIMIT 1;
 RETURN result;
END $$;

CREATE FUNCTION venture_cmd.publish_completion_policy(p_subject uuid,p_org uuid,p_course uuid,p_expected int,p_request uuid,p_rules jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid; head int; kind text; item jsonb; assessment uuid; score int; normalized jsonb:='{"quizzes":[],"labs":[]}'::jsonb;
 existing venture_data.course_completion_policies; details jsonb; quizzes jsonb; labs jsonb;
BEGIN
 actor:=venture_cmd.lock_completion_author(p_subject,p_org,p_course);
 IF actor IS NULL THEN RAISE EXCEPTION 'not permitted' USING ERRCODE='42501'; END IF;
 IF p_expected IS NULL OR p_expected<0 OR p_expected>=2147483647 OR p_request IS NULL OR p_rules IS NULL OR jsonb_typeof(p_rules)<>'object'
 THEN RAISE EXCEPTION 'invalid completion rules' USING ERRCODE='22023'; END IF;
 IF (SELECT count(*) FROM jsonb_object_keys(p_rules))<>2 OR jsonb_typeof(p_rules->'quizzes') IS DISTINCT FROM 'array' OR jsonb_typeof(p_rules->'labs') IS DISTINCT FROM 'array'
 THEN RAISE EXCEPTION 'invalid completion rules' USING ERRCODE='22023'; END IF;
 IF jsonb_array_length(p_rules->'quizzes')+jsonb_array_length(p_rules->'labs') NOT BETWEEN 1 AND 100 THEN RAISE EXCEPTION 'invalid completion rules' USING ERRCODE='22023'; END IF;
 FOREACH kind IN ARRAY ARRAY['quizzes','labs'] LOOP
  FOR item IN SELECT value FROM jsonb_array_elements(p_rules->kind) LOOP
   IF jsonb_typeof(item)<>'object' THEN RAISE EXCEPTION 'invalid completion rules' USING ERRCODE='22023'; END IF;
   IF (SELECT count(*) FROM jsonb_object_keys(item))<>2 OR jsonb_typeof(item->'assessmentId') IS DISTINCT FROM 'string'
    OR (item->>'assessmentId')!~*'^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    OR jsonb_typeof(item->'minimumScore') IS DISTINCT FROM 'number' OR (item->>'minimumScore')!~'^[0-9]{1,3}$'
   THEN RAISE EXCEPTION 'invalid completion rules' USING ERRCODE='22023'; END IF;
   assessment:=(item->>'assessmentId')::uuid; score:=(item->>'minimumScore')::int;
   IF score NOT BETWEEN 1 AND 100 OR EXISTS(SELECT FROM jsonb_array_elements(normalized->kind) r WHERE r->>'assessmentId'=assessment::text)
   THEN RAISE EXCEPTION 'invalid completion rules' USING ERRCODE='22023'; END IF;
   normalized:=jsonb_set(normalized,ARRAY[kind],(normalized->kind)||jsonb_build_array(jsonb_build_object('assessmentId',assessment,'minimumScore',score)));
  END LOOP;
  SELECT coalesce(jsonb_agg(value ORDER BY value->>'assessmentId'),'[]'::jsonb) INTO details FROM jsonb_array_elements(normalized->kind);
  normalized:=jsonb_set(normalized,ARRAY[kind],details);
 END LOOP;
 -- A nonce is bound to actor, course, expected version and normalized payload, including retries after a lost response.
 PERFORM pg_advisory_xact_lock(hashtextextended(p_org::text||':'||p_request::text,631));
 SELECT * INTO existing FROM venture_data.course_completion_policies WHERE org_id=p_org AND request_id=p_request;
 IF FOUND THEN
  IF existing.course_id=p_course AND existing.published_by=actor AND existing.version=p_expected+1 AND existing.rules=normalized THEN RETURN existing.snapshot; END IF;
  RAISE EXCEPTION 'completion policy conflict' USING ERRCODE='55000';
 END IF;
 SELECT coalesce(max(version),0) INTO head FROM venture_data.course_completion_policies WHERE org_id=p_org AND course_id=p_course;
 IF head<>p_expected THEN RAISE EXCEPTION 'completion policy conflict' USING ERRCODE='55000'; END IF;
 -- Validate every requested immutable edition; do not resolve to a newer family member.
 SELECT coalesce(jsonb_agg(jsonb_build_object('assessmentId',q.quiz_id,'minimumScore',(r->>'minimumScore')::int,
  'title',s.title,'edition',coalesce(pub.version,1)) ORDER BY q.quiz_id),'[]'::jsonb) INTO quizzes
 FROM jsonb_array_elements(normalized->'quizzes') r JOIN venture_data.quizzes q ON q.org_id=p_org AND q.course_id=p_course AND q.quiz_id=(r->>'assessmentId')::uuid AND q.published
 JOIN venture_data.studio_quizzes s USING(org_id,quiz_id)
 LEFT JOIN venture_data.quiz_published_revisions pub ON pub.org_id=q.org_id AND pub.edition_quiz_id=q.quiz_id;
 SELECT coalesce(jsonb_agg(jsonb_build_object('assessmentId',l.lab_id,'minimumScore',(r->>'minimumScore')::int,
  'title',l.title,'edition',coalesce(pub.version,1)) ORDER BY l.lab_id),'[]'::jsonb) INTO labs
 FROM jsonb_array_elements(normalized->'labs') r JOIN venture_data.text_labs l ON l.org_id=p_org AND l.course_id=p_course AND l.lab_id=(r->>'assessmentId')::uuid
 LEFT JOIN venture_data.lab_published_revisions pub ON pub.org_id=l.org_id AND pub.edition_lab_id=l.lab_id;
 IF jsonb_array_length(quizzes)<>jsonb_array_length(normalized->'quizzes') OR jsonb_array_length(labs)<>jsonb_array_length(normalized->'labs')
 THEN RAISE EXCEPTION 'assessment unavailable' USING ERRCODE='22023'; END IF;
 details:=jsonb_build_object('version',head+1,'publishedAt',clock_timestamp(),'quizzes',quizzes,'labs',labs);
 INSERT INTO venture_data.course_completion_policies(org_id,course_id,version,published_by,request_id,rules,snapshot)
 VALUES(p_org,p_course,head+1,actor,p_request,normalized,details);
 INSERT INTO venture_data.completion_quiz_requirements SELECT p_org,p_course,head+1,(r->>'assessmentId')::uuid,(r->>'minimumScore')::int FROM jsonb_array_elements(normalized->'quizzes') r;
 INSERT INTO venture_data.completion_lab_requirements SELECT p_org,p_course,head+1,(r->>'assessmentId')::uuid,(r->>'minimumScore')::int FROM jsonb_array_elements(normalized->'labs') r;
 RETURN details;
END $$;

CREATE FUNCTION venture_cmd.completion_policy_history(p_subject uuid,p_org uuid,p_course uuid,p_before int) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE result jsonb;
BEGIN
 IF venture_cmd.lock_completion_author(p_subject,p_org,p_course) IS NULL THEN RAISE EXCEPTION 'not permitted' USING ERRCODE='42501'; END IF;
 IF p_before IS NOT NULL AND p_before<1 THEN RAISE EXCEPTION 'invalid version' USING ERRCODE='22023'; END IF;
 WITH bounded AS (SELECT version,snapshot FROM venture_data.course_completion_policies WHERE org_id=p_org AND course_id=p_course AND (p_before IS NULL OR version<p_before) ORDER BY version DESC LIMIT 21),
 page AS (SELECT *,row_number() OVER(ORDER BY version DESC) AS position FROM bounded)
 SELECT jsonb_build_object('policies',coalesce(jsonb_agg(snapshot ORDER BY version DESC) FILTER(WHERE position<=20),'[]'::jsonb),
  'nextBeforeVersion',CASE WHEN count(*)>20 THEN min(version) FILTER(WHERE position<=20) END) INTO result FROM page;
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION venture_cmd.course_completion_policy(uuid,uuid,uuid),venture_cmd.publish_completion_policy(uuid,uuid,uuid,int,uuid,jsonb),venture_cmd.completion_policy_history(uuid,uuid,uuid,int) FROM PUBLIC,anon,authenticated,venture_worker;
GRANT EXECUTE ON FUNCTION venture_cmd.course_completion_policy(uuid,uuid,uuid),venture_cmd.publish_completion_policy(uuid,uuid,uuid,int,uuid,jsonb),venture_cmd.completion_policy_history(uuid,uuid,uuid,int) TO venture_gateway;
RESET ROLE;
SET LOCAL ROLE venture_lab_student;
CREATE FUNCTION venture_cmd.student_completion_policy(p_subject uuid,p_org uuid,p_course uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE result jsonb;
BEGIN
 SELECT pol.snapshot INTO result FROM venture_data.people p JOIN venture_data.enrollments e USING(person_id)
 JOIN venture_data.organizations o USING(org_id)
 LEFT JOIN LATERAL(SELECT snapshot FROM venture_data.course_completion_policies c WHERE c.org_id=e.org_id AND c.course_id=e.course_id ORDER BY version DESC LIMIT 1) pol ON true
 WHERE p.auth_subject=p_subject AND p.active AND p.eligible_until>clock_timestamp() AND e.org_id=p_org AND e.course_id=p_course AND e.active AND o.active;
 IF NOT FOUND THEN RAISE EXCEPTION 'not permitted' USING ERRCODE='42501'; END IF;
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION venture_cmd.student_completion_policy(uuid,uuid,uuid) FROM PUBLIC,anon,authenticated,venture_worker;
GRANT EXECUTE ON FUNCTION venture_cmd.student_completion_policy(uuid,uuid,uuid) TO venture_gateway;
RESET ROLE;
COMMENT ON TABLE venture_data.course_completion_policies IS 'venture synthetic completion rules 20261228170000';
REVOKE CREATE ON SCHEMA venture_cmd FROM venture_author,venture_lab_student;
GRANT venture_author,venture_lab_student TO CURRENT_USER WITH INHERIT FALSE,SET FALSE;
COMMIT;
