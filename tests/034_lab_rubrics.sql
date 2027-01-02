BEGIN;
SELECT plan(31);
\set org '69000000-0000-4000-8000-000000000001'
\set other '69000000-0000-4000-8000-000000000002'
\set course '69000000-0000-4000-8000-000000000003'
\set author '69000000-0000-4000-8000-000000000011'
\set learner '69000000-0000-4000-8000-000000000012'
\set criterion1 '69000000-0000-4000-8000-000000000041'
\set criterion2 '69000000-0000-4000-8000-000000000042'
INSERT INTO venture_data.organizations(org_id) VALUES(:'org'),(:'other');
INSERT INTO venture_data.people(person_id,auth_subject,eligible_until) VALUES(:'author',:'author',now()+interval '1 day'),(:'learner',:'learner',now()+interval '1 day');
INSERT INTO venture_data.org_members(org_id,person_id,can_author) VALUES(:'org',:'author',true);
INSERT INTO venture_data.courses(org_id,course_id,title) VALUES(:'org',:'course','Rubric course');
INSERT INTO venture_data.course_staff(org_id,course_id,person_id,can_grade) VALUES(:'org',:'course',:'author',true);
INSERT INTO venture_data.enrollments(org_id,course_id,person_id) VALUES(:'org',:'course',:'learner');
SELECT venture_cmd.create_code_lab(:'author',:'org',:'course','Rubric lab','Show your work','python','print(1)') AS lab \gset
SELECT ok((SELECT relforcerowsecurity FROM pg_class WHERE oid='venture_data.lab_rubric_criteria'::regclass),'rubric criteria force row security');
SELECT ok(NOT has_table_privilege('venture_gateway','venture_data.lab_rubric_criteria','SELECT'),'gateway cannot query rubric rows directly');
SELECT ok(NOT has_table_privilege('venture_author','venture_data.lab_rubric_criteria','UPDATE'),'published criteria cannot be updated');
SELECT ok(NOT has_table_privilege('venture_author','venture_data.lab_rubric_criteria','DELETE'),'published criteria cannot be deleted');
SELECT is(jsonb_array_length(venture_cmd.studio_lab_starter(:'author',:'org',:'lab')->'rubric'),0,'new lab starts without a rubric');
SELECT is((venture_cmd.lab_revision_state(:'author',:'org',:'lab')->'published'->'rubric'),'[]'::jsonb,'edition one has an empty rubric');
SELECT venture_cmd.save_lab_revision_draft(:'author',:'org',:'lab',0,
 jsonb_build_object('title','Rubric lab','instructions','Show your work','language','python','starterCode','print(1)','cases','[]'::jsonb,
 'rubric',jsonb_build_array(jsonb_build_object('id',:'criterion1','label','Correctness','description','Meets the requirements','maxPoints',70),jsonb_build_object('id',:'criterion2','label','Clarity','description','Readable and explained','maxPoints',30)))) AS saved \gset
