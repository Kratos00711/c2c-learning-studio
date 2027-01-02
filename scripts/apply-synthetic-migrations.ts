import { readFile } from 'node:fs/promises';
import { Client } from 'pg';
import { syntheticAdminConfig } from './synthetic-config.ts';

const migrations = [
  {
    file: '20261216201653_synthetic_course_quiz_workflow.sql',
    marker: 'venture synthetic course workflow 20261216201653',
    query: "SELECT to_regclass('venture_data.studio_quizzes') IS NOT NULL AS present, obj_description(to_regclass('venture_data.studio_quizzes'),'pg_class') AS marker",
  },
  {
    file: '20261216202445_synthetic_course_enrollment.sql',
    marker: 'venture synthetic enrollment 20261216202445',
    query: "SELECT to_regclass('venture_audit.enrollment_events') IS NOT NULL AS present, obj_description(to_regclass('venture_audit.enrollment_events'),'pg_class') AS marker",
  },
  {
    file: '20261216203035_synthetic_student_directory.sql',
    marker: 'venture synthetic candidates 20261216203035',
    query: "SELECT to_regprocedure('venture_cmd.enrollment_candidates(uuid,uuid,uuid)') IS NOT NULL AS present, obj_description(to_regprocedure('venture_cmd.enrollment_candidates(uuid,uuid,uuid)'),'pg_proc') AS marker",
  },
  {
    file: '20261216204339_synthetic_operator_onboarding.sql',
    marker: 'venture synthetic operator onboarding 20261216204339',
    query: "SELECT to_regclass('venture_audit.onboarding_events') IS NOT NULL AS present, obj_description(to_regclass('venture_audit.onboarding_events'),'pg_class') AS marker",
  },
  {
    file: '20261216210514_synthetic_text_labs.sql',
    marker: 'venture synthetic text labs 20261216210514',
    query: "SELECT to_regclass('venture_data.text_labs') IS NOT NULL AS present, obj_description(to_regclass('venture_data.text_labs'),'pg_class') AS marker",
  },
  {
    file: '20261217032321_synthetic_lab_review.sql',
    marker: 'venture synthetic lab review 20261217032321',
    query: "SELECT to_regclass('venture_data.lab_reviews') IS NOT NULL AS present, obj_description(to_regclass('venture_data.lab_reviews'),'pg_class') AS marker",
  },
  {
    file: '20261217033338_synthetic_lab_review_queue_fix.sql',
    marker: 'venture synthetic review queue fix 20261217033338',
    query: "SELECT obj_description(to_regprocedure('venture_cmd.lab_review_queue(uuid,uuid,uuid)'),'pg_proc') IS NOT NULL AS present, obj_description(to_regprocedure('venture_cmd.lab_review_queue(uuid,uuid,uuid)'),'pg_proc') AS marker",
  },
  {
    file: '20261217034120_synthetic_lab_grade_corrections.sql',
    marker: 'venture synthetic grade corrections 20261217034120',
    query: "SELECT to_regclass('venture_data.lab_corrections') IS NOT NULL AS present, obj_description(to_regclass('venture_data.lab_corrections'),'pg_class') AS marker",
  },
  {
    file: '20261217064634_synthetic_correction_rejection_locks.sql',
    marker: 'venture synthetic correction rejection 20261217064634',
    query: "SELECT to_regclass('venture_data.lab_correction_rejections') IS NOT NULL AS present, obj_description(to_regclass('venture_data.lab_correction_rejections'),'pg_class') AS marker",
  },
  {
    file: '20261217065923_synthetic_lab_lifecycle_locks.sql',
    marker: 'venture synthetic lab lifecycle locks 20261217065923',
    query: "SELECT to_regprocedure('venture_cmd.lab_review_actor(uuid,uuid,uuid)') IS NOT NULL AS present, obj_description(to_regprocedure('venture_cmd.lab_review_actor(uuid,uuid,uuid)'),'pg_proc') AS marker",
  },
  {
    file: '20261217071110_synthetic_other_lifecycle_locks.sql',
    marker: 'venture synthetic quiz lifecycle locks 20261217071110',
    query: "SELECT obj_description(to_regprocedure('venture_cmd.start_studio_quiz(uuid,uuid,uuid)'),'pg_proc') IN ('venture synthetic quiz lifecycle locks 20261217071110','venture synthetic quiz family attempt policy start guard 20270108000000') AS present, CASE obj_description(to_regprocedure('venture_cmd.start_studio_quiz(uuid,uuid,uuid)'),'pg_proc') WHEN 'venture synthetic quiz family attempt policy start guard 20270108000000' THEN 'venture synthetic quiz lifecycle locks 20261217071110' ELSE obj_description(to_regprocedure('venture_cmd.start_studio_quiz(uuid,uuid,uuid)'),'pg_proc') END AS marker",
  },
  {
    file: '20261217163104_synthetic_lessons_progress.sql',
    marker: 'venture synthetic lessons 20261217163104',
    query: "SELECT to_regclass('venture_data.course_lessons') IS NOT NULL AS present, obj_description(to_regclass('venture_data.course_lessons'),'pg_class') AS marker",
  },
  {
    file: '20261217164025_synthetic_workspace_discovery.sql',
    marker: 'venture synthetic workspace discovery 20261217164025',
    query: "SELECT to_regprocedure('venture_cmd.list_workspaces(uuid,text)') IS NOT NULL AS present, obj_description(to_regprocedure('venture_cmd.list_workspaces(uuid,text)'),'pg_proc') AS marker",
  },
  {
    file: '20261217174423_synthetic_course_progress.sql',
    marker: 'venture synthetic course progress 20261217174423',
    query: "SELECT to_regprocedure('venture_cmd.student_course_progress(uuid,uuid)') IS NOT NULL AS present, obj_description(to_regprocedure('venture_cmd.student_course_progress(uuid,uuid)'),'pg_proc') AS marker",
  },
  {
    file: '20261217184800_synthetic_studio_lesson_library.sql',
    marker: 'venture synthetic studio lessons 20261217184800',
    query: "SELECT to_regprocedure('venture_cmd.studio_lessons(uuid,uuid,uuid)') IS NOT NULL AS present, obj_description(to_regprocedure('venture_cmd.studio_lessons(uuid,uuid,uuid)'),'pg_proc') AS marker",
  },
  {
    file: '20261217190529_synthetic_studio_assessment_library.sql',
    marker: 'venture synthetic studio assessments 20261217190529',
    query: "SELECT to_regprocedure('venture_cmd.studio_quiz_catalog(uuid,uuid,uuid)') IS NOT NULL AS present, obj_description(to_regprocedure('venture_cmd.studio_quiz_catalog(uuid,uuid,uuid)'),'pg_proc') AS marker",
  },
  {
    file: '20261220144713_synthetic_student_lab_receipt.sql',
    marker: 'venture synthetic student lab submission 20261220144713',
    query: "SELECT to_regprocedure('venture_cmd.student_lab_submission(uuid,uuid,uuid)') IS NOT NULL AS present, obj_description(to_regprocedure('venture_cmd.student_lab_submission(uuid,uuid,uuid)'),'pg_proc') AS marker",
  },
  {
    file: '20261220150437_synthetic_lab_drafts.sql',
    marker: 'venture synthetic lab drafts 20261220150437',
    query: "SELECT to_regprocedure('venture_cmd.student_lab_draft(uuid,uuid,uuid)') IS NOT NULL AS present, obj_description(to_regprocedure('venture_cmd.student_lab_draft(uuid,uuid,uuid)'),'pg_proc') AS marker",
  },
  {
    file: '20261220173825_synthetic_versioned_lab_submission.sql',
    marker: 'venture synthetic versioned lab submission 20261220173825',
    query: "SELECT to_regprocedure('venture_cmd.submit_versioned_text_lab(uuid,uuid,uuid,text,integer)') IS NOT NULL AS present, obj_description(to_regprocedure('venture_cmd.submit_versioned_text_lab(uuid,uuid,uuid,text,integer)'),'pg_proc') AS marker",
  },
  {
    file: '20261220174346_synthetic_legacy_submission_draft_guard.sql',
    marker: 'venture synthetic legacy draft guard 20261220174346',
    query: "SELECT to_regprocedure('venture_cmd.finish_locked_text_lab(uuid,uuid,uuid,uuid,text)') IS NOT NULL AS present, obj_description(to_regprocedure('venture_cmd.finish_locked_text_lab(uuid,uuid,uuid,uuid,text)'),'pg_proc') AS marker",
  },
  {
    file: '20261221053055_synthetic_student_course_lessons.sql',
    marker: 'venture synthetic student course lessons 20261221053055',
    query: "SELECT to_regprocedure('venture_cmd.student_course_lessons(uuid,uuid,uuid)') IS NOT NULL AS present, obj_description(to_regprocedure('venture_cmd.student_course_lessons(uuid,uuid,uuid)'),'pg_proc') AS marker",
  },
  {
    file: '20261221060553_synthetic_admin_organisation_overview.sql',
    marker: 'venture synthetic admin organisations 20261221060553',
    query: "SELECT to_regprocedure('venture_cmd.admin_organisations(uuid)') IS NOT NULL AS present, obj_description(to_regprocedure('venture_cmd.admin_organisations(uuid)'),'pg_proc') AS marker",
  },
  {
    file: '20261221061435_synthetic_admin_organisation_suspension.sql',
    marker: 'venture synthetic admin organisation suspension 20261221061435',
    query: "SELECT to_regclass('venture_audit.organisation_status_events') IS NOT NULL AS present, obj_description(to_regclass('venture_audit.organisation_status_events'),'pg_class') AS marker",
  },
  {
    file: '20261221101603_synthetic_lesson_revision_authoring.sql',
    marker: 'venture synthetic lesson revision authoring 20261221101603',
    query: "SELECT to_regclass('venture_data.lesson_revision_drafts') IS NOT NULL AS present, obj_description(to_regclass('venture_data.lesson_revision_drafts'),'pg_class') AS marker",
  },
  {
    file: '20261221102045_synthetic_lesson_revision_student.sql',
    marker: 'venture synthetic lesson revision student 20261221102045',
    query: "SELECT to_regclass('venture_data.lesson_revision_progress') IS NOT NULL AS present, obj_description(to_regclass('venture_data.lesson_revision_progress'),'pg_class') AS marker",
  },
  {
    file: '20261221120000_synthetic_lesson_revision_history.sql',
    marker: 'venture synthetic lesson revision history 20261221120000',
    query: "SELECT to_regprocedure('venture_cmd.lesson_revision_history(uuid,uuid,uuid)') IS NOT NULL AS present, obj_description(to_regprocedure('venture_cmd.lesson_revision_history(uuid,uuid,uuid)'),'pg_proc') AS marker",
  },
  {
    file: '20261221130000_synthetic_lab_starters.sql',
    marker: 'venture synthetic lab starters 20261221130000',
    query: "SELECT to_regclass('venture_data.lab_starters') IS NOT NULL AS present, obj_description(to_regclass('venture_data.lab_starters'),'pg_class') AS marker",
  },
  {
    file: '20261221140000_synthetic_lab_cases.sql',
    marker: 'venture synthetic lab cases 20261221140000',
    query: "SELECT to_regclass('venture_data.lab_test_cases') IS NOT NULL AS present, obj_description(to_regclass('venture_data.lab_test_cases'),'pg_class') AS marker",
  },
  {
    file: '20261221150000_synthetic_quiz_attempt_status.sql',
    marker: 'venture synthetic quiz attempt status 20261221150000',
    query: "SELECT to_regprocedure('venture_cmd.student_quiz_attempt_status(uuid,uuid)') IS NOT NULL AS present, obj_description(to_regprocedure('venture_cmd.student_quiz_attempt_status(uuid,uuid)'),'pg_proc') AS marker",
  },
  {
    file: '20261226193810_synthetic_lesson_history_pagination.sql',
    marker: 'venture synthetic lesson history pagination 20261226193810',
    query: "SELECT to_regprocedure('venture_cmd.lesson_revision_history_page(uuid,uuid,uuid,int)') IS NOT NULL AS present, obj_description(to_regprocedure('venture_cmd.lesson_revision_history_page(uuid,uuid,uuid,int)'),'pg_proc') AS marker",
  },
  {
    file: '20261226194806_synthetic_course_lesson_order.sql',
    marker: 'venture synthetic course lesson order 20261226194806',
    query: "SELECT to_regprocedure('venture_cmd.swap_course_lessons(uuid,uuid,uuid,uuid,uuid)') IS NOT NULL AS present, obj_description(to_regprocedure('venture_cmd.swap_course_lessons(uuid,uuid,uuid,uuid,uuid)'),'pg_proc') AS marker",
  },
  {
    file: '20261226195711_synthetic_admin_status_history.sql',
    marker: 'venture synthetic admin status history 20261226195711',
    query: "SELECT to_regprocedure('venture_cmd.admin_status_history(uuid,uuid,uuid)') IS NOT NULL AS present, obj_description(to_regprocedure('venture_cmd.admin_status_history(uuid,uuid,uuid)'),'pg_proc') AS marker",
  },
  {
    file: '20261226200433_synthetic_enrollment_directory_pages.sql',
    marker: 'venture synthetic enrollment directory pages 20261226200433',
    query: "SELECT to_regprocedure('venture_cmd.enrollment_candidate_page(uuid,uuid,uuid,text,text,uuid)') IS NOT NULL AS present, obj_description(to_regprocedure('venture_cmd.enrollment_candidate_page(uuid,uuid,uuid,text,text,uuid)'),'pg_proc') AS marker",
  },
  {
    file: '20261228090000_synthetic_review_queue_pages.sql',
    marker: 'venture synthetic review queue pages 20261228090000',
    query: "SELECT to_regprocedure('venture_cmd.lab_review_page(uuid,uuid,uuid,uuid)') IS NOT NULL AS present, obj_description(to_regprocedure('venture_cmd.lab_review_page(uuid,uuid,uuid,uuid)'),'pg_proc') AS marker",
  },
  {
    file: '20261228093000_synthetic_review_queue_search.sql',
    marker: 'venture synthetic review queue search 20261228093000',
    query: "SELECT to_regprocedure('venture_cmd.lab_review_search_page(uuid,uuid,uuid,uuid,text,text)') IS NOT NULL AS present, obj_description(to_regprocedure('venture_cmd.lab_review_search_page(uuid,uuid,uuid,uuid,text,text)'),'pg_proc') AS marker",
  },
  {
    file: '20261228110000_synthetic_quiz_revisions.sql',
    marker: 'venture synthetic quiz revisions 20261228110000',
    query: "SELECT to_regprocedure('venture_cmd.quiz_revision_state(uuid,uuid,uuid)') IS NOT NULL AS present, obj_description(to_regprocedure('venture_cmd.quiz_revision_state(uuid,uuid,uuid)'),'pg_proc') AS marker",
  },
  {
    file: '20261228130000_synthetic_lab_revisions.sql',
    marker: 'venture synthetic lab revisions 20261228130000',
    query: "SELECT to_regprocedure('venture_cmd.lab_revision_state(uuid,uuid,uuid)') IS NOT NULL AS present, obj_description(to_regprocedure('venture_cmd.lab_revision_state(uuid,uuid,uuid)'),'pg_proc') AS marker",
  },
  {
    file: '20261228150000_synthetic_edition_inspection.sql',
    marker: 'venture synthetic edition inspection 20261228150000',
    query: "SELECT to_regprocedure('venture_cmd.quiz_revision_edition(uuid,uuid,uuid,int)') IS NOT NULL AS present, obj_description(to_regprocedure('venture_cmd.quiz_revision_edition(uuid,uuid,uuid,int)'),'pg_proc') AS marker",
  },
];

