// Read-only inventory; syntheticAdminConfig refuses any other project.
import assert from 'node:assert/strict';
import { Client } from 'pg';
import { syntheticAdminConfig } from './synthetic-config.ts';

const client = new Client(syntheticAdminConfig());
try {
  await client.connect();
  await client.query('BEGIN READ ONLY');
  const { rows: [counts] } = await client.query(`
    SELECT
      count(*) FILTER (WHERE email ~ '^workflow-[0-9a-f-]{36}@example\\.test$')::int AS workflow_users,
      count(*) FILTER (WHERE email ~ '^preview-[0-9a-f-]+@example\\.test$')::int AS preview_users,
      count(*) FILTER (WHERE email = 'v42-student@example.test')::int AS smoke_users
    FROM auth.users
  `);
  console.log(JSON.stringify(counts));
  const { rows: fixtures } = await client.query(`
    SELECT u.id AS auth_id, u.created_at, p.person_id,
      coalesce(array_agg(m.org_id::text) FILTER (WHERE m.org_id IS NOT NULL), '{}') AS organizations
    FROM auth.users u
    LEFT JOIN venture_data.people p ON p.auth_subject=u.id
    LEFT JOIN venture_data.org_members m ON m.person_id=p.person_id
    WHERE u.email ~ '^workflow-[0-9a-f-]{36}@example\\.test$'
    GROUP BY u.id, u.created_at, p.person_id ORDER BY u.created_at
  `);
  console.log(JSON.stringify(fixtures));
  const { rows: [factors] } = await client.query(`
    SELECT count(*)::int AS smoke_factors FROM auth.mfa_factors f
    JOIN auth.users u ON u.id=f.user_id WHERE u.email='v42-student@example.test'
  `);
  console.log(JSON.stringify(factors));
  const { rows: smokePeople } = await client.query(`
    SELECT p.person_id,
      coalesce(array_agg(m.org_id::text) FILTER (WHERE m.org_id IS NOT NULL), '{}') AS organizations
    FROM auth.users u JOIN venture_data.people p ON p.auth_subject=u.id
    LEFT JOIN venture_data.org_members m ON m.person_id=p.person_id
    WHERE u.email='v42-student@example.test'
    GROUP BY p.person_id
  `);
  console.log(JSON.stringify({ smoke_people: smokePeople }));
  const { rows: pairs } = await client.query(`
    SELECT DISTINCT a.org_id AS fixture_org, b.org_id AS paired_org,
      (SELECT count(*)::int FROM venture_data.org_members m WHERE m.org_id=b.org_id) AS paired_members
    FROM venture_data.org_members m
    JOIN venture_data.people p ON p.person_id=m.person_id
    JOIN auth.users u ON u.id=p.auth_subject AND u.email='v42-student@example.test'
    JOIN venture_data.quizzes a ON a.org_id=m.org_id
    JOIN venture_data.quizzes b ON b.quiz_id=a.quiz_id AND b.course_id=a.course_id AND b.org_id<>a.org_id
  `);
  console.log(JSON.stringify({ paired_tenants: pairs }));
  const { rows: [browserLabs] } = await client.query(`
    SELECT count(*)::int AS disposable_browser_labs FROM venture_data.text_labs
    WHERE title ~ '^Browser lab [0-9a-f-]{36}$'
  `);
  console.log(JSON.stringify(browserLabs));
  const { rows: [browserQuizzes] } = await client.query(`
    SELECT count(*)::int AS disposable_browser_quizzes FROM venture_data.studio_quizzes
    WHERE title ~ '^Browser quiz [0-9a-f-]{36}$'
  `);
  console.log(JSON.stringify(browserQuizzes));
  const { rows: [browserLessons] } = await client.query(`
    SELECT count(*)::int AS disposable_browser_lessons FROM venture_data.course_lessons
    WHERE title ~ '^Browser lesson [0-9a-f-]{36}$'
  `);
  console.log(JSON.stringify(browserLessons));
  const { rows: [browserRevisions] } = await client.query(`
    SELECT count(*)::int AS disposable_revision_lessons FROM venture_data.course_lessons
    WHERE title ~ '^Revision browser [0-9a-f-]{36}$'
  `);
  console.log(JSON.stringify(browserRevisions));
  const { rows: [browserOrganisation] } = await client.query(`
    SELECT count(*)::int AS disposable_browser_organisations FROM venture_data.organizations
    WHERE org_id='58000000-0000-4000-8000-000000000058'::uuid
  `);
  console.log(JSON.stringify(browserOrganisation));
  const { rows: [permissions] } = await client.query(`
    SELECT has_function_privilege(current_user,'venture_cmd.create_lesson(uuid,uuid,uuid,text,text)','EXECUTE') AS admin_can_call_lesson,
      pg_has_role(current_user,'venture_gateway','SET') AS admin_can_set_gateway
  `);
  console.log(JSON.stringify(permissions));
  const { rows: [receiptPermissions] } = await client.query(`
    SELECT has_function_privilege('anon','venture_cmd.student_lab_submission(uuid,uuid,uuid)','EXECUTE') AS anon_execute,
      has_function_privilege('authenticated','venture_cmd.student_lab_submission(uuid,uuid,uuid)','EXECUTE') AS authenticated_execute,
      has_function_privilege('venture_gateway','venture_cmd.student_lab_submission(uuid,uuid,uuid)','EXECUTE') AS gateway_execute
  `);
  console.log(JSON.stringify({ receipt_permissions: receiptPermissions }));
  const { rows: [draftPermissions] } = await client.query(`
    SELECT has_table_privilege('venture_gateway','venture_data.lab_drafts','SELECT') AS gateway_table_select,
      has_function_privilege('anon','venture_cmd.save_lab_draft(uuid,uuid,uuid,text,integer)','EXECUTE') AS anon_execute,
      has_function_privilege('authenticated','venture_cmd.save_lab_draft(uuid,uuid,uuid,text,integer)','EXECUTE') AS authenticated_execute,
      has_function_privilege('venture_gateway','venture_cmd.save_lab_draft(uuid,uuid,uuid,text,integer)','EXECUTE') AS gateway_execute
  `);
  console.log(JSON.stringify({ draft_permissions: draftPermissions }));
  const { rows: [submissionPermissions] } = await client.query(`
    SELECT has_function_privilege('anon','venture_cmd.submit_versioned_text_lab(uuid,uuid,uuid,text,integer)','EXECUTE') AS anon_execute,
      has_function_privilege('authenticated','venture_cmd.submit_versioned_text_lab(uuid,uuid,uuid,text,integer)','EXECUTE') AS authenticated_execute,
      has_function_privilege('venture_gateway','venture_cmd.submit_versioned_text_lab(uuid,uuid,uuid,text,integer)','EXECUTE') AS gateway_execute,
      has_function_privilege('venture_gateway','venture_cmd.finish_locked_text_lab(uuid,uuid,uuid,uuid,text)','EXECUTE') AS gateway_internal_execute
  `);
  console.log(JSON.stringify({ versioned_submission_permissions: submissionPermissions }));
  const { rows: [outlinePermissions] } = await client.query(`
    SELECT has_function_privilege('anon','venture_cmd.student_course_lessons(uuid,uuid,uuid)','EXECUTE') AS anon_execute,
      has_function_privilege('authenticated','venture_cmd.student_course_lessons(uuid,uuid,uuid)','EXECUTE') AS authenticated_execute,
      has_function_privilege('venture_gateway','venture_cmd.student_course_lessons(uuid,uuid,uuid)','EXECUTE') AS gateway_execute
  `);
  console.log(JSON.stringify({ course_outline_permissions: outlinePermissions }));
  const { rows: [historyPermissions] } = await client.query(`
    SELECT has_function_privilege('anon',fn,'EXECUTE') AS anon_execute,
      has_function_privilege('authenticated',fn,'EXECUTE') AS authenticated_execute,
      has_function_privilege('venture_gateway',fn,'EXECUTE') AS gateway_execute,
      has_table_privilege('venture_gateway','venture_data.lesson_published_revisions','SELECT') AS gateway_table_select
    FROM (SELECT to_regprocedure('venture_cmd.lesson_revision_history_page(uuid,uuid,uuid,int)') AS fn) history
  `);
  console.log(JSON.stringify({ lesson_history_page_permissions: historyPermissions }));
  const { rows: [outlineCourses] } = await client.query(`
    SELECT count(*)::int AS disposable_outline_courses FROM venture_data.courses
    WHERE title ~ '^Outline browser [0-9a-f-]{36}$'
  `);
  console.log(JSON.stringify(outlineCourses));
  const { rows: [outlineWritePermissions] } = await client.query(`
    SELECT has_function_privilege('anon',fn,'EXECUTE') AS anon_execute,
      has_function_privilege('authenticated',fn,'EXECUTE') AS authenticated_execute,
      has_function_privilege('venture_gateway',fn,'EXECUTE') AS gateway_execute,
      has_column_privilege('venture_gateway','venture_data.course_lessons','outline_position','UPDATE') AS gateway_direct_update,
      has_column_privilege('venture_author','venture_data.course_lessons','content','UPDATE') AS author_content_update
    FROM (SELECT to_regprocedure('venture_cmd.swap_course_lessons(uuid,uuid,uuid,uuid,uuid)') AS fn) outline
  `);
  console.log(JSON.stringify({ outline_permissions: outlineWritePermissions }));
  const { rows: [adminPermissions] } = await client.query(`
    SELECT has_function_privilege('anon','venture_cmd.admin_organisations(uuid)','EXECUTE') AS anon_execute,
      has_function_privilege('authenticated','venture_cmd.admin_organisations(uuid)','EXECUTE') AS authenticated_execute,
      has_function_privilege('venture_gateway','venture_cmd.admin_organisations(uuid)','EXECUTE') AS gateway_execute,
      has_table_privilege('venture_gateway','venture_data.organizations','SELECT') AS gateway_table_select
  `);
  console.log(JSON.stringify({ admin_overview_permissions: adminPermissions }));
  const { rows: [statusPermissions] } = await client.query(`
    SELECT has_function_privilege('anon','venture_cmd.admin_set_organisation_status(uuid,uuid,boolean,uuid,text)','EXECUTE') AS anon_execute,
      has_function_privilege('authenticated','venture_cmd.admin_set_organisation_status(uuid,uuid,boolean,uuid,text)','EXECUTE') AS authenticated_execute,
      has_function_privilege('venture_gateway','venture_cmd.admin_set_organisation_status(uuid,uuid,boolean,uuid,text)','EXECUTE') AS gateway_execute,
      pg_has_role('venture_gateway','venture_admin_operator','SET') AS gateway_can_assume_operator,
      has_table_privilege('venture_gateway','venture_audit.organisation_status_events','SELECT') AS gateway_audit_select
  `);
  console.log(JSON.stringify({ admin_status_permissions: statusPermissions }));
  const { rows: [historyReadPermissions] } = await client.query(`
    SELECT has_function_privilege('anon',fn,'EXECUTE') AS anon_execute,
      has_function_privilege('authenticated',fn,'EXECUTE') AS authenticated_execute,
      has_function_privilege('venture_gateway',fn,'EXECUTE') AS gateway_execute,
      has_any_column_privilege('venture_gateway','venture_audit.organisation_status_events','SELECT') AS gateway_direct_read,
      has_table_privilege('venture_access_reader','venture_audit.organisation_status_events','INSERT') AS reader_insert
    FROM (SELECT to_regprocedure('venture_cmd.admin_status_history(uuid,uuid,uuid)') AS fn) history
  `);
  console.log(JSON.stringify({ admin_status_history_permissions: historyReadPermissions }));
  const { rows: [enrollmentDirectory] } = await client.query(`
    SELECT (SELECT count(*)::int FROM venture_data.courses WHERE title ~ '^Enrollment directory browser [0-9a-f-]{36}$') AS disposable_courses,
      has_function_privilege('anon',fn,'EXECUTE') AS anon_execute,
      has_function_privilege('authenticated',fn,'EXECUTE') AS authenticated_execute,
      has_function_privilege('venture_gateway',fn,'EXECUTE') AS gateway_execute,
      has_any_column_privilege('venture_gateway','venture_data.org_members','SELECT') AS gateway_direct_read
    FROM (SELECT to_regprocedure('venture_cmd.enrollment_candidate_page(uuid,uuid,uuid,text,text,uuid)') AS fn) directory
  `);
  console.log(JSON.stringify({ enrollment_directory: enrollmentDirectory }));
  const { rows: [reviewPages] } = await client.query(`
    SELECT (SELECT count(*)::int FROM venture_data.courses WHERE title='Synthetic review pagination') AS disposable_courses,
      has_function_privilege('anon',fn,'EXECUTE') AS anon_execute,
      has_function_privilege('authenticated',fn,'EXECUTE') AS authenticated_execute,
      has_function_privilege('venture_gateway',fn,'EXECUTE') AS gateway_execute,
      has_any_column_privilege('venture_gateway','venture_data.text_lab_submissions','SELECT') AS gateway_direct_read,
      (SELECT bool_or(m.set_option) FROM pg_auth_members m JOIN pg_roles r ON r.oid=m.roleid
       JOIN pg_roles u ON u.oid=m.member WHERE r.rolname='venture_gateway' AND u.rolname=current_user) AS admin_gateway_set_option
    FROM (SELECT to_regprocedure('venture_cmd.lab_review_page(uuid,uuid,uuid,uuid)') AS fn) page
  `);
  console.log(JSON.stringify({ review_pages: reviewPages }));
  const { rows: [reviewSearch] } = await client.query(`
    SELECT has_function_privilege('anon',fn,'EXECUTE') AS anon_execute,
      has_function_privilege('authenticated',fn,'EXECUTE') AS authenticated_execute,
      has_function_privilege('venture_gateway',fn,'EXECUTE') AS gateway_execute
    FROM (SELECT to_regprocedure('venture_cmd.lab_review_search_page(uuid,uuid,uuid,uuid,text,text)') AS fn) search
  `);
  console.log(JSON.stringify({ review_search_permissions: reviewSearch }));
  const { rows: [quizRevision] } = await client.query(`
    SELECT (SELECT count(*)::int FROM venture_data.courses WHERE title ~ '^Quiz revision browser [0-9a-f-]{36}$') AS disposable_courses,
      has_function_privilege('anon',fn,'EXECUTE') AS anon_execute,
      has_function_privilege('authenticated',fn,'EXECUTE') AS authenticated_execute,
      has_function_privilege('venture_gateway',fn,'EXECUTE') AS gateway_execute,
      has_function_privilege('venture_gateway','venture_cmd.lock_quiz_revision_author(uuid,uuid,uuid)','EXECUTE') AS gateway_internal_execute,
      pg_has_role('venture_gateway','venture_author','SET') AS gateway_can_assume_author,
      has_function_privilege('anon','venture_cmd.student_quiz_attempt_status_v3(uuid,uuid)','EXECUTE') AS anon_metadata_execute,
      has_function_privilege('authenticated','venture_cmd.student_quiz_attempt_status_v3(uuid,uuid)','EXECUTE') AS authenticated_metadata_execute,
      has_any_column_privilege('venture_gateway','venture_secret.answer_keys','SELECT') AS gateway_key_read,
      has_any_column_privilege('venture_attempt_starter','venture_secret.answer_keys','SELECT') AS learner_key_read,
      has_table_privilege('venture_author','venture_data.questions','UPDATE') AS author_question_update,
      has_table_privilege('venture_author','venture_data.quiz_published_revisions','UPDATE') AS author_revision_update,
      (SELECT bool_and(c.relrowsecurity AND c.relforcerowsecurity) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
       WHERE n.nspname='venture_data' AND c.relname IN ('quiz_revision_drafts','quiz_published_revisions')) AS revision_forced_rls
    FROM (SELECT to_regprocedure('venture_cmd.quiz_revision_state(uuid,uuid,uuid)') AS fn) state
  `);
  console.log(JSON.stringify({ quiz_revisions: quizRevision }));
  const { rows: [labRevision] } = await client.query(`
    SELECT (SELECT count(*)::int FROM venture_data.courses WHERE title ~ '^Lab revision browser [0-9a-f-]{36}$') AS disposable_courses,
      has_function_privilege('anon',fn,'EXECUTE') AS anon_execute,
      has_function_privilege('authenticated',fn,'EXECUTE') AS authenticated_execute,
      has_function_privilege('venture_gateway',fn,'EXECUTE') AS gateway_execute,
      has_function_privilege('venture_gateway','venture_cmd.lock_lab_revision_author(uuid,uuid,uuid)','EXECUTE') AS gateway_internal_execute,
      has_function_privilege('venture_gateway','venture_cmd.normalize_lab_revision(jsonb)','EXECUTE') AS gateway_normalizer_execute,
      has_any_column_privilege('venture_gateway','venture_data.lab_test_cases','SELECT') AS gateway_case_read,
      has_any_column_privilege('venture_lab_student','venture_data.lab_revision_drafts','SELECT') AS learner_draft_read,
      has_any_column_privilege('venture_lab_reviewer','venture_data.lab_revision_drafts','SELECT') AS reviewer_draft_read,
      has_table_privilege('venture_author','venture_data.text_labs','UPDATE') AS author_lab_update,
      has_table_privilege('venture_author','venture_data.lab_starters','UPDATE') AS author_starter_update,
      has_table_privilege('venture_author','venture_data.lab_test_cases','UPDATE') AS author_case_update,
      has_table_privilege('venture_author','venture_data.lab_published_revisions','UPDATE') AS author_revision_update,
      (SELECT bool_and(c.relrowsecurity AND c.relforcerowsecurity) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
       WHERE n.nspname='venture_data' AND c.relname IN ('lab_revision_drafts','lab_published_revisions')) AS revision_forced_rls
    FROM (SELECT to_regprocedure('venture_cmd.lab_revision_state(uuid,uuid,uuid)') AS fn) state
  `);
  console.log(JSON.stringify({ lab_revisions: labRevision }));
  const {rows:inspection}=await client.query(`
    SELECT fn::text AS function_name,r.rolname AS owner,p.prosecdef AS security_definer,
      has_function_privilege('anon',fn,'EXECUTE') AS anon_execute,
      has_function_privilege('authenticated',fn,'EXECUTE') AS authenticated_execute,
      has_function_privilege('venture_gateway',fn,'EXECUTE') AS gateway_execute,p.proconfig
    FROM (VALUES(to_regprocedure('venture_cmd.quiz_revision_edition(uuid,uuid,uuid,int)')),
      (to_regprocedure('venture_cmd.lab_revision_edition(uuid,uuid,uuid,int)'))) functions(fn)
    JOIN pg_proc p ON p.oid=fn JOIN pg_roles r ON r.oid=p.proowner ORDER BY fn::text
  `);
  console.log(JSON.stringify({edition_inspection:inspection}));
  const {rows:completion}=await client.query(`
    SELECT fn::text AS function_name,r.rolname AS owner,p.prosecdef AS security_definer,
      has_function_privilege('anon',fn,'EXECUTE') AS anon_execute,
      has_function_privilege('authenticated',fn,'EXECUTE') AS authenticated_execute,
      has_function_privilege('venture_gateway',fn,'EXECUTE') AS gateway_execute,p.proconfig
    FROM (VALUES(to_regprocedure('venture_cmd.course_completion_policy(uuid,uuid,uuid)')),
      (to_regprocedure('venture_cmd.publish_completion_policy(uuid,uuid,uuid,int,uuid,jsonb)')),
      (to_regprocedure('venture_cmd.completion_policy_history(uuid,uuid,uuid,int)')),
      (to_regprocedure('venture_cmd.student_completion_policy(uuid,uuid,uuid)'))) functions(fn)
    JOIN pg_proc p ON p.oid=fn JOIN pg_roles r ON r.oid=p.proowner ORDER BY fn::text
  `);
  console.log(JSON.stringify({completion_policies:completion}));
  const {rows:policyFixtures}=await client.query('SELECT org_id,course_id,count(*)::int AS versions FROM venture_data.course_completion_policies GROUP BY org_id,course_id');
  console.log(JSON.stringify({completion_policy_fixtures:policyFixtures}));
  const {rows:quizReleasePermissions}=await client.query(`
    SELECT fn::text AS function_name,r.rolname AS owner,p.prosecdef AS security_definer,
      has_function_privilege('anon',fn,'EXECUTE') AS anon_execute,
      has_function_privilege('authenticated',fn,'EXECUTE') AS authenticated_execute,
      has_function_privilege('venture_gateway',fn,'EXECUTE') AS gateway_execute,p.proconfig
    FROM (VALUES(to_regprocedure('venture_cmd.quiz_grade_review_page(uuid,uuid,uuid,uuid)')),
      (to_regprocedure('venture_cmd.release_quiz_grade(uuid,uuid,uuid)')),
      (to_regprocedure('venture_cmd.student_quiz_grade_page(uuid,uuid,uuid,uuid)'))) functions(fn)
    JOIN pg_proc p ON p.oid=fn JOIN pg_roles r ON r.oid=p.proowner ORDER BY fn::text
  `);
  console.log(JSON.stringify({quiz_release_permissions:quizReleasePermissions}));
  const {rows:quizReleaseFixtures}=await client.query('SELECT org_id,count(*)::int AS releases FROM venture_data.quiz_grade_releases GROUP BY org_id');
  console.log(JSON.stringify({quiz_release_fixtures:quizReleaseFixtures}));
  const {rows:[quizReleaseRole]}=await client.query(`SELECT rolcanlogin,rolsuper,rolbypassrls,
    has_column_privilege('venture_quiz_results','venture_secret.graded_answers','score','SELECT') AS can_read_score,
    has_column_privilege('venture_quiz_results','venture_secret.graded_answers','option_id','SELECT') AS can_read_selected_option,
    has_table_privilege('venture_quiz_results','venture_secret.answer_keys','SELECT') AS can_read_key
    FROM pg_roles WHERE rolname='venture_quiz_results'`);
  console.log(JSON.stringify({quiz_release_role:quizReleaseRole}));
  const {rows:quizReleaseBrowserFixtures}=await client.query("SELECT org_id,course_id FROM venture_data.courses WHERE title ~ '^Quiz release browser [0-9a-f-]{36}$'");
  console.log(JSON.stringify({quiz_release_browser_fixtures:quizReleaseBrowserFixtures}));
  const {rows:completionRecordPermissions}=await client.query(`
    SELECT fn::text AS function_name,r.rolname AS owner,p.prosecdef AS security_definer,
      has_function_privilege('anon',fn,'EXECUTE') AS anon_execute,
      has_function_privilege('authenticated',fn,'EXECUTE') AS authenticated_execute,
      has_function_privilege('venture_gateway',fn,'EXECUTE') AS gateway_execute,p.proconfig
    FROM (VALUES(to_regprocedure('venture_cmd.completion_status(uuid,uuid,uuid,int)')),
      (to_regprocedure('venture_cmd.issue_completion_record(uuid,uuid,uuid,int)')),
      (to_regprocedure('venture_cmd.completion_record(uuid,uuid,uuid,int)')),
      (to_regprocedure('venture_cmd.completion_record_history(uuid,uuid,uuid,int)'))) functions(fn)
    JOIN pg_proc p ON p.oid=fn JOIN pg_roles r ON r.oid=p.proowner ORDER BY fn::text
  `);
  console.log(JSON.stringify({completion_record_permissions:completionRecordPermissions}));
  const {rows:recordFixtures}=await client.query('SELECT org_id,count(*)::int AS records FROM venture_data.course_completion_records GROUP BY org_id');
  console.log(JSON.stringify({completion_record_fixtures:recordFixtures}));
  const {rows:[completionRole]}=await client.query(`SELECT rolcanlogin,rolsuper,rolbypassrls,
    has_column_privilege('venture_completion','venture_secret.graded_answers','option_id','SELECT') AS can_read_selected_option,
    has_table_privilege('venture_completion','venture_secret.answer_keys','SELECT') AS can_read_key,
    has_column_privilege('venture_completion','venture_data.text_lab_submissions','content','SELECT') AS can_read_source,
    has_table_privilege('venture_completion','venture_data.course_completion_records','UPDATE') AS can_update_record
    FROM pg_roles WHERE rolname='venture_completion'`);
  console.log(JSON.stringify({completion_record_role:completionRole}));
  const {rows:completionBrowserFixtures}=await client.query("SELECT org_id,course_id FROM venture_data.courses WHERE title ~ '^Completion browser [0-9a-f-]{36}$'");
  console.log(JSON.stringify({completion_browser_fixtures:completionBrowserFixtures}));
  const {rows:staffCompletion}=await client.query(`
    SELECT fn::text AS function_name,r.rolname AS owner,p.prosecdef AS security_definer,
      has_function_privilege('anon',fn,'EXECUTE') AS anon_execute,
      has_function_privilege('authenticated',fn,'EXECUTE') AS authenticated_execute,
      has_function_privilege('venture_gateway',fn,'EXECUTE') AS gateway_execute,p.proconfig
    FROM (VALUES(to_regprocedure('venture_cmd.staff_completion_learners(uuid,uuid,uuid,uuid,text,text)')),
      (to_regprocedure('venture_cmd.staff_completion_status(uuid,uuid,uuid,uuid,int)')),
      (to_regprocedure('venture_cmd.staff_completion_record(uuid,uuid,uuid,uuid,int)')),
      (to_regprocedure('venture_cmd.staff_completion_history(uuid,uuid,uuid,uuid,int)'))) functions(fn)
    JOIN pg_proc p ON p.oid=fn JOIN pg_roles r ON r.oid=p.proowner ORDER BY fn::text
  `);
  console.log(JSON.stringify({staff_completion_permissions:staffCompletion}));
  const {rows:staffCompletionFixtures}=await client.query("SELECT org_id,course_id FROM venture_data.courses WHERE title ~ '^Staff completion browser [0-9a-f-]{36}$'");
  console.log(JSON.stringify({staff_completion_browser_fixtures:staffCompletionFixtures}));
  const {rows:coursePages}=await client.query(`
    SELECT r.rolname AS owner,p.prosecdef AS security_definer,p.proconfig,
      has_function_privilege('anon',p.oid,'EXECUTE') AS anon_execute,
      has_function_privilege('authenticated',p.oid,'EXECUTE') AS authenticated_execute,
      has_function_privilege('venture_gateway',p.oid,'EXECUTE') AS gateway_execute
    FROM pg_proc p JOIN pg_roles r ON r.oid=p.proowner
    WHERE p.oid=to_regprocedure('venture_cmd.student_course_progress_page(uuid,uuid,uuid,text)')
  `);
  assert.equal(coursePages.length,1);const pagePermission=coursePages[0];
  assert.equal(pagePermission.owner,'venture_lab_student');assert.equal(pagePermission.security_definer,true);
  assert.deepEqual(pagePermission.proconfig,['search_path=pg_catalog, pg_temp']);
  assert.equal(pagePermission.anon_execute,false);assert.equal(pagePermission.authenticated_execute,false);assert.equal(pagePermission.gateway_execute,true);
  console.log(JSON.stringify({student_course_page_permissions:coursePages}));
  const {rows:catalogFixtures}=await client.query("SELECT org_id,course_id FROM venture_data.courses WHERE title='Beyond 100 target' OR title ~ '^Navigation course [0-9]+$'");
  assert.deepEqual(catalogFixtures,[],'Disposable catalog fixtures remain');
  console.log(JSON.stringify({student_course_catalog_fixtures:catalogFixtures}));
  const {rows:lessonPages}=await client.query(`SELECT r.rolname AS owner,p.prosecdef AS security_definer,p.proconfig,
    has_function_privilege('anon',p.oid,'EXECUTE') AS anon_execute,has_function_privilege('authenticated',p.oid,'EXECUTE') AS authenticated_execute,
    has_function_privilege('venture_gateway',p.oid,'EXECUTE') AS gateway_execute FROM pg_proc p JOIN pg_roles r ON r.oid=p.proowner
    WHERE p.oid=to_regprocedure('venture_cmd.student_course_lesson_page(uuid,uuid,uuid,uuid,uuid)')`);
  assert.equal(lessonPages.length,1);assert.deepEqual(lessonPages[0],{owner:'venture_lab_student',security_definer:true,proconfig:['search_path=pg_catalog, pg_temp'],anon_execute:false,authenticated_execute:false,gateway_execute:true});
  console.log(JSON.stringify({student_lesson_page_permissions:lessonPages}));
  const {rows:lessonFixtures}=await client.query("SELECT org_id,course_id FROM venture_data.courses WHERE title ~ '^Lesson navigation browser [0-9a-f-]{36}$'");
  assert.deepEqual(lessonFixtures,[],'Disposable lesson navigation fixtures remain');console.log(JSON.stringify({student_lesson_page_fixtures:lessonFixtures}));
  const {rows:cohortFunctions}=await client.query(`SELECT fn::text AS function_name,r.rolname AS owner,p.prosecdef AS security_definer,p.proconfig,
    has_function_privilege('anon',fn,'EXECUTE') AS anon_execute,has_function_privilege('authenticated',fn,'EXECUTE') AS authenticated_execute,has_function_privilege('venture_gateway',fn,'EXECUTE') AS gateway_execute
    FROM (VALUES(to_regprocedure('venture_cmd.course_cohort_page(uuid,uuid,uuid,uuid,text)')),(to_regprocedure('venture_cmd.course_cohort_members(uuid,uuid,uuid,uuid,uuid)')),(to_regprocedure('venture_cmd.manage_course_cohort(uuid,uuid,uuid,uuid,int,uuid,text,text,uuid)'))) f(fn)
    JOIN pg_proc p ON p.oid=fn JOIN pg_roles r ON r.oid=p.proowner`);
  assert.equal(cohortFunctions.length,3);for(const row of cohortFunctions){assert.equal(row.owner,'venture_enroller');assert.equal(row.security_definer,true);assert.deepEqual(row.proconfig,['search_path=pg_catalog, pg_temp']);assert.equal(row.anon_execute,false);assert.equal(row.authenticated_execute,false);assert.equal(row.gateway_execute,true);}
  console.log(JSON.stringify({cohort_permissions:cohortFunctions}));
  const {rows:[cohortFixtures]}=await client.query(`SELECT (SELECT count(*)::int FROM venture_data.course_cohorts) AS groups,(SELECT count(*)::int FROM venture_data.cohort_members) AS members,(SELECT count(*)::int FROM venture_audit.cohort_events) AS events`);
  assert.deepEqual(cohortFixtures,{groups:0,members:0,events:0});console.log(JSON.stringify({cohort_fixtures:cohortFixtures}));
  const {rows:[cohortPrivacy]}=await client.query(`SELECT has_table_privilege('venture_gateway','venture_data.course_cohorts','SELECT') AS direct_groups,has_table_privilege('venture_gateway','venture_audit.cohort_events','SELECT') AS direct_audit,has_function_privilege('venture_gateway','venture_cmd.lock_cohort_author(uuid,uuid,uuid,uuid)','EXECUTE') AS internal_execute,has_table_privilege('venture_enroller','venture_audit.cohort_events','UPDATE') AS audit_update`);
  assert.deepEqual(cohortPrivacy,{direct_groups:false,direct_audit:false,internal_execute:false,audit_update:false});console.log(JSON.stringify({cohort_privacy:cohortPrivacy}));
  const {rows:[cohortRole]}=await client.query(`SELECT rolcanlogin,rolsuper,rolbypassrls,(SELECT bool_and(c.relrowsecurity AND c.relforcerowsecurity) FROM pg_class c WHERE c.oid IN ('venture_data.course_cohorts'::regclass,'venture_data.cohort_members'::regclass,'venture_audit.cohort_events'::regclass)) AS forced_rls FROM pg_roles WHERE rolname='venture_enroller'`);
  assert.deepEqual(cohortRole,{rolcanlogin:false,rolsuper:false,rolbypassrls:false,forced_rls:true});console.log(JSON.stringify({cohort_role:cohortRole}));
  const {rows:timetableFunctions}=await client.query(`SELECT p.proname,r.rolname AS owner,p.prosecdef,p.proconfig,
    has_function_privilege('anon',p.oid,'EXECUTE') AS anon_execute,has_function_privilege('authenticated',p.oid,'EXECUTE') AS authenticated_execute,has_function_privilege('venture_gateway',p.oid,'EXECUTE') AS gateway_execute
    FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace JOIN pg_roles r ON r.oid=p.proowner WHERE n.nspname='venture_cmd' AND p.proname IN ('cohort_timetable','manage_cohort_session','student_course_cohorts','student_cohort_timetable','cohort_timetable_projection','lock_cohort_student')`);
  assert.equal(timetableFunctions.length,6);
  for(const row of timetableFunctions){const internal=['cohort_timetable_projection','lock_cohort_student'].includes(row.proname);assert.equal(row.owner,row.proname.startsWith('student_')||row.proname==='lock_cohort_student'?'venture_lab_student':'venture_enroller');assert.equal(row.prosecdef,!internal);assert.deepEqual(row.proconfig,['search_path=pg_catalog, pg_temp']);assert.equal(row.anon_execute,false);assert.equal(row.authenticated_execute,false);assert.equal(row.gateway_execute,!internal);}
  console.log(JSON.stringify({timetable_permissions:timetableFunctions}));
  const {rows:[timetableFixtures]}=await client.query(`SELECT (SELECT count(*)::int FROM venture_data.cohort_sessions) AS sessions,(SELECT count(*)::int FROM venture_audit.cohort_session_events) AS events,
    (SELECT bool_and(relrowsecurity AND relforcerowsecurity) FROM pg_class WHERE oid IN ('venture_data.cohort_sessions'::regclass,'venture_audit.cohort_session_events'::regclass)) AS forced_rls,
    has_table_privilege('venture_gateway','venture_data.cohort_sessions','SELECT') AS gateway_direct,has_table_privilege('venture_enroller','venture_audit.cohort_session_events','UPDATE') AS mutable_audit`);
  assert.deepEqual(timetableFixtures,{sessions:0,events:0,forced_rls:true,gateway_direct:false,mutable_audit:false});console.log(JSON.stringify({timetable_fixtures:timetableFixtures}));
  await client.query('ROLLBACK');
} finally {
  await client.end();
}