SELECT is(:'saved'::int,1,'rubric draft is saved as one shared revision');
SELECT venture_cmd.publish_lab_revision(:'author',:'org',:'lab',1,gen_random_uuid()) AS publication \gset
SELECT is(:'publication'::jsonb->>'version','2','rubric publication creates a versioned edition');
SELECT is(jsonb_array_length(venture_cmd.student_lab_starter(:'learner',:'org',(:'publication'::jsonb->>'labId')::uuid)->'rubric'),2,'enrolled student receives the published rubric');
SELECT is((venture_cmd.student_lab_starter(:'learner',:'org',(:'publication'::jsonb->>'labId')::uuid)->'rubric'->0->>'maxPoints')::int,70,'student rubric retains criterion points');
SELECT is(jsonb_array_length(venture_cmd.lab_revision_edition(:'author',:'org',:'lab',2)->'content'->'rubric'),2,'immutable edition inspection retains its rubric');
SELECT is(venture_cmd.student_lab_starter(:'learner',:'other',(:'publication'::jsonb->>'labId')::uuid),NULL::jsonb,'student cannot load another tenant rubric');
SELECT venture_cmd.submit_text_lab(:'learner',:'org',(:'publication'::jsonb->>'labId')::uuid,'print(1)') AS submission \gset
SELECT throws_ok(format('SELECT venture_cmd.review_text_lab(%L,%L,%L,99,%L)',:'author',:'org',:'submission','numeric bypass'),'22023','rubric review required','legacy numeric review cannot bypass the rubric');
SELECT throws_ok(format('SELECT venture_cmd.review_text_lab_with_rubric(%L,%L,%L,%L::jsonb,%L)',:'author',:'other',:'submission','[]','denied'),'42501','not permitted','another tenant cannot score this submission');
SELECT throws_ok(format('SELECT venture_cmd.review_text_lab_with_rubric(%L,%L,%L,%L::jsonb,%L)',:'author',:'org',:'submission',jsonb_build_array(jsonb_build_object('criterionId',:'criterion1','score',70))::text,'missing'),'22023','invalid rubric score','incomplete rubric scores are rejected');
SELECT throws_ok(format('SELECT venture_cmd.review_text_lab_with_rubric(%L,%L,%L,%L::jsonb,%L)',:'author',:'org',:'submission',jsonb_build_array(jsonb_build_object('criterionId',:'criterion1','score',71),jsonb_build_object('criterionId',:'criterion2','score',30))::text,'too high'),'22023','invalid rubric score','criterion score cannot exceed its maximum');
SELECT throws_ok(format('SELECT venture_cmd.review_text_lab_with_rubric(%L,%L,%L,%L::jsonb,%L)',:'author',:'org',:'submission',jsonb_build_array(jsonb_build_object('criterionId',:'criterion1','score',30),jsonb_build_object('criterionId',:'criterion1','score',20))::text,'duplicate'),'22023','invalid rubric score','duplicate criterion scores are rejected');
SELECT venture_cmd.review_text_lab_with_rubric(:'author',:'org',:'submission',jsonb_build_array(jsonb_build_object('criterionId',:'criterion1','score',60),jsonb_build_object('criterionId',:'criterion2','score',24)),'Good work.') AS review \gset
SELECT is((:'review'::jsonb->>'score')::int,84,'server calculates total from rubric scores');
SELECT is(jsonb_array_length(:'review'::jsonb->'rubricScores'),2,'review stores an immutable criterion snapshot');
SELECT is(venture_cmd.review_text_lab_with_rubric(:'author',:'org',:'submission',jsonb_build_array(jsonb_build_object('criterionId',:'criterion1','score',60),jsonb_build_object('criterionId',:'criterion2','score',24)),'Good work.'),:'review'::jsonb,'identical rubric review retry is idempotent');
SELECT throws_ok(format('SELECT venture_cmd.review_text_lab_with_rubric(%L,%L,%L,%L::jsonb,%L)',:'author',:'org',:'submission',jsonb_build_array(jsonb_build_object('criterionId',:'criterion1','score',59),jsonb_build_object('criterionId',:'criterion2','score',25))::text,'Changed'),'55000','review already final','changed review retry cannot rewrite feedback');
SELECT is(jsonb_array_length(venture_cmd.student_lab_grade_page(:'learner',:'org',NULL)->'grades'),0,'student cannot see rubric scores before release');
SELECT is((SELECT item->'rubric'->0->>'label' FROM jsonb_array_elements(venture_cmd.lab_review_search_page_v2(:'author',:'org',:'course',NULL,'all','')->'submissions') item WHERE item->>'submissionId'=:'submission'),'Correctness','review queue includes the published rubric');
SELECT is(jsonb_array_length((SELECT item->'rubricScores' FROM jsonb_array_elements(venture_cmd.lab_review_search_page_v2(:'author',:'org',:'course',NULL,'all','')->'submissions') item WHERE item->>'submissionId'=:'submission')),2,'review queue exposes saved criterion scores to assigned staff');
SELECT is(venture_cmd.release_lab_grade(:'author',:'org',:'submission'),'released','reviewer releases the rubric grade through the existing lifecycle');
SELECT is((venture_cmd.student_lab_grade_page(:'learner',:'org',NULL)->'grades'->0->>'score')::int,84,'released grade total matches rubric sum');
SELECT is(jsonb_array_length(venture_cmd.student_lab_grade_page(:'learner',:'org',NULL)->'grades'->0->'rubricScores'),2,'released student grade includes criterion breakdown');
SELECT is((venture_cmd.student_lab_grade_page(:'learner',:'org',NULL)->'grades'->0->'rubricScores'->1->>'score')::int,24,'student breakdown preserves each awarded score');
SELECT ok(NOT has_function_privilege('authenticated','venture_cmd.review_text_lab_with_rubric(uuid,uuid,uuid,jsonb,text)','EXECUTE'),'authenticated SQL cannot bypass the gateway');
SELECT ok(NOT has_table_privilege('venture_gateway','venture_data.lab_reviews','SELECT'),'gateway cannot read unreleased review rows');
SELECT ok(NOT has_table_privilege('venture_lab_reviewer','venture_data.lab_reviews','UPDATE'),'reviewer cannot rewrite a saved score');
SELECT * FROM finish();
ROLLBACK;