migrations.push({
  file: '20261228170000_synthetic_completion_rules.sql',
  marker: 'venture synthetic completion rules 20261228170000',
  query: "SELECT to_regclass('venture_data.course_completion_policies') IS NOT NULL AS present, obj_description(to_regclass('venture_data.course_completion_policies'),'pg_class') AS marker",
});

migrations.push({
  file: '20261228190000_synthetic_quiz_grade_release.sql',
  marker: 'venture synthetic quiz grade release 20261228190000',
  query: "SELECT to_regclass('venture_data.quiz_grade_releases') IS NOT NULL AS present, obj_description(to_regclass('venture_data.quiz_grade_releases'),'pg_class') AS marker",
});

migrations.push({
  file: '20261228210000_synthetic_private_completion.sql',
  marker: 'venture synthetic private completion 20261228210000',
  query: "SELECT to_regclass('venture_data.course_completion_records') IS NOT NULL AS present, obj_description(to_regclass('venture_data.course_completion_records'),'pg_class') AS marker",
});

migrations.push({
  file: '20261228230000_synthetic_staff_completion.sql',
  marker: 'venture synthetic staff completion 20261228230000',
  query: "SELECT to_regprocedure('venture_cmd.staff_completion_learners(uuid,uuid,uuid,uuid,text,text)') IS NOT NULL AS present, obj_description(to_regprocedure('venture_cmd.staff_completion_learners(uuid,uuid,uuid,uuid,text,text)'),'pg_proc') AS marker",
});

