BEGIN;
SELECT plan(28);
INSERT INTO venture_data.organizations(org_id,active) VALUES('61000000-0000-4000-8000-000000000001',true),('61000000-0000-4000-8000-000000000002',true);
INSERT INTO venture_data.people(person_id,auth_subject,active,eligible_until) VALUES
 ('61000000-0000-4000-8000-000000000011','61000000-0000-4000-8000-000000000021',true,now()+interval '1 day'),
 ('61000000-0000-4000-8000-000000000012','61000000-0000-4000-8000-000000000022',true,now()+interval '1 day'),
 ('61000000-0000-4000-8000-000000000013','61000000-0000-4000-8000-000000000023',true,now()+interval '1 day'),
 ('61000000-0000-4000-8000-000000000014','61000000-0000-4000-8000-000000000024',true,now()+interval '1 day');
INSERT INTO venture_data.org_members(org_id,person_id,active,can_author) VALUES
 ('61000000-0000-4000-8000-000000000001','61000000-0000-4000-8000-000000000011',true,true),
 ('61000000-0000-4000-8000-000000000001','61000000-0000-4000-8000-000000000012',true,true);
INSERT INTO venture_data.courses(org_id,course_id,title) VALUES
 ('61000000-0000-4000-8000-000000000001','61000000-0000-4000-8000-000000000031','Assigned'),
 ('61000000-0000-4000-8000-000000000001','61000000-0000-4000-8000-000000000032','Unassigned');
INSERT INTO venture_data.course_staff(org_id,course_id,person_id) VALUES
 ('61000000-0000-4000-8000-000000000001','61000000-0000-4000-8000-000000000031','61000000-0000-4000-8000-000000000011'),
 ('61000000-0000-4000-8000-000000000001','61000000-0000-4000-8000-000000000032','61000000-0000-4000-8000-000000000012');
INSERT INTO venture_data.enrollments(org_id,course_id,person_id,active) VALUES
 ('61000000-0000-4000-8000-000000000001','61000000-0000-4000-8000-000000000031','61000000-0000-4000-8000-000000000013',true);
INSERT INTO venture_data.text_labs(org_id,course_id,lab_id,title,instructions) VALUES
 ('61000000-0000-4000-8000-000000000001','61000000-0000-4000-8000-000000000031','61000000-0000-4000-8000-000000000041','Legacy','Instructions');

