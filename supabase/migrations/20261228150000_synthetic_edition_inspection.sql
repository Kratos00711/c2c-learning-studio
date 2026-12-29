BEGIN;
SET LOCAL search_path=pg_catalog,pg_temp;
GRANT venture_author TO CURRENT_USER WITH INHERIT FALSE,SET TRUE;
GRANT CREATE ON SCHEMA venture_cmd TO venture_author;
SET LOCAL ROLE venture_author;
CREATE FUNCTION venture_cmd.quiz_revision_edition(p_subject uuid,p_org uuid,p_quiz uuid,p_version int) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE edition uuid; content jsonb;
BEGIN
 IF venture_cmd.lock_quiz_revision_author(p_subject,p_org,p_quiz) IS NULL THEN RAISE EXCEPTION 'not permitted' USING ERRCODE='42501'; END IF;
 IF p_version IS NULL OR p_version<1 THEN RAISE EXCEPTION 'invalid edition' USING ERRCODE='22023'; END IF;
 IF p_version=1 THEN edition:=p_quiz;
 ELSE SELECT r.edition_quiz_id INTO edition FROM venture_data.quiz_published_revisions r WHERE r.org_id=p_org AND r.quiz_id=p_quiz AND r.version=p_version; END IF;
 IF edition IS NULL THEN RETURN NULL; END IF;
 SELECT jsonb_build_object('title',s.title,'prompt',q.prompt,'options',o.labels,'correct',o.correct)
 INTO content FROM venture_data.studio_quizzes s JOIN venture_data.questions q USING(org_id,quiz_id,question_id)
 JOIN venture_secret.answer_keys k USING(org_id,quiz_id,question_id)
 CROSS JOIN LATERAL (SELECT array_agg(opt.label ORDER BY opt.option_id) AS labels,
  array_position(array_agg(opt.option_id ORDER BY opt.option_id),k.correct_option_id)-1 AS correct
  FROM venture_data.options opt WHERE (opt.org_id,opt.quiz_id,opt.question_id)=(q.org_id,q.quiz_id,q.question_id)) o
 WHERE s.org_id=p_org AND s.quiz_id=edition;
 IF content IS NULL THEN RETURN NULL; END IF;
 RETURN jsonb_build_object('quizId',edition,'version',p_version,'content',content);
END $$;
CREATE FUNCTION venture_cmd.lab_revision_edition(p_subject uuid,p_org uuid,p_lab uuid,p_version int) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE edition uuid; content jsonb;
BEGIN
 IF venture_cmd.lock_lab_revision_author(p_subject,p_org,p_lab) IS NULL THEN RAISE EXCEPTION 'not permitted' USING ERRCODE='42501'; END IF;
 IF p_version IS NULL OR p_version<1 THEN RAISE EXCEPTION 'invalid edition' USING ERRCODE='22023'; END IF;
 IF p_version=1 THEN edition:=p_lab;
 ELSE SELECT r.edition_lab_id INTO edition FROM venture_data.lab_published_revisions r WHERE r.org_id=p_org AND r.lab_id=p_lab AND r.version=p_version; END IF;
 IF edition IS NULL THEN RETURN NULL; END IF;
 SELECT jsonb_build_object('title',l.title,'instructions',l.instructions,'language',coalesce(s.language,'text'),
  'starterCode',coalesce(s.starter_code,''),'cases',coalesce((SELECT jsonb_agg(item-'position' ORDER BY n)
   FROM jsonb_array_elements(venture_cmd.studio_lab_test_cases(p_subject,p_org,edition)) WITH ORDINALITY a(item,n)),'[]'::jsonb))
 INTO content FROM venture_data.text_labs l LEFT JOIN venture_data.lab_starters s USING(org_id,lab_id)
 WHERE l.org_id=p_org AND l.lab_id=edition;
 IF content IS NULL THEN RETURN NULL; END IF;
 RETURN jsonb_build_object('labId',edition,'version',p_version,'content',content);
END $$;
REVOKE ALL ON FUNCTION venture_cmd.quiz_revision_edition(uuid,uuid,uuid,int),venture_cmd.lab_revision_edition(uuid,uuid,uuid,int) FROM PUBLIC,anon,authenticated,venture_worker;
GRANT EXECUTE ON FUNCTION venture_cmd.quiz_revision_edition(uuid,uuid,uuid,int),venture_cmd.lab_revision_edition(uuid,uuid,uuid,int) TO venture_gateway;
COMMENT ON FUNCTION venture_cmd.quiz_revision_edition(uuid,uuid,uuid,int) IS 'venture synthetic edition inspection 20261228150000';
RESET ROLE;
REVOKE CREATE ON SCHEMA venture_cmd FROM venture_author;
GRANT venture_author TO CURRENT_USER WITH INHERIT FALSE,SET FALSE;
COMMIT;