migrations.push({
  file: '20261229010000_synthetic_student_course_pages.sql',
  marker: 'venture synthetic student course pages 20261229010000',
  query: "SELECT to_regprocedure('venture_cmd.student_course_progress_page(uuid,uuid,uuid,text)') IS NOT NULL AS present, obj_description(to_regprocedure('venture_cmd.student_course_progress_page(uuid,uuid,uuid,text)'),'pg_proc') AS marker",
});

migrations.push({
  file: '20261229030000_synthetic_student_lesson_pages.sql',
  marker: 'venture synthetic student lesson pages 20261229030000',
  query: "SELECT to_regprocedure('venture_cmd.student_course_lesson_page(uuid,uuid,uuid,uuid,uuid)') IS NOT NULL AS present, obj_description(to_regprocedure('venture_cmd.student_course_lesson_page(uuid,uuid,uuid,uuid,uuid)'),'pg_proc') AS marker",
});

migrations.push({
  file: '20261230010000_synthetic_course_cohorts.sql',
  marker: 'venture synthetic course cohorts 20261230010000',
  query: "SELECT to_regclass('venture_data.course_cohorts') IS NOT NULL AS present, obj_description(to_regclass('venture_data.course_cohorts'),'pg_class') AS marker",
});

migrations.push({
  file: '20261230030000_synthetic_cohort_timetable.sql',
  marker: 'venture synthetic cohort timetable 20261230030000',
  query: "SELECT to_regclass('venture_data.cohort_sessions') IS NOT NULL AS present, obj_description(to_regclass('venture_data.cohort_sessions'),'pg_class') AS marker",
});