SELECT ok(NOT has_function_privilege('anon','venture_cmd.student_lab_starter(uuid,uuid,uuid)','EXECUTE'),'anon cannot read starter directly');
SELECT ok(NOT has_function_privilege('authenticated','venture_cmd.create_code_lab(uuid,uuid,uuid,text,text,text,text)','EXECUTE'),'authenticated client cannot publish directly');
SELECT ok(NOT has_table_privilege('venture_gateway','venture_data.lab_starters','SELECT'),'gateway cannot read starter table');
SELECT ok(NOT has_table_privilege('venture_author','venture_data.lab_starters','UPDATE'),'published starter cannot be edited by author role');
SET LOCAL ROLE venture_gateway;
SELECT throws_ok('SELECT venture_cmd.create_code_lab(''61000000-0000-4000-8000-000000000021'',''61000000-0000-4000-8000-000000000001'',''61000000-0000-4000-8000-000000000031'',''Lab'',''Instructions'',''ruby'',''x'')','22023','invalid input','unsupported language rejected');
SELECT throws_ok('SELECT venture_cmd.create_code_lab(''61000000-0000-4000-8000-000000000021'',''61000000-0000-4000-8000-000000000001'',''61000000-0000-4000-8000-000000000031'',''Lab'',''Instructions'',''python'',repeat(''x'',65537))','22023','invalid input','oversized starter rejected');
SELECT throws_ok('SELECT venture_cmd.create_code_lab(''61000000-0000-4000-8000-000000000021'',''61000000-0000-4000-8000-000000000001'',''61000000-0000-4000-8000-000000000031'',''Lab'',''Instructions'',''python'',repeat(''é'',32769))','22023','invalid input','multibyte starter respects byte limit');
SELECT throws_ok('SELECT venture_cmd.create_code_lab(''61000000-0000-4000-8000-000000000023'',''61000000-0000-4000-8000-000000000001'',''61000000-0000-4000-8000-000000000031'',''Lab'',''Instructions'',''python'',''x'')','42501','not permitted','student cannot publish lab');
SELECT throws_ok('SELECT venture_cmd.create_code_lab(''61000000-0000-4000-8000-000000000022'',''61000000-0000-4000-8000-000000000001'',''61000000-0000-4000-8000-000000000031'',''Lab'',''Instructions'',''python'',''x'')','42501','not permitted','unassigned author cannot publish lab');
RESET ROLE;
SELECT is((SELECT count(*)::int FROM venture_data.text_labs WHERE org_id='61000000-0000-4000-8000-000000000001'),1,'failed publications leave no partial lab');
SET LOCAL ROLE venture_gateway;
SELECT lives_ok('SELECT venture_cmd.create_code_lab(''61000000-0000-4000-8000-000000000021'',''61000000-0000-4000-8000-000000000001'',''61000000-0000-4000-8000-000000000031'',''Limit lab'',''Instructions'',''python'',repeat(''é'',32768))','exactly 65536 UTF-8 bytes is accepted');
SELECT venture_cmd.create_code_lab('61000000-0000-4000-8000-000000000021','61000000-0000-4000-8000-000000000001','61000000-0000-4000-8000-000000000031','Code lab','Instructions','python',E'  print("नमस्ते")\n') AS lab_id \gset
SELECT ok(:'lab_id'::uuid IS NOT NULL,'assigned author publishes starter atomically');
SELECT is(venture_cmd.studio_lab_starter('61000000-0000-4000-8000-000000000021','61000000-0000-4000-8000-000000000001',:'lab_id'::uuid)->>'language','python','assigned author reads language');
SELECT is(venture_cmd.studio_lab_starter('61000000-0000-4000-8000-000000000021','61000000-0000-4000-8000-000000000001',:'lab_id'::uuid)->>'starterCode',E'  print("नमस्ते")\n','author reads exact starter');
SELECT is(venture_cmd.student_lab_starter('61000000-0000-4000-8000-000000000023','61000000-0000-4000-8000-000000000001',:'lab_id'::uuid)->>'language','python','enrolled student reads language');
SELECT is(venture_cmd.student_lab_starter('61000000-0000-4000-8000-000000000023','61000000-0000-4000-8000-000000000001',:'lab_id'::uuid)->>'starterCode',E'  print("नमस्ते")\n','enrolled student reads exact starter');
SELECT is(venture_cmd.student_lab_starter('61000000-0000-4000-8000-000000000023','61000000-0000-4000-8000-000000000002',:'lab_id'::uuid),NULL::jsonb,'starter is tenant isolated');
SELECT is(venture_cmd.student_lab_starter('61000000-0000-4000-8000-000000000024','61000000-0000-4000-8000-000000000001',:'lab_id'::uuid),NULL::jsonb,'unenrolled student cannot read starter');
SELECT is(venture_cmd.studio_lab_starter('61000000-0000-4000-8000-000000000021','61000000-0000-4000-8000-000000000002',:'lab_id'::uuid),NULL::jsonb,'author starter read is tenant isolated');
SELECT is(venture_cmd.studio_lab_starter('61000000-0000-4000-8000-000000000022','61000000-0000-4000-8000-000000000001',:'lab_id'::uuid),NULL::jsonb,'unassigned author cannot read starter');
SELECT is(venture_cmd.student_lab_starter('61000000-0000-4000-8000-000000000023','61000000-0000-4000-8000-000000000001','61000000-0000-4000-8000-000000000041'),jsonb_build_object('language','text','starterCode',''),'legacy lab has empty plain-text starter');
SELECT is((venture_cmd.student_lab_draft('61000000-0000-4000-8000-000000000023','61000000-0000-4000-8000-000000000001',:'lab_id'::uuid)->>'version')::int,0,'reading starter does not create draft');
SELECT is(venture_cmd.save_lab_draft('61000000-0000-4000-8000-000000000023','61000000-0000-4000-8000-000000000001',:'lab_id'::uuid,'My source',0)->>'content','My source','student can save separate draft');
SELECT is(venture_cmd.student_lab_draft('61000000-0000-4000-8000-000000000023','61000000-0000-4000-8000-000000000001',:'lab_id'::uuid)->>'content','My source','student draft is preserved');
RESET ROLE;
UPDATE venture_data.enrollments SET active=false WHERE person_id='61000000-0000-4000-8000-000000000013';
SET LOCAL ROLE venture_gateway;
SELECT is(venture_cmd.student_lab_starter('61000000-0000-4000-8000-000000000023','61000000-0000-4000-8000-000000000001',:'lab_id'::uuid),NULL::jsonb,'enrollment revocation hides starter');
RESET ROLE;
UPDATE venture_data.enrollments SET active=true WHERE person_id='61000000-0000-4000-8000-000000000013';
UPDATE venture_data.org_members SET can_author=false WHERE person_id='61000000-0000-4000-8000-000000000011';
SET LOCAL ROLE venture_gateway;
SELECT is(venture_cmd.studio_lab_starter('61000000-0000-4000-8000-000000000021','61000000-0000-4000-8000-000000000001',:'lab_id'::uuid),NULL::jsonb,'author revocation hides starter');
RESET ROLE;
UPDATE venture_data.organizations SET active=false WHERE org_id='61000000-0000-4000-8000-000000000001';
SET LOCAL ROLE venture_gateway;
SELECT is(venture_cmd.student_lab_starter('61000000-0000-4000-8000-000000000023','61000000-0000-4000-8000-000000000001',:'lab_id'::uuid),NULL::jsonb,'suspended organisation hides starter');
RESET ROLE;
UPDATE venture_data.organizations SET active=true WHERE org_id='61000000-0000-4000-8000-000000000001';
SET LOCAL ROLE venture_gateway;
SELECT is(venture_cmd.student_lab_draft('61000000-0000-4000-8000-000000000023','61000000-0000-4000-8000-000000000001',:'lab_id'::uuid)->>'content','My source','lifecycle changes do not replace saved work');
RESET ROLE;
SELECT * FROM finish();
ROLLBACK;
