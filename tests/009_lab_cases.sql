BEGIN;
SELECT plan(33);
INSERT INTO venture_data.organizations(org_id,active) VALUES('62000000-0000-4000-8000-000000000001',true),('62000000-0000-4000-8000-000000000002',true);
INSERT INTO venture_data.people(person_id,auth_subject,active,eligible_until) VALUES
 ('62000000-0000-4000-8000-000000000011','62000000-0000-4000-8000-000000000021',true,now()+interval '1 day'),
 ('62000000-0000-4000-8000-000000000012','62000000-0000-4000-8000-000000000022',true,now()+interval '1 day'),
 ('62000000-0000-4000-8000-000000000013','62000000-0000-4000-8000-000000000023',true,now()+interval '1 day'),
 ('62000000-0000-4000-8000-000000000014','62000000-0000-4000-8000-000000000024',true,now()+interval '1 day');
INSERT INTO venture_data.org_members(org_id,person_id,active,can_author) VALUES
 ('62000000-0000-4000-8000-000000000001','62000000-0000-4000-8000-000000000011',true,true),
 ('62000000-0000-4000-8000-000000000001','62000000-0000-4000-8000-000000000012',true,true);
INSERT INTO venture_data.courses(org_id,course_id,title) VALUES
 ('62000000-0000-4000-8000-000000000001','62000000-0000-4000-8000-000000000031','Assigned'),
 ('62000000-0000-4000-8000-000000000001','62000000-0000-4000-8000-000000000032','Unassigned');
INSERT INTO venture_data.course_staff(org_id,course_id,person_id) VALUES
 ('62000000-0000-4000-8000-000000000001','62000000-0000-4000-8000-000000000031','62000000-0000-4000-8000-000000000011'),
 ('62000000-0000-4000-8000-000000000001','62000000-0000-4000-8000-000000000032','62000000-0000-4000-8000-000000000012');
INSERT INTO venture_data.enrollments(org_id,course_id,person_id,active) VALUES
 ('62000000-0000-4000-8000-000000000001','62000000-0000-4000-8000-000000000031','62000000-0000-4000-8000-000000000013',true);
INSERT INTO venture_data.text_labs(org_id,course_id,lab_id,title,instructions) VALUES
 ('62000000-0000-4000-8000-000000000001','62000000-0000-4000-8000-000000000031','62000000-0000-4000-8000-000000000041','Legacy','Instructions');