migrations.push({
  file: '20261230033000_synthetic_timetable_indexes.sql',
  marker: 'venture synthetic timetable indexes 20261230033000',
  query: "SELECT to_regclass('venture_data.cohort_sessions_chronological') IS NOT NULL AS present, obj_description(to_regclass('venture_data.cohort_sessions_chronological'),'pg_class') AS marker",
});

migrations.push({
  file: '20270101000000_synthetic_admin_organisation_pagination.sql',
  marker: 'venture synthetic admin organisation page 20270101000000',
  query: "SELECT to_regprocedure('venture_cmd.admin_organisation_page(uuid,uuid)') IS NOT NULL AS present,obj_description(to_regprocedure('venture_cmd.admin_organisation_page(uuid,uuid)'),'pg_proc') AS marker",
});

migrations.push({
  file: '20270101010000_synthetic_studio_course_pages.sql',
  marker: 'venture synthetic studio course page 20270101010000',
  query: "SELECT to_regprocedure('venture_cmd.studio_course_page(uuid,uuid,uuid)') IS NOT NULL AS present,obj_description(to_regprocedure('venture_cmd.studio_course_page(uuid,uuid,uuid)'),'pg_proc') AS marker",
});

migrations.push({
  file: '20270101020000_synthetic_student_workspace_pages.sql',
  marker: 'venture synthetic student quiz page 20270101020000',
  query: "SELECT obj_description(to_regprocedure('venture_cmd.student_quiz_page(uuid,uuid,uuid)'),'pg_proc') IN ('venture synthetic student quiz page 20270101020000','venture synthetic student quiz page family attempt metadata 20270108000000') AS present,CASE obj_description(to_regprocedure('venture_cmd.student_quiz_page(uuid,uuid,uuid)'),'pg_proc') WHEN 'venture synthetic student quiz page family attempt metadata 20270108000000' THEN 'venture synthetic student quiz page 20270101020000' ELSE obj_description(to_regprocedure('venture_cmd.student_quiz_page(uuid,uuid,uuid)'),'pg_proc') END AS marker",
});

migrations.push({
  file: '20270101030000_synthetic_student_lesson_filters.sql',
  marker: 'venture synthetic student lesson search page 20270101030000',
  query: "SELECT to_regprocedure('venture_cmd.student_course_lesson_search_page(uuid,uuid,uuid,uuid,uuid,text,text)') IS NOT NULL AS present,obj_description(to_regprocedure('venture_cmd.student_course_lesson_search_page(uuid,uuid,uuid,uuid,uuid,text,text)'),'pg_proc') AS marker",
});

migrations.push({
  file: '20270101040000_synthetic_student_correction_status.sql',
  marker: 'venture synthetic student lab correction status page 20270101040000',
  query: "SELECT obj_description(to_regprocedure('venture_cmd.student_lab_grade_page(uuid,uuid,uuid)'),'pg_proc') IN ('venture synthetic student lab correction status page 20270101040000','venture synthetic student rubric grade projection 20270101100000') AS present,CASE WHEN obj_description(to_regprocedure('venture_cmd.student_lab_grade_page(uuid,uuid,uuid)'),'pg_proc')='venture synthetic student rubric grade projection 20270101100000' THEN 'venture synthetic student lab correction status page 20270101040000' ELSE obj_description(to_regprocedure('venture_cmd.student_lab_grade_page(uuid,uuid,uuid)'),'pg_proc') END AS marker",
});

