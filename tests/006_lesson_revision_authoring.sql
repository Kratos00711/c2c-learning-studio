BEGIN;
SELECT plan(71);
INSERT INTO venture_data.organizations(org_id,active) VALUES('59000000-0000-4000-8000-000000000001',true),('59000000-0000-4000-8000-000000000002',true);
INSERT INTO venture_data.people(person_id,auth_subject,active,eligible_until) VALUES
 ('59000000-0000-4000-8000-000000000011','59000000-0000-4000-8000-000000000021',true,now()+interval '1 day'),
 ('59000000-0000-4000-8000-000000000012','59000000-0000-4000-8000-000000000022',true,now()+interval '1 day'),
 ('59000000-0000-4000-8000-000000000013','59000000-0000-4000-8000-000000000023',true,now()+interval '1 day');
INSERT INTO venture_data.org_members(org_id,person_id,active,can_author) VALUES
 ('59000000-0000-4000-8000-000000000001','59000000-0000-4000-8000-000000000011',true,true),
 ('59000000-0000-4000-8000-000000000001','59000000-0000-4000-8000-000000000012',true,true);
INSERT INTO venture_data.courses(org_id,course_id,title) VALUES
 ('59000000-0000-4000-8000-000000000001','59000000-0000-4000-8000-000000000031','Assigned'),
 ('59000000-0000-4000-8000-000000000001','59000000-0000-4000-8000-000000000032','Unassigned');
INSERT INTO venture_data.course_staff(org_id,course_id,person_id) VALUES
 ('59000000-0000-4000-8000-000000000001','59000000-0000-4000-8000-000000000031','59000000-0000-4000-8000-000000000011'),
 ('59000000-0000-4000-8000-000000000001','59000000-0000-4000-8000-000000000032','59000000-0000-4000-8000-000000000012');
INSERT INTO venture_data.enrollments(org_id,course_id,person_id,active) VALUES
 ('59000000-0000-4000-8000-000000000001','59000000-0000-4000-8000-000000000031','59000000-0000-4000-8000-000000000013',true);
INSERT INTO venture_data.course_lessons(org_id,course_id,lesson_id,title,content) VALUES
 ('59000000-0000-4000-8000-000000000001','59000000-0000-4000-8000-000000000031','59000000-0000-4000-8000-000000000041','Original','Original content');

