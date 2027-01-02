BEGIN;
SET LOCAL search_path=pg_catalog,pg_temp;
GRANT venture_author TO CURRENT_USER WITH INHERIT FALSE,SET TRUE;
GRANT CREATE ON SCHEMA venture_cmd TO venture_author;
SET LOCAL ROLE venture_author;

CREATE FUNCTION venture_cmd.studio_quiz_catalog_page(
 p_subject uuid,p_org uuid,p_course uuid,p_after_title text,p_after_quiz uuid
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid;
BEGIN
 IF (p_after_title IS NULL)<>(p_after_quiz IS NULL) THEN
  RAISE EXCEPTION 'invalid cursor' USING ERRCODE='22023';
 END IF;
 actor:=venture_cmd.studio_author(p_subject,p_org);
 IF actor IS NULL THEN RAISE EXCEPTION 'not permitted' USING ERRCODE='42501'; END IF;
 RETURN (
  WITH bounded AS MATERIALIZED(
   SELECT q.quiz_id,sq.title,q.published,coalesce(r.quiz_id,q.quiz_id) AS root_quiz_id,coalesce(r.version,1) AS edition
   FROM venture_data.quizzes q
   JOIN venture_data.studio_quizzes sq USING(org_id,quiz_id)
   JOIN venture_data.course_staff staff USING(org_id,course_id)
   LEFT JOIN venture_data.quiz_published_revisions r ON r.org_id=q.org_id AND r.edition_quiz_id=q.quiz_id
   WHERE q.org_id=p_org AND q.course_id=p_course AND staff.person_id=actor
    AND (p_after_title IS NULL OR (sq.title,q.quiz_id)>(p_after_title,p_after_quiz))
   ORDER BY sq.title,q.quiz_id LIMIT 26
  ), numbered AS(
   SELECT *,row_number() OVER(ORDER BY title,quiz_id) AS position FROM bounded
  )
  SELECT jsonb_build_object(
   'quizzes',coalesce(jsonb_agg(jsonb_build_object('quizId',quiz_id,'title',title,'published',published,'rootQuizId',root_quiz_id,'edition',edition) ORDER BY position) FILTER(WHERE position<=25),'[]'::jsonb),
   'nextAfter',CASE WHEN count(*)>25 THEN (SELECT jsonb_build_object('title',title,'quizId',quiz_id) FROM numbered WHERE position=25) ELSE NULL END
  ) FROM numbered
 );
END
$$;

CREATE FUNCTION venture_cmd.studio_lab_catalog_page(
 p_subject uuid,p_org uuid,p_course uuid,p_after_title text,p_after_lab uuid
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid;
BEGIN
 IF (p_after_title IS NULL)<>(p_after_lab IS NULL) THEN
  RAISE EXCEPTION 'invalid cursor' USING ERRCODE='22023';
 END IF;
 actor:=venture_cmd.studio_author(p_subject,p_org);
 IF actor IS NULL THEN RAISE EXCEPTION 'not permitted' USING ERRCODE='42501'; END IF;
 RETURN (
  WITH bounded AS MATERIALIZED(
   SELECT l.lab_id,l.title,l.instructions,coalesce(r.lab_id,l.lab_id) AS root_lab_id,coalesce(r.version,1) AS edition
   FROM venture_data.text_labs l
   JOIN venture_data.course_staff staff USING(org_id,course_id)
   LEFT JOIN venture_data.lab_published_revisions r ON r.org_id=l.org_id AND r.edition_lab_id=l.lab_id
   WHERE l.org_id=p_org AND l.course_id=p_course AND staff.person_id=actor
    AND (p_after_title IS NULL OR (l.title,l.lab_id)>(p_after_title,p_after_lab))
   ORDER BY l.title,l.lab_id LIMIT 26
  ), numbered AS(
   SELECT *,row_number() OVER(ORDER BY title,lab_id) AS position FROM bounded
  )
  SELECT jsonb_build_object(
   'labs',coalesce(jsonb_agg(jsonb_build_object('labId',lab_id,'title',title,'instructions',instructions,'rootLabId',root_lab_id,'edition',edition) ORDER BY position) FILTER(WHERE position<=25),'[]'::jsonb),
   'nextAfter',CASE WHEN count(*)>25 THEN (SELECT jsonb_build_object('title',title,'labId',lab_id) FROM numbered WHERE position=25) ELSE NULL END
  ) FROM numbered
 );
END
$$;

REVOKE ALL ON FUNCTION venture_cmd.studio_quiz_catalog_page(uuid,uuid,uuid,text,uuid),venture_cmd.studio_lab_catalog_page(uuid,uuid,uuid,text,uuid)
 FROM PUBLIC,anon,authenticated,venture_worker;
GRANT EXECUTE ON FUNCTION venture_cmd.studio_quiz_catalog_page(uuid,uuid,uuid,text,uuid),venture_cmd.studio_lab_catalog_page(uuid,uuid,uuid,text,uuid)
 TO venture_gateway;
COMMENT ON FUNCTION venture_cmd.studio_quiz_catalog_page(uuid,uuid,uuid,text,uuid) IS 'venture synthetic studio quiz catalog cursor page 20270101070000';
COMMENT ON FUNCTION venture_cmd.studio_lab_catalog_page(uuid,uuid,uuid,text,uuid) IS 'venture synthetic studio lab catalog cursor page 20270101070000';

RESET ROLE;
REVOKE CREATE ON SCHEMA venture_cmd FROM venture_author;
GRANT venture_author TO CURRENT_USER WITH INHERIT FALSE,SET FALSE;
COMMIT;