migrations.push({
  file: '20270101050000_synthetic_student_notifications.sql',
  marker: 'venture synthetic student notifications read watermark 20270101050000',
  query: "SELECT to_regclass('venture_data.student_notification_reads') IS NOT NULL AS present,obj_description(to_regclass('venture_data.student_notification_reads'),'pg_class') AS marker",
});

migrations.push({
  file: '20270101060000_synthetic_student_notification_cursor_precision.sql',
  marker: 'venture synthetic student notification cursor precision 20270101060000',
  query: "SELECT obj_description(to_regprocedure('venture_cmd.student_notifications_page(uuid,uuid,timestamptz,uuid,text)'),'pg_proc') IN ('venture synthetic student notification cursor precision 20270101060000','venture synthetic student support response notifications 20270113000000') AS present,obj_description(to_regprocedure('venture_cmd.student_notifications_page(uuid,uuid,timestamptz,uuid,text)'),'pg_proc') AS marker",
});

migrations.push({
  file: '20270101070000_synthetic_studio_assessment_pagination.sql',
  marker: 'venture synthetic studio quiz catalog cursor page 20270101070000',
  query: "SELECT obj_description(to_regprocedure('venture_cmd.studio_quiz_catalog_page(uuid,uuid,uuid,text,uuid)'),'pg_proc')='venture synthetic studio quiz catalog cursor page 20270101070000' AND obj_description(to_regprocedure('venture_cmd.studio_lab_catalog_page(uuid,uuid,uuid,text,uuid)'),'pg_proc')='venture synthetic studio lab catalog cursor page 20270101070000' AS present,obj_description(to_regprocedure('venture_cmd.studio_quiz_catalog_page(uuid,uuid,uuid,text,uuid)'),'pg_proc') AS marker",
});

migrations.push({
  file: '20270101080000_synthetic_studio_lesson_pagination.sql',
  marker: 'venture synthetic studio lesson cursor page 20270101080000',
  query: "SELECT to_regprocedure('venture_cmd.studio_lesson_page(uuid,uuid,uuid,boolean,integer,timestamptz,uuid)') IS NOT NULL AS present,obj_description(to_regprocedure('venture_cmd.studio_lesson_page(uuid,uuid,uuid,boolean,integer,timestamptz,uuid)'),'pg_proc') AS marker",
});

migrations.push({
  file: '20270101090000_synthetic_quiz_grade_notifications.sql',
  marker: 'venture synthetic student quiz grade notifications 20270101090000',
  query: "SELECT obj_description(to_regprocedure('venture_cmd.student_notifications_page(uuid,uuid,timestamptz,uuid,text)'),'pg_proc') IN ('venture synthetic student quiz grade notifications 20270101090000','venture synthetic student support response notifications 20270113000000') AS present,obj_description(to_regprocedure('venture_cmd.student_notifications_page(uuid,uuid,timestamptz,uuid,text)'),'pg_proc') AS marker",
});

migrations.push({
  file: '20270101100000_synthetic_lab_rubrics.sql',
  marker: 'venture synthetic student rubric grade projection 20270101100000',
  query: "SELECT obj_description(to_regprocedure('venture_cmd.student_lab_grade_page(uuid,uuid,uuid)'),'pg_proc')='venture synthetic student rubric grade projection 20270101100000' AND to_regclass('venture_data.lab_rubric_criteria') IS NOT NULL AS present,obj_description(to_regprocedure('venture_cmd.student_lab_grade_page(uuid,uuid,uuid)'),'pg_proc') AS marker",
});

migrations.push({
  file: '20270101110000_synthetic_support_requests.sql',
  marker: 'venture synthetic scoped support intake 20270101110000',
  query: "SELECT obj_description(to_regprocedure('venture_cmd.create_support_request(uuid,uuid,text,uuid,text,text,text)'),'pg_proc')='venture synthetic scoped support intake 20270101110000' AND obj_description(to_regprocedure('venture_cmd.admin_support_request_page(uuid,timestamptz,uuid)'),'pg_proc')='venture synthetic platform admin support queue 20270101110000' AND to_regclass('venture_data.support_requests') IS NOT NULL AS present,obj_description(to_regprocedure('venture_cmd.create_support_request(uuid,uuid,text,uuid,text,text,text)'),'pg_proc') AS marker",
});

migrations.push({
  file: '20270102000000_synthetic_admin_person_access.sql',
  marker: 'venture synthetic platform account revocation 20270102000000',
  query: "SELECT obj_description(to_regclass('venture_audit.person_access_events'),'pg_class')='venture synthetic platform account revocation 20270102000000' AND obj_description(to_regprocedure('venture_cmd.admin_person_access_page(uuid,uuid)'),'pg_proc')='venture synthetic admin person access page 20270102000000' AND obj_description(to_regprocedure('venture_cmd.admin_revoke_person_access(uuid,uuid,uuid,text)'),'pg_proc')='venture synthetic admin person access revocation 20270102000000' AS present,obj_description(to_regclass('venture_audit.person_access_events'),'pg_class') AS marker",
});

migrations.push({
  file: '20270103000000_synthetic_admin_person_eligibility.sql',
  marker: 'venture synthetic platform account eligibility renewal 20270103000000',
  query: "SELECT obj_description(to_regclass('venture_audit.person_eligibility_events'),'pg_class')='venture synthetic platform account eligibility renewal 20270103000000' AND obj_description(to_regprocedure('venture_cmd.admin_renew_person_eligibility(uuid,uuid,uuid,integer,text)'),'pg_proc')='venture synthetic admin person eligibility renewal 20270103000000' AS present,obj_description(to_regclass('venture_audit.person_eligibility_events'),'pg_class') AS marker",
});