SELECT ok(NOT has_function_privilege('anon','venture_cmd.lesson_revision_state(uuid,uuid,uuid)','EXECUTE'),'anon cannot read revision drafts');
SELECT ok(NOT has_function_privilege('authenticated','venture_cmd.save_lesson_revision_draft(uuid,uuid,uuid,integer,integer,text,text)','EXECUTE'),'authenticated client cannot save drafts directly');
SELECT ok(NOT has_table_privilege('venture_gateway','venture_data.lesson_revision_drafts','SELECT'),'gateway cannot read draft table directly');
SELECT ok(NOT has_table_privilege('venture_author','venture_data.lesson_published_revisions','UPDATE'),'author role cannot mutate a published revision');
SELECT ok(NOT has_table_privilege('venture_author','venture_audit.lesson_revision_events','DELETE'),'revision audit is append-only');
SELECT ok(NOT has_function_privilege('venture_gateway','venture_cmd.lock_lesson_revision_author(uuid,uuid,uuid)','EXECUTE'),'gateway cannot call internal revision helper');
SELECT ok(NOT has_function_privilege('anon','venture_cmd.lesson_revision_history(uuid,uuid,uuid)','EXECUTE'),'anon cannot call revision history');
SELECT ok(NOT has_function_privilege('authenticated','venture_cmd.lesson_revision_history(uuid,uuid,uuid)','EXECUTE'),'authenticated client cannot call history directly');
SET LOCAL ROLE venture_gateway;
SELECT is(jsonb_array_length(venture_cmd.lesson_revision_history('59000000-0000-4000-8000-000000000021','59000000-0000-4000-8000-000000000001','59000000-0000-4000-8000-000000000041')),1,'history begins with one version');
SELECT is(venture_cmd.lesson_revision_history('59000000-0000-4000-8000-000000000021','59000000-0000-4000-8000-000000000001','59000000-0000-4000-8000-000000000041')->0->>'title','Original','history includes original title');
SELECT throws_ok('SELECT venture_cmd.lesson_revision_history(''59000000-0000-4000-8000-000000000023'',''59000000-0000-4000-8000-000000000001'',''59000000-0000-4000-8000-000000000041'')','42501','not permitted','student cannot inspect author history');
SELECT throws_ok('SELECT venture_cmd.lesson_revision_history(''59000000-0000-4000-8000-000000000021'',''59000000-0000-4000-8000-000000000002'',''59000000-0000-4000-8000-000000000041'')','42501','not permitted','history is tenant isolated');
SELECT throws_ok('SELECT venture_cmd.lesson_revision_history(''59000000-0000-4000-8000-000000000022'',''59000000-0000-4000-8000-000000000001'',''59000000-0000-4000-8000-000000000041'')','42501','not permitted','unassigned author cannot inspect history');
SELECT is(venture_cmd.lesson_revision_state('59000000-0000-4000-8000-000000000021','59000000-0000-4000-8000-000000000001','59000000-0000-4000-8000-000000000041'),jsonb_build_object('publishedVersion',1,'publishedTitle','Original','publishedContent','Original content','draftVersion',0,'draftBaseVersion',NULL,'draftTitle',NULL,'draftContent',NULL),'author sees version one and no draft');
SELECT throws_ok('SELECT venture_cmd.lesson_revision_state(''59000000-0000-4000-8000-000000000023'',''59000000-0000-4000-8000-000000000001'',''59000000-0000-4000-8000-000000000041'')','42501','not permitted','student cannot inspect private draft');
SELECT throws_ok('SELECT venture_cmd.lesson_revision_state(''59000000-0000-4000-8000-000000000021'',''59000000-0000-4000-8000-000000000002'',''59000000-0000-4000-8000-000000000041'')','42501','not permitted','draft read is tenant isolated');
SELECT throws_ok('SELECT venture_cmd.lesson_revision_state(''59000000-0000-4000-8000-000000000022'',''59000000-0000-4000-8000-000000000001'',''59000000-0000-4000-8000-000000000041'')','42501','not permitted','unassigned author cannot inspect draft');
SELECT throws_ok('SELECT venture_cmd.save_lesson_revision_draft(''59000000-0000-4000-8000-000000000023'',''59000000-0000-4000-8000-000000000001'',''59000000-0000-4000-8000-000000000041'',1,0,''Draft'',''Private'')','42501','not permitted','student cannot save draft');
SELECT is(venture_cmd.save_lesson_revision_draft('59000000-0000-4000-8000-000000000021','59000000-0000-4000-8000-000000000001','59000000-0000-4000-8000-000000000041',1,0,' Draft title ',' Draft content '),jsonb_build_object('draftVersion',1,'baseVersion',1,'title','Draft title','content','Draft content'),'author saves normalized revision draft');
SELECT is((venture_cmd.save_lesson_revision_draft('59000000-0000-4000-8000-000000000021','59000000-0000-4000-8000-000000000001','59000000-0000-4000-8000-000000000041',1,0,'Draft title','Draft content')->>'draftVersion')::int,1,'identical draft retry is idempotent');
SELECT throws_ok('SELECT venture_cmd.save_lesson_revision_draft(''59000000-0000-4000-8000-000000000021'',''59000000-0000-4000-8000-000000000001'',''59000000-0000-4000-8000-000000000041'',1,0,''Different'',''Different'')','55000','revision conflict','stale draft cannot overwrite');
SELECT throws_ok('SELECT venture_cmd.save_lesson_revision_draft(''59000000-0000-4000-8000-000000000021'',''59000000-0000-4000-8000-000000000001'',''59000000-0000-4000-8000-000000000041'',2,1,''Different'',''Different'')','55000','revision conflict','draft must be based on published head');
SELECT is(venture_cmd.lesson_revision_state('59000000-0000-4000-8000-000000000021','59000000-0000-4000-8000-000000000001','59000000-0000-4000-8000-000000000041')->>'draftContent','Draft content','author can read saved draft');
SELECT is(jsonb_array_length(venture_cmd.lesson_revision_history('59000000-0000-4000-8000-000000000021','59000000-0000-4000-8000-000000000001','59000000-0000-4000-8000-000000000041')),1,'unpublished draft does not appear in history');
SELECT is(venture_cmd.student_course_lessons('59000000-0000-4000-8000-000000000023','59000000-0000-4000-8000-000000000001','59000000-0000-4000-8000-000000000031')->0->>'content','Original content','private draft is not exposed to learner');
SELECT throws_ok('SELECT venture_cmd.publish_lesson_revision(''59000000-0000-4000-8000-000000000021'',''59000000-0000-4000-8000-000000000001'',''59000000-0000-4000-8000-000000000041'',1,2,''59000000-0000-4000-8000-000000000051'')','55000','revision conflict','stale draft version cannot publish');
SELECT is(venture_cmd.publish_lesson_revision('59000000-0000-4000-8000-000000000021','59000000-0000-4000-8000-000000000001','59000000-0000-4000-8000-000000000041',1,1,'59000000-0000-4000-8000-000000000051'),2,'author publishes version two');
SELECT is(venture_cmd.publish_lesson_revision('59000000-0000-4000-8000-000000000021','59000000-0000-4000-8000-000000000001','59000000-0000-4000-8000-000000000041',1,1,'59000000-0000-4000-8000-000000000051'),2,'publication retry returns the same version');
SELECT throws_ok('SELECT venture_cmd.publish_lesson_revision(''59000000-0000-4000-8000-000000000021'',''59000000-0000-4000-8000-000000000001'',''59000000-0000-4000-8000-000000000041'',1,2,''59000000-0000-4000-8000-000000000051'')','55000','revision conflict','publication request id cannot change intent');
SELECT is((venture_cmd.lesson_revision_state('59000000-0000-4000-8000-000000000021','59000000-0000-4000-8000-000000000001','59000000-0000-4000-8000-000000000041')->>'publishedVersion')::int,2,'author sees new published head');
SELECT is((venture_cmd.lesson_revision_history('59000000-0000-4000-8000-000000000021','59000000-0000-4000-8000-000000000001','59000000-0000-4000-8000-000000000041')->0->>'version')::int,2,'history orders latest version first');
SELECT is(venture_cmd.lesson_revision_history('59000000-0000-4000-8000-000000000021','59000000-0000-4000-8000-000000000001','59000000-0000-4000-8000-000000000041')->0->>'title','Draft title','history includes new published title');
SELECT is(venture_cmd.lesson_revision_history('59000000-0000-4000-8000-000000000021','59000000-0000-4000-8000-000000000001','59000000-0000-4000-8000-000000000041')->1->>'content','Original content','history preserves original content');
SELECT is(venture_cmd.lesson_revision_state('59000000-0000-4000-8000-000000000021','59000000-0000-4000-8000-000000000001','59000000-0000-4000-8000-000000000041')->>'draftContent',NULL::text,'published draft content is cleared');
SELECT is(venture_cmd.student_course_lessons('59000000-0000-4000-8000-000000000023','59000000-0000-4000-8000-000000000001','59000000-0000-4000-8000-000000000031')->0->>'content','Original content','legacy learner view remains version one');
RESET ROLE;
SELECT is((SELECT count(*)::int FROM venture_audit.lesson_revision_events WHERE org_id='59000000-0000-4000-8000-000000000001'),1,'publication retry creates one audit event');
SELECT is((SELECT content FROM venture_data.course_lessons WHERE lesson_id='59000000-0000-4000-8000-000000000041'),'Original content','original published content remains immutable');
SET LOCAL ROLE venture_gateway;
SELECT is((venture_cmd.save_lesson_revision_draft('59000000-0000-4000-8000-000000000021','59000000-0000-4000-8000-000000000001','59000000-0000-4000-8000-000000000041',2,2,'Next','Next content')->>'draftVersion')::int,3,'new draft starts from tombstone version');
SELECT throws_ok('SELECT venture_cmd.save_lesson_revision_draft(''59000000-0000-4000-8000-000000000021'',''59000000-0000-4000-8000-000000000001'',''59000000-0000-4000-8000-000000000041'',2,1,''Stale'',''Stale'')','55000','revision conflict','pre-publication draft version cannot be reused');
RESET ROLE;
UPDATE venture_data.org_members SET can_author=false WHERE org_id='59000000-0000-4000-8000-000000000001' AND person_id='59000000-0000-4000-8000-000000000011';
SET LOCAL ROLE venture_gateway;
SELECT throws_ok('SELECT venture_cmd.lesson_revision_state(''59000000-0000-4000-8000-000000000021'',''59000000-0000-4000-8000-000000000001'',''59000000-0000-4000-8000-000000000041'')','42501','not permitted','revoked author cannot read draft');
SELECT throws_ok('SELECT venture_cmd.lesson_revision_history(''59000000-0000-4000-8000-000000000021'',''59000000-0000-4000-8000-000000000001'',''59000000-0000-4000-8000-000000000041'')','42501','not permitted','revoked author cannot inspect history');
SELECT throws_ok('SELECT venture_cmd.lesson_revision_history_page(''59000000-0000-4000-8000-000000000021'',''59000000-0000-4000-8000-000000000001'',''59000000-0000-4000-8000-000000000041'',80)','42501','not permitted','an old cursor cannot bypass author revocation');
SELECT throws_ok('SELECT venture_cmd.publish_lesson_revision(''59000000-0000-4000-8000-000000000021'',''59000000-0000-4000-8000-000000000001'',''59000000-0000-4000-8000-000000000041'',2,3,''59000000-0000-4000-8000-000000000052'')','42501','not permitted','revoked author cannot publish');
RESET ROLE;
UPDATE venture_data.org_members SET can_author=true WHERE org_id='59000000-0000-4000-8000-000000000001' AND person_id='59000000-0000-4000-8000-000000000011';
INSERT INTO venture_data.lesson_published_revisions(org_id,course_id,lesson_id,version,title,content,published_by)
 SELECT '59000000-0000-4000-8000-000000000001','59000000-0000-4000-8000-000000000031','59000000-0000-4000-8000-000000000041',n,'Version '||n,'Content','59000000-0000-4000-8000-000000000011' FROM generate_series(3,102) n;