SELECT ok(NOT has_function_privilege('anon','venture_cmd.student_lab_sample_cases(uuid,uuid,uuid)','EXECUTE'),'anon cannot invoke sample cases');
SELECT ok(NOT has_function_privilege('authenticated','venture_cmd.studio_lab_test_cases(uuid,uuid,uuid)','EXECUTE'),'authenticated client cannot invoke staff cases');
SELECT ok(NOT has_table_privilege('venture_gateway','venture_data.lab_test_cases','SELECT'),'gateway cannot directly read cases');
SELECT ok(NOT pg_has_role('venture_gateway','venture_lab_student','SET'),'gateway cannot assume the learner owner role');
SELECT ok(NOT has_table_privilege('venture_author','venture_data.lab_test_cases','UPDATE'),'published cases cannot be edited in place');
SET LOCAL ROLE venture_gateway;
SELECT throws_ok('SELECT venture_cmd.create_code_lab_with_cases(''62000000-0000-4000-8000-000000000021'',''62000000-0000-4000-8000-000000000001'',''62000000-0000-4000-8000-000000000031'',''Lab'',''Instructions'',''python'','''',''{}''::jsonb)','22023','invalid input','non-array cases rejected');
SELECT throws_ok('SELECT venture_cmd.create_code_lab_with_cases(''62000000-0000-4000-8000-000000000021'',''62000000-0000-4000-8000-000000000001'',''62000000-0000-4000-8000-000000000031'',''Lab'',''Instructions'',''python'','''',''[]''::jsonb)','22023','invalid input','empty cases rejected by case-bearing command');
SELECT throws_ok('SELECT venture_cmd.create_code_lab_with_cases(''62000000-0000-4000-8000-000000000021'',''62000000-0000-4000-8000-000000000001'',''62000000-0000-4000-8000-000000000031'',''Lab'',''Instructions'',''python'','''',(SELECT jsonb_agg(jsonb_build_object(''label'',''x'',''input'','''',''expected'','''',''visibility'',''sample'')) FROM generate_series(1,21)))','22023','invalid input','more than 20 cases rejected');
SELECT throws_ok('SELECT venture_cmd.create_code_lab_with_cases(''62000000-0000-4000-8000-000000000021'',''62000000-0000-4000-8000-000000000001'',''62000000-0000-4000-8000-000000000031'',''Lab'',''Instructions'',''python'','''',''[{"label":"x","input":"","expected":"","visibility":"sample","extra":1}]''::jsonb)','22023','invalid input','extra case keys rejected');
SELECT throws_ok('SELECT venture_cmd.create_code_lab_with_cases(''62000000-0000-4000-8000-000000000021'',''62000000-0000-4000-8000-000000000001'',''62000000-0000-4000-8000-000000000031'',''Lab'',''Instructions'',''python'','''',''[{"label":"x","input":null,"expected":"","visibility":"sample"}]''::jsonb)','22023','invalid input','null input rejected');
SELECT throws_ok('SELECT venture_cmd.create_code_lab_with_cases(''62000000-0000-4000-8000-000000000021'',''62000000-0000-4000-8000-000000000001'',''62000000-0000-4000-8000-000000000031'',''Lab'',''Instructions'',''python'','''',''[{"label":" ","input":"","expected":"","visibility":"sample"}]''::jsonb)','22023','invalid input','blank label rejected');
SELECT throws_ok('SELECT venture_cmd.create_code_lab_with_cases(''62000000-0000-4000-8000-000000000021'',''62000000-0000-4000-8000-000000000001'',''62000000-0000-4000-8000-000000000031'',''Lab'',''Instructions'',''python'','''',jsonb_build_array(jsonb_build_object(''label'',''x'',''input'',repeat(''é'',2049),''expected'','''',''visibility'',''sample'')))','22023','invalid input','case UTF-8 byte limit enforced');
SELECT throws_ok('SELECT venture_cmd.create_code_lab_with_cases(''62000000-0000-4000-8000-000000000021'',''62000000-0000-4000-8000-000000000001'',''62000000-0000-4000-8000-000000000031'',''Lab'',''Instructions'',''python'','''',(SELECT jsonb_agg(jsonb_build_object(''label'',''x'',''input'',repeat(''x'',4096),''expected'','''',''visibility'',''sample'')) FROM generate_series(1,9)))','22023','invalid input','combined case byte limit enforced');
SELECT throws_ok('SELECT venture_cmd.create_code_lab_with_cases(''62000000-0000-4000-8000-000000000021'',''62000000-0000-4000-8000-000000000001'',''62000000-0000-4000-8000-000000000031'',''Lab'',''Instructions'',''python'','''',''[{"label":"x","input":"","expected":"","visibility":"unknown"}]''::jsonb)','22023','invalid input','invalid visibility rejected');
SELECT throws_ok('SELECT venture_cmd.create_code_lab_with_cases(''62000000-0000-4000-8000-000000000023'',''62000000-0000-4000-8000-000000000001'',''62000000-0000-4000-8000-000000000031'',''Lab'',''Instructions'',''python'','''',''[{"label":"x","input":"","expected":"","visibility":"sample"}]''::jsonb)','42501','not permitted','student cannot publish cases');
SELECT throws_ok('SELECT venture_cmd.create_code_lab_with_cases(''62000000-0000-4000-8000-000000000022'',''62000000-0000-4000-8000-000000000001'',''62000000-0000-4000-8000-000000000031'',''Lab'',''Instructions'',''python'','''',''[{"label":"x","input":"","expected":"","visibility":"sample"}]''::jsonb)','42501','not permitted','unassigned author cannot publish cases');
RESET ROLE;
SELECT is((SELECT count(*)::int FROM venture_data.text_labs WHERE org_id='62000000-0000-4000-8000-000000000001'),1,'failed publications leave no partial lab');
SET LOCAL ROLE venture_gateway;
SELECT lives_ok('SELECT venture_cmd.create_code_lab_with_cases(''62000000-0000-4000-8000-000000000021'',''62000000-0000-4000-8000-000000000001'',''62000000-0000-4000-8000-000000000031'',''Limit lab'',''Instructions'',''python'','''',(SELECT jsonb_agg(jsonb_build_object(''label'',''x'',''input'',repeat(''x'',4096),''expected'','''',''visibility'',''sample'')) FROM generate_series(1,8)))','exact combined case byte limit accepted');
SELECT venture_cmd.create_code_lab_with_cases('62000000-0000-4000-8000-000000000021','62000000-0000-4000-8000-000000000001','62000000-0000-4000-8000-000000000031','Cases lab','Instructions','python','pass',jsonb_build_array(
 jsonb_build_object('label','Hidden','input','secret input','expected','secret output','visibility','private'),
 jsonb_build_object('label','Example','input',E'hello\n','expected',E'world\n','visibility','sample'))) AS lab_id \gset
SELECT ok(:'lab_id'::uuid IS NOT NULL,'assigned author publishes lab and cases atomically');
SELECT is(jsonb_array_length(venture_cmd.studio_lab_test_cases('62000000-0000-4000-8000-000000000021','62000000-0000-4000-8000-000000000001',:'lab_id'::uuid)),2,'author reads both published cases');
SELECT is(venture_cmd.studio_lab_test_cases('62000000-0000-4000-8000-000000000021','62000000-0000-4000-8000-000000000001',:'lab_id'::uuid)->0->>'expected','secret output','assigned author reads private case');
SELECT is(jsonb_array_length(venture_cmd.student_lab_sample_cases('62000000-0000-4000-8000-000000000023','62000000-0000-4000-8000-000000000001',:'lab_id'::uuid)),1,'student receives one sample case');
SELECT is(venture_cmd.student_lab_sample_cases('62000000-0000-4000-8000-000000000023','62000000-0000-4000-8000-000000000001',:'lab_id'::uuid),jsonb_build_array(jsonb_build_object('label','Example','input',E'hello\n','expected',E'world\n')),'student sample contains no private case or positions');
RESET ROLE;
SET LOCAL ROLE venture_lab_student;
SELECT is((SELECT count(*)::int FROM venture_data.lab_test_cases WHERE org_id='62000000-0000-4000-8000-000000000001' AND visibility='private'),0,'learner RLS independently hides private cases');
RESET ROLE;
SET LOCAL ROLE venture_gateway;
SELECT is(venture_cmd.student_lab_sample_cases('62000000-0000-4000-8000-000000000023','62000000-0000-4000-8000-000000000002',:'lab_id'::uuid),NULL::jsonb,'sample cases are tenant isolated');
SELECT is(venture_cmd.student_lab_sample_cases('62000000-0000-4000-8000-000000000024','62000000-0000-4000-8000-000000000001',:'lab_id'::uuid),NULL::jsonb,'unenrolled student cannot read sample');
SELECT is(venture_cmd.studio_lab_test_cases('62000000-0000-4000-8000-000000000022','62000000-0000-4000-8000-000000000001',:'lab_id'::uuid),NULL::jsonb,'unassigned author cannot read cases');
SELECT is(venture_cmd.studio_lab_test_cases('62000000-0000-4000-8000-000000000021','62000000-0000-4000-8000-000000000001','62000000-0000-4000-8000-000000000041'),'[]'::jsonb,'legacy lab has no author cases');
SELECT is(venture_cmd.student_lab_sample_cases('62000000-0000-4000-8000-000000000023','62000000-0000-4000-8000-000000000001','62000000-0000-4000-8000-000000000041'),'[]'::jsonb,'legacy lab has no student cases');
SELECT is(venture_cmd.student_lab_starter('62000000-0000-4000-8000-000000000023','62000000-0000-4000-8000-000000000001',:'lab_id'::uuid)->>'starterCode','pass','case publication preserves starter');
RESET ROLE;
UPDATE venture_data.organizations SET active=false WHERE org_id='62000000-0000-4000-8000-000000000001';
SET LOCAL ROLE venture_gateway;
SELECT is(venture_cmd.student_lab_sample_cases('62000000-0000-4000-8000-000000000023','62000000-0000-4000-8000-000000000001',:'lab_id'::uuid),NULL::jsonb,'suspended organisation hides samples');
RESET ROLE;
UPDATE venture_data.organizations SET active=true WHERE org_id='62000000-0000-4000-8000-000000000001';
UPDATE venture_data.org_members SET can_author=false WHERE person_id='62000000-0000-4000-8000-000000000011';
SET LOCAL ROLE venture_gateway;
SELECT is(venture_cmd.studio_lab_test_cases('62000000-0000-4000-8000-000000000021','62000000-0000-4000-8000-000000000001',:'lab_id'::uuid),NULL::jsonb,'revoked author cannot read cases');
RESET ROLE;
UPDATE venture_data.enrollments SET active=false WHERE person_id='62000000-0000-4000-8000-000000000013';
SET LOCAL ROLE venture_gateway;
SELECT is(venture_cmd.student_lab_sample_cases('62000000-0000-4000-8000-000000000023','62000000-0000-4000-8000-000000000001',:'lab_id'::uuid),NULL::jsonb,'revoked enrollment hides samples');
RESET ROLE;
SELECT * FROM finish();
ROLLBACK;