migrations.push({
  file: '20270104000000_synthetic_student_continue_lesson.sql',
  marker: 'venture synthetic student dashboard next unfinished lesson 20270104000000',
  query: "SELECT obj_description(to_regprocedure('venture_cmd.student_dashboard_lesson_page(uuid,uuid,uuid,uuid)'),'pg_proc')='venture synthetic student dashboard next unfinished lesson 20270104000000' AS present,obj_description(to_regprocedure('venture_cmd.student_dashboard_lesson_page(uuid,uuid,uuid,uuid)'),'pg_proc') AS marker",
});

migrations.push({
  file: '20270104010000_synthetic_student_dashboard_outline_order.sql',
  marker: 'venture synthetic student dashboard authored outline order 20270104010000',
  query: "SELECT obj_description(to_regprocedure('venture_cmd.student_dashboard_lesson_page(uuid,uuid,uuid,uuid)'),'pg_proc')='venture synthetic student dashboard authored outline order 20270104010000' AS present,obj_description(to_regprocedure('venture_cmd.student_dashboard_lesson_page(uuid,uuid,uuid,uuid)'),'pg_proc') AS marker",
});

migrations.push({
  file: '20270105000000_synthetic_workspace_discovery_pages.sql',
  marker: 'venture synthetic paged workspace discovery 20270105000000',
  query: "SELECT obj_description(to_regprocedure('venture_cmd.list_workspaces_page(uuid,text,uuid)'),'pg_proc')='venture synthetic paged workspace discovery 20270105000000' AS present,obj_description(to_regprocedure('venture_cmd.list_workspaces_page(uuid,text,uuid)'),'pg_proc') AS marker",
});

migrations.push({
  file: '20270105010000_synthetic_lab_correction_history_pages.sql',
  marker: 'venture synthetic role-scoped correction history page 20270105010000',
  query: "SELECT obj_description(to_regprocedure('venture_cmd.lab_correction_page(uuid,uuid,uuid,timestamptz,uuid)'),'pg_proc')='venture synthetic role-scoped correction history page 20270105010000' AS present,obj_description(to_regprocedure('venture_cmd.lab_correction_page(uuid,uuid,uuid,timestamptz,uuid)'),'pg_proc') AS marker",
});

migrations.push({
  file: '20270106000000_synthetic_enrollment_completion_policy_assignments.sql',
  marker: 'venture synthetic enrollment completion policy assignments 20270106000000',
  query: "SELECT obj_description(to_regclass('venture_data.enrollment_completion_policy_assignments'),'pg_class')='venture synthetic enrollment completion policy assignments 20270106000000' AND obj_description(to_regprocedure('venture_cmd.assign_enrollment_completion_policy(uuid,uuid,uuid,uuid,integer,integer,uuid)'),'pg_proc')='venture synthetic enrollment completion policy assignment 20270106000000' AS present,obj_description(to_regclass('venture_data.enrollment_completion_policy_assignments'),'pg_class') AS marker",
});

migrations.push({
  file: '20270107000000_synthetic_cohort_invitations.sql',
  marker: 'venture synthetic cohort invitations 20270107000000',
  query: "SELECT obj_description(to_regclass('venture_data.cohort_invitations'),'pg_class')='venture synthetic cohort invitations 20270107000000' AND obj_description(to_regprocedure('venture_cmd.create_cohort_invitation(uuid,uuid,uuid,uuid,uuid,integer,bytea,uuid)'),'pg_proc')='venture synthetic cohort invitation create 20270107000000' AS present,obj_description(to_regclass('venture_data.cohort_invitations'),'pg_class') AS marker",
});

migrations.push({
  file: '20270108000000_synthetic_quiz_family_attempt_policy.sql',
  marker: 'venture synthetic quiz family attempt policy 20270108000000',
  query: "SELECT obj_description(to_regclass('venture_data.quiz_attempt_policies'),'pg_class')='venture synthetic quiz family attempt policy 20270108000000' AND obj_description(to_regprocedure('venture_cmd.quiz_attempt_policy_state(uuid,uuid,uuid)'),'pg_proc')='venture synthetic quiz family attempt policy 20270108000000' AND obj_description(to_regprocedure('venture_cmd.save_quiz_attempt_policy(uuid,uuid,uuid,integer)'),'pg_proc')='venture synthetic quiz family attempt policy 20270108000000' AND obj_description(to_regprocedure('venture_cmd.start_studio_quiz(uuid,uuid,uuid)'),'pg_proc')='venture synthetic quiz family attempt policy start guard 20270108000000' AS present,obj_description(to_regclass('venture_data.quiz_attempt_policies'),'pg_class') AS marker",
});

migrations.push({
  file: '20270109000000_synthetic_student_lab_submission_history.sql',
  marker: 'venture synthetic student own lab submission history page 20270109000000',
  query: "SELECT to_regclass('venture_data.text_lab_submission_student_history_idx') IS NOT NULL AND obj_description(to_regprocedure('venture_cmd.student_lab_submission_history_page(uuid,uuid,timestamptz,uuid)'),'pg_proc')='venture synthetic student own lab submission history page 20270109000000' AND obj_description(to_regprocedure('venture_cmd.lock_student_lab_history(uuid,uuid)'),'pg_proc')='venture synthetic internal student lab history lifecycle lock 20270109000000' AS present,obj_description(to_regprocedure('venture_cmd.student_lab_submission_history_page(uuid,uuid,timestamptz,uuid)'),'pg_proc') AS marker",
});