SET LOCAL ROLE venture_gateway;
SELECT is(jsonb_array_length(venture_cmd.lesson_revision_history('59000000-0000-4000-8000-000000000021','59000000-0000-4000-8000-000000000001','59000000-0000-4000-8000-000000000041')),100,'history is bounded at 100 versions');
SELECT is((venture_cmd.lesson_revision_history('59000000-0000-4000-8000-000000000021','59000000-0000-4000-8000-000000000001','59000000-0000-4000-8000-000000000041')->0->>'version')::int,102,'bounded history begins with latest version');
SELECT is((venture_cmd.lesson_revision_history('59000000-0000-4000-8000-000000000021','59000000-0000-4000-8000-000000000001','59000000-0000-4000-8000-000000000041')->99->>'version')::int,3,'bounded history includes the newest 100 versions');
SELECT ok(NOT has_function_privilege('anon','venture_cmd.lesson_revision_history_page(uuid,uuid,uuid,int)','EXECUTE'),'anon cannot directly list pages');
SELECT ok(NOT has_function_privilege('authenticated','venture_cmd.lesson_revision_history_page(uuid,uuid,uuid,int)','EXECUTE'),'authenticated cannot directly list pages');
SELECT is(jsonb_array_length(venture_cmd.lesson_revision_history_page('59000000-0000-4000-8000-000000000021','59000000-0000-4000-8000-000000000001','59000000-0000-4000-8000-000000000041',NULL)->'versions'),20,'page size is bounded at twenty');
SELECT is(venture_cmd.lesson_revision_history_page('59000000-0000-4000-8000-000000000021','59000000-0000-4000-8000-000000000001','59000000-0000-4000-8000-000000000041',NULL)->'versions'->0->>'version','102','first page begins with latest published version');
SELECT is(venture_cmd.lesson_revision_history_page('59000000-0000-4000-8000-000000000021','59000000-0000-4000-8000-000000000001','59000000-0000-4000-8000-000000000041',NULL)->>'nextBeforeVersion','83','cursor points to last displayed version');
SELECT is(venture_cmd.lesson_revision_history_page('59000000-0000-4000-8000-000000000021','59000000-0000-4000-8000-000000000001','59000000-0000-4000-8000-000000000041',83)->'versions'->0->>'version','82','older page excludes the preceding boundary');
SELECT is(venture_cmd.lesson_revision_history_page('59000000-0000-4000-8000-000000000021','59000000-0000-4000-8000-000000000001','59000000-0000-4000-8000-000000000041',3)->'versions'->1->>'content','Original content','last page reaches original past historical limit');
SELECT is(venture_cmd.lesson_revision_history_page('59000000-0000-4000-8000-000000000021','59000000-0000-4000-8000-000000000001','59000000-0000-4000-8000-000000000041',1),' {"versions":[],"nextBeforeVersion":null}'::jsonb,'end cursor has no rows and no continuation');
SELECT throws_ok('SELECT venture_cmd.lesson_revision_history_page(''59000000-0000-4000-8000-000000000023'',''59000000-0000-4000-8000-000000000001'',''59000000-0000-4000-8000-000000000041'',80)','42501','not permitted','student cannot inspect older versions');
SELECT throws_ok('SELECT venture_cmd.lesson_revision_history_page(''59000000-0000-4000-8000-000000000021'',''59000000-0000-4000-8000-000000000002'',''59000000-0000-4000-8000-000000000041'',80)','42501','not permitted','cursor cannot cross tenants');
SELECT throws_ok('SELECT venture_cmd.lesson_revision_history_page(''59000000-0000-4000-8000-000000000021'',''59000000-0000-4000-8000-000000000001'',''59000000-0000-4000-8000-000000000041'',0)','22023','invalid version cursor','invalid cursor is rejected');
\set org '59000000-0000-4000-8000-000000000001'
\set author '59000000-0000-4000-8000-000000000021'
\set student '59000000-0000-4000-8000-000000000023'
\set course '59000000-0000-4000-8000-000000000031'
\set first '59000000-0000-4000-8000-000000000041'
SELECT venture_cmd.create_lesson(:'author',:'org',:'course','Second lesson','Standalone lesson') AS second \gset
SELECT ok(NOT has_function_privilege('anon','venture_cmd.swap_course_lessons(uuid,uuid,uuid,uuid,uuid)','EXECUTE'),'anon cannot swap lessons directly');
SELECT ok(NOT has_function_privilege('authenticated','venture_cmd.swap_course_lessons(uuid,uuid,uuid,uuid,uuid)','EXECUTE'),'authenticated client cannot swap lessons directly');
RESET ROLE;
SELECT ok(NOT has_column_privilege('venture_author','venture_data.course_lessons','content','UPDATE'),'ordering grant cannot edit published content');
SET LOCAL ROLE venture_gateway;
SELECT is(venture_cmd.student_course_lessons_v2(:'student',:'org',:'course')->0->>'lessonId',:'first','unconfigured order starts with the original lesson');
SELECT is(venture_cmd.swap_course_lessons(:'author',:'org',:'course',:'first',:'second')->0->>'lessonId',:'second','assigned author swaps immediate neighbors');
SELECT is(venture_cmd.student_course_lessons_v2(:'student',:'org',:'course')->0->>'lessonId',:'second','revision-enabled outline follows author order');
SELECT is(venture_cmd.student_course_lessons(:'student',:'org',:'course')->0->>'lessonId',:'second','legacy outline follows author order');
SELECT is(venture_cmd.student_lessons_v2(:'student',:'org')->0->>'lessonId',:'second','Today receives lessons in outline order');
SELECT is(venture_cmd.student_course_lessons_v2(:'student',:'org',:'course')->1->>'version','102','moving preserves the published lesson version');
SELECT throws_ok(format('SELECT venture_cmd.swap_course_lessons(%L,%L,%L,%L,%L)',:'author',:'org',:'course',:'first',:'second'),'55000','lesson order changed','stale duplicate move cannot reverse the first write');
SELECT throws_ok(format('SELECT venture_cmd.swap_course_lessons(%L,%L,%L,%L,%L)',:'student',:'org',:'course',:'second',:'first'),'42501','not permitted','learner cannot alter order');
SELECT throws_ok(format('SELECT venture_cmd.swap_course_lessons(%L,%L,%L,%L,%L)',:'author','59000000-0000-4000-8000-000000000002',:'course',:'second',:'first'),'42501','not permitted','move cannot cross tenants');
SELECT venture_cmd.create_lesson(:'author',:'org',:'course','Third lesson','Newly published') AS third \gset
SELECT is(venture_cmd.student_course_lessons_v2(:'student',:'org',:'course')->2->>'lessonId',:'third','new lessons follow the configured order');
SELECT throws_ok(format('SELECT venture_cmd.swap_course_lessons(%L,%L,%L,%L,%L)',:'author',:'org',:'course',:'second',:'third'),'55000','lesson order changed','nonadjacent pair cannot skip a lesson');
RESET ROLE;
SELECT * FROM finish();
ROLLBACK;