migrations.push({
  file: '20270110000000_synthetic_student_account_summary.sql',
  marker: 'venture synthetic student own account summary 20270110000000',
  query: "SELECT obj_description(to_regprocedure('venture_cmd.student_account_summary(uuid,uuid)'),'pg_proc')='venture synthetic student own account summary 20270110000000' AS present,obj_description(to_regprocedure('venture_cmd.student_account_summary(uuid,uuid)'),'pg_proc') AS marker",
});

migrations.push({
  file: '20270111000000_synthetic_organisation_approval_core.sql',
  marker: 'venture synthetic internal organisation approval guard 20270111000000',
  query: "SELECT to_regprocedure('venture_cmd.require_approved_org(uuid)') IS NOT NULL AND EXISTS(SELECT FROM information_schema.columns WHERE table_schema='venture_data' AND table_name='organizations' AND column_name='approval_state') AS present,obj_description(to_regprocedure('venture_cmd.require_approved_org(uuid)'),'pg_proc') AS marker",
});

migrations.push({
  file: '20270111100000_synthetic_organisation_approval_student_gates.sql',
  marker: 'venture synthetic student organisation approval gates 20270111100000',
  query: "SELECT position('venture_cmd.require_approved_org(p_org)' IN (SELECT prosrc FROM pg_proc WHERE oid='venture_cmd.student_course_progress_page(uuid,uuid,uuid,text)'::regprocedure))>0 AND position('venture_cmd.require_approved_org(p_org)' IN (SELECT prosrc FROM pg_proc WHERE oid='venture_cmd.read_options(uuid,uuid,uuid,uuid)'::regprocedure))>0 AS present,'venture synthetic student organisation approval gates 20270111100000'::text AS marker",
});

migrations.push({
  file: '20270111200000_synthetic_organisation_approval_staff_gates.sql',
  marker: 'venture synthetic staff organisation approval gates 20270111200000',
  query: "SELECT position('venture_cmd.require_approved_org' IN (SELECT prosrc FROM pg_proc WHERE oid='venture_cmd.enroll_student(uuid,uuid,uuid,uuid)'::regprocedure))>0 AND position('venture_cmd.require_approved_org' IN (SELECT prosrc FROM pg_proc WHERE oid='venture_cmd.create_support_request(uuid,uuid,text,uuid,text,text,text)'::regprocedure))>0 AND position('venture_cmd.require_approved_org' IN (SELECT prosrc FROM pg_proc WHERE oid='venture_cmd.studio_lab_catalog_v2(uuid,uuid,uuid)'::regprocedure))>0 AND position('venture_cmd.require_approved_org' IN (SELECT prosrc FROM pg_proc WHERE oid='venture_cmd.studio_quiz_catalog_v2(uuid,uuid,uuid)'::regprocedure))>0 AS present,'venture synthetic staff organisation approval gates 20270111200000'::text AS marker",
});

migrations.push({
  file: '20270112000000_synthetic_organisation_approval_admin.sql',
  marker: 'venture synthetic admin organisation approval decision 20270112000000',
  query: "SELECT obj_description(to_regprocedure('venture_cmd.admin_set_organisation_approval(uuid,uuid,text,uuid,text)'),'pg_proc')='venture synthetic admin organisation approval decision 20270112000000' AND obj_description(to_regprocedure('venture_cmd.admin_organisation_approval_history_page(uuid,uuid,timestamptz,uuid)'),'pg_proc')='venture synthetic admin organisation approval history 20270112000000' AS present,obj_description(to_regprocedure('venture_cmd.admin_set_organisation_approval(uuid,uuid,text,uuid,text)'),'pg_proc') AS marker",
});

migrations.push({
  file: '20270113000000_synthetic_student_support_notifications.sql',
  marker: 'venture synthetic student support response notifications 20270113000000',
  query: "SELECT obj_description(to_regprocedure('venture_cmd.student_notifications_page(uuid,uuid,timestamptz,uuid,text)'),'pg_proc')='venture synthetic student support response notifications 20270113000000' AND EXISTS(SELECT FROM pg_attribute WHERE attrelid=to_regclass('venture_data.support_requests') AND attname='staff_response_at' AND NOT attisdropped) AND EXISTS(SELECT FROM pg_policy WHERE polrelid=to_regclass('venture_data.support_requests') AND polname='student_notification_support_response_read') AS present,obj_description(to_regprocedure('venture_cmd.student_notifications_page(uuid,uuid,timestamptz,uuid,text)'),'pg_proc') AS marker",
});

migrations.push({
  file: '20270114000000_synthetic_student_support_request_detail.sql',
  marker: 'venture synthetic scoped student support request detail 20270114000000',
  query: "SELECT obj_description(to_regprocedure('venture_cmd.student_support_request_detail(uuid,uuid,uuid)'),'pg_proc')='venture synthetic scoped student support request detail 20270114000000' AND position('venture_cmd.require_approved_org(p_org)' IN coalesce((SELECT prosrc FROM pg_proc WHERE oid=to_regprocedure('venture_cmd.student_support_request_detail(uuid,uuid,uuid)')),''))>0 AND coalesce(has_function_privilege('venture_gateway',to_regprocedure('venture_cmd.student_support_request_detail(uuid,uuid,uuid)'),'EXECUTE'),false) AND NOT coalesce(has_function_privilege('anon',to_regprocedure('venture_cmd.student_support_request_detail(uuid,uuid,uuid)'),'EXECUTE'),false) AND NOT coalesce(has_function_privilege('authenticated',to_regprocedure('venture_cmd.student_support_request_detail(uuid,uuid,uuid)'),'EXECUTE'),false) AND NOT has_table_privilege('venture_gateway','venture_data.support_requests','SELECT') AS present,obj_description(to_regprocedure('venture_cmd.student_support_request_detail(uuid,uuid,uuid)'),'pg_proc') AS marker",
});

migrations.push({
  file: '20270115000000_synthetic_student_quiz_attempt_history.sql',
  marker: 'venture synthetic private paged student quiz attempt history 20270115000000',
  query: "SELECT obj_description(to_regprocedure('venture_cmd.student_quiz_attempt_history_page(uuid,uuid,timestamptz,uuid)'),'pg_proc')='venture synthetic private paged student quiz attempt history 20270115000000' AND to_regclass('venture_data.student_quiz_attempt_history_idx') IS NOT NULL AND coalesce(has_function_privilege('venture_gateway',to_regprocedure('venture_cmd.student_quiz_attempt_history_page(uuid,uuid,timestamptz,uuid)'),'EXECUTE'),false) AND NOT coalesce(has_function_privilege('anon',to_regprocedure('venture_cmd.student_quiz_attempt_history_page(uuid,uuid,timestamptz,uuid)'),'EXECUTE'),false) AND NOT coalesce(has_function_privilege('authenticated',to_regprocedure('venture_cmd.student_quiz_attempt_history_page(uuid,uuid,timestamptz,uuid)'),'EXECUTE'),false) AND NOT has_table_privilege('venture_gateway','venture_data.attempts','SELECT') AS present,obj_description(to_regprocedure('venture_cmd.student_quiz_attempt_history_page(uuid,uuid,timestamptz,uuid)'),'pg_proc') AS marker",
});

migrations.push({
  file: '20270116000000_synthetic_course_staff_management.sql',
  marker: 'venture synthetic private course staff roster page 20270116000000',
  query: "SELECT obj_description(to_regprocedure('venture_cmd.course_staff_page(uuid,uuid,uuid,uuid)'),'pg_proc')='venture synthetic private course staff roster page 20270116000000' AND obj_description(to_regprocedure('venture_cmd.course_staff_candidate_page(uuid,uuid,uuid,uuid)'),'pg_proc')='venture synthetic eligible author candidate page 20270116000000' AND obj_description(to_regprocedure('venture_cmd.manage_course_staff(uuid,uuid,uuid,integer,uuid,text,uuid,boolean)'),'pg_proc')='venture synthetic versioned course staff manager command 20270116000000' AND EXISTS(SELECT FROM pg_attribute WHERE attrelid=to_regclass('venture_data.course_staff') AND attname='can_manage_staff' AND NOT attisdropped) AND coalesce(has_function_privilege('venture_gateway',to_regprocedure('venture_cmd.manage_course_staff(uuid,uuid,uuid,integer,uuid,text,uuid,boolean)'),'EXECUTE'),false) AND NOT coalesce(has_function_privilege('anon',to_regprocedure('venture_cmd.manage_course_staff(uuid,uuid,uuid,integer,uuid,text,uuid,boolean)'),'EXECUTE'),false) AND NOT coalesce(has_function_privilege('authenticated',to_regprocedure('venture_cmd.manage_course_staff(uuid,uuid,uuid,integer,uuid,text,uuid,boolean)'),'EXECUTE'),false) AND NOT has_table_privilege('venture_gateway','venture_data.course_staff','SELECT') AND NOT has_table_privilege('venture_gateway','venture_audit.course_staff_events','SELECT') AS present,obj_description(to_regprocedure('venture_cmd.course_staff_page(uuid,uuid,uuid,uuid)'),'pg_proc') AS marker",
});

const db = new Client(syntheticAdminConfig());
const supersededMarkers = new Map<string, Set<string>>([
  ['20270101060000_synthetic_student_notification_cursor_precision.sql', new Set(['venture synthetic student support response notifications 20270113000000'])],
  ['20270101090000_synthetic_quiz_grade_notifications.sql', new Set(['venture synthetic student support response notifications 20270113000000'])],
]);
try {
  await db.connect();
  await db.query("BEGIN; SET LOCAL lock_timeout = '5s'; SET LOCAL statement_timeout = '15s'");
  await db.query('SELECT pg_advisory_xact_lock(426753203)');
  const { rows: [base] } = await db.query("SELECT obj_description(to_regnamespace('venture_cmd'),'pg_namespace') AS marker");
  if (base.marker !== 'venture synthetic development 20261216153203') throw new Error('Foundation marker mismatch');
  for (const migration of migrations) {
    const { rows: [state] } = await db.query(migration.query);
    if (state.present && state.marker !== migration.marker && !supersededMarkers.get(migration.file)?.has(state.marker)) throw new Error('Unrecognised migration state');
    if (!state.present) {
      console.log('Applying ' + migration.file + ' (state marker: ' + String(state.marker ?? 'none') + ')');
      const source = (await readFile(new URL('../supabase/migrations/' + migration.file, import.meta.url), 'utf8')).replace(/^\uFEFF/, '');
      const body = source.match(/^BEGIN;\r?\n([\s\S]+)\r?\nCOMMIT;\s*$/)?.[1];
      if (!body) throw new Error('Expected one migration transaction');
      await db.query(body);
      const verified = await db.query(migration.query);
      if (verified.rows[0]?.marker !== migration.marker) throw new Error('Migration marker verification failed');
    }
    console.log('Verified ' + migration.file);
  }
  await db.query('COMMIT');
} catch (error) {
  const diagnostic = error as { code?: string; message?: string };
  const message = typeof diagnostic.message === 'string'
    ? diagnostic.message.replace(/postgres(?:ql)?:\/\/\S+/gi, '[redacted connection]').slice(0, 240)
    : 'No provider message';
  console.error('Synthetic migration failed:', diagnostic.code ?? 'unknown', message);
  process.exitCode = 1;
} finally {
  await db.end();
}
