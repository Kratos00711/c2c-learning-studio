#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
# Force local Unix socket and fixed disposable DB; never pass a production URL.
export PGHOST=/var/run/postgresql PGPORT=5432 PGUSER=postgres PGDATABASE=venture_test_local
unset PGSERVICE PGSERVICEFILE PGOPTIONS
psql=(psql -X -v ON_ERROR_STOP=1 -qAt)
[[ "$("${psql[@]}" -c "SELECT current_database()='venture_test_local' AND current_setting('is_superuser')='on' AND inet_server_addr() IS NULL")" == t ]]
[[ "$("${psql[@]}" -c "SELECT count(*) FROM pg_roles WHERE rolname IN ('venture_gateway','venture_worker','venture_reader','venture_grader','venture_limiter','venture_access_reader')")" == 0 ]] || { echo 'Fresh disposable cluster required; see README.'; exit 1; }
# Install pgTAP before reference migration changes the creator's default EXECUTE grants.
"${psql[@]}" -c 'CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA public;'
"${psql[@]}" -f db/001_security_slice.sql
"${psql[@]}" -f db/002_rate_limit.sql
"${psql[@]}" -f db/003_workspace_access.sql
out=$(mktemp)
trap 'rm -f "$out"' EXIT
for suite in 001_security:59 002_rate_limit:14 003_workspace_access:16; do
  name=${suite%:*}; expected=${suite#*:}
  "${psql[@]}" -f "tests/$name.sql" | tee "$out"
  awk -v expected="$expected" '
 /^1\.\.[0-9]+$/ {plan=substr($0,4)+0; plans++}
 /^ok [0-9]+/ {passed++}
 /^not ok [0-9]+/ {failed++}
 /^Bail out!/ {failed++}
 END {if (plans!=1 || plan!=expected || passed!=plan || failed>0) {print "FAIL: plan=" plan ", passed=" passed ", failed=" failed; exit 1} print "PASS: " passed " pgTAP assertions"}
' "$out"

done
# Apply the synthetic workflow upgrades to the disposable cluster.
"${psql[@]}" -f supabase/migrations/20261216201653_synthetic_course_quiz_workflow.sql
"${psql[@]}" -f supabase/migrations/20261216202445_synthetic_course_enrollment.sql
"${psql[@]}" -f supabase/migrations/20261216203035_synthetic_student_directory.sql
"${psql[@]}" -f supabase/migrations/20261216204339_synthetic_operator_onboarding.sql
"${psql[@]}" -f supabase/migrations/20261216210514_synthetic_text_labs.sql
"${psql[@]}" -f supabase/migrations/20261217032321_synthetic_lab_review.sql
"${psql[@]}" -f supabase/migrations/20261217033338_synthetic_lab_review_queue_fix.sql
"${psql[@]}" -f supabase/migrations/20261217034120_synthetic_lab_grade_corrections.sql
"${psql[@]}" -f supabase/migrations/20261217064634_synthetic_correction_rejection_locks.sql
"${psql[@]}" -f supabase/migrations/20261217065923_synthetic_lab_lifecycle_locks.sql
"${psql[@]}" -f supabase/migrations/20261217071110_synthetic_other_lifecycle_locks.sql
"${psql[@]}" -f supabase/migrations/20261217163104_synthetic_lessons_progress.sql
"${psql[@]}" -f supabase/migrations/20261217164025_synthetic_workspace_discovery.sql
"${psql[@]}" -f supabase/migrations/20261217174423_synthetic_course_progress.sql
"${psql[@]}" -f supabase/migrations/20261217184800_synthetic_studio_lesson_library.sql
"${psql[@]}" -f supabase/migrations/20261217190529_synthetic_studio_assessment_library.sql
"${psql[@]}" -f supabase/migrations/20261220144713_synthetic_student_lab_receipt.sql
"${psql[@]}" -f supabase/migrations/20261220150437_synthetic_lab_drafts.sql
"${psql[@]}" -f supabase/migrations/20261220173825_synthetic_versioned_lab_submission.sql
"${psql[@]}" -f supabase/migrations/20261220174346_synthetic_legacy_submission_draft_guard.sql
"${psql[@]}" -f supabase/migrations/20261221053055_synthetic_student_course_lessons.sql
"${psql[@]}" -f supabase/migrations/20261221060553_synthetic_admin_organisation_overview.sql
"${psql[@]}" -f supabase/migrations/20261221061435_synthetic_admin_organisation_suspension.sql
"${psql[@]}" -f supabase/migrations/20261221101603_synthetic_lesson_revision_authoring.sql
"${psql[@]}" -f supabase/migrations/20261221102045_synthetic_lesson_revision_student.sql
"${psql[@]}" -f supabase/migrations/20261221120000_synthetic_lesson_revision_history.sql
"${psql[@]}" -f supabase/migrations/20261221130000_synthetic_lab_starters.sql
"${psql[@]}" -f supabase/migrations/20261221140000_synthetic_lab_cases.sql
"${psql[@]}" -f supabase/migrations/20261221150000_synthetic_quiz_attempt_status.sql
"${psql[@]}" -f supabase/migrations/20261226193810_synthetic_lesson_history_pagination.sql
"${psql[@]}" -f supabase/migrations/20261226194806_synthetic_course_lesson_order.sql
"${psql[@]}" -f supabase/migrations/20261226195711_synthetic_admin_status_history.sql
"${psql[@]}" -f supabase/migrations/20261226200433_synthetic_enrollment_directory_pages.sql
"${psql[@]}" -f tests/004_lessons.sql | tee "$out"
awk '
 /^1\.\.[0-9]+$/ {plan=substr($0,4)+0; plans++}
 /^ok [0-9]+/ {passed++}
 /^not ok [0-9]+/ {failed++}
 /^Bail out!/ {failed++}
 END {if (plans!=1 || plan!=85 || passed!=plan || failed>0) {print "FAIL: workflow plan=" plan ", passed=" passed ", failed=" failed; exit 1} print "PASS: " passed " workflow pgTAP assertions"}
' "$out"

"${psql[@]}" -f tests/005_admin_status.sql | tee "$out"
awk '
 /^1\.\.[0-9]+$/ {plan=substr($0,4)+0; plans++}
 /^ok [0-9]+/ {passed++}
 /^not ok [0-9]+/ {failed++}
 /^Bail out!/ {failed++}
 END {if (plans!=1 || plan!=39 || passed!=plan || failed>0) {print "FAIL: admin status plan=" plan ", passed=" passed ", failed=" failed; exit 1} print "PASS: " passed " admin status pgTAP assertions"}
' "$out"

"${psql[@]}" -f tests/006_lesson_revision_authoring.sql | tee "$out"
awk '
 /^1\.\.[0-9]+$/ {plan=substr($0,4)+0; plans++}
 /^ok [0-9]+/ {passed++}
 /^not ok [0-9]+/ {failed++}
 /^Bail out!/ {failed++}
 END {if (plans!=1 || plan!=71 || passed!=plan || failed>0) {print "FAIL: revision authoring plan=" plan ", passed=" passed ", failed=" failed; exit 1} print "PASS: " passed " revision authoring pgTAP assertions"}
' "$out"
"${psql[@]}" -f tests/007_lesson_revision_student.sql | tee "$out"
awk '
 /^1\.\.[0-9]+$/ {plan=substr($0,4)+0; plans++}
 /^ok [0-9]+/ {passed++}
 /^not ok [0-9]+/ {failed++}
 /^Bail out!/ {failed++}
 END {if (plans!=1 || plan!=30 || passed!=plan || failed>0) {print "FAIL: revision student plan=" plan ", passed=" passed ", failed=" failed; exit 1} print "PASS: " passed " revision student pgTAP assertions"}
' "$out"
"${psql[@]}" -f tests/008_lab_starters.sql | tee "$out"
awk '
 /^1\.\.[0-9]+$/ {plan=substr($0,4)+0; plans++}
 /^ok [0-9]+/ {passed++}
 /^not ok [0-9]+/ {failed++}
 /^Bail out!/ {failed++}
 END {if (plans!=1 || plan!=28 || passed!=plan || failed>0) {print "FAIL: lab starter plan=" plan ", passed=" passed ", failed=" failed; exit 1} print "PASS: " passed " lab starter pgTAP assertions"}
' "$out"
"${psql[@]}" -f tests/009_lab_cases.sql | tee "$out"
awk '
 /^1\.\.[0-9]+$/ {plan=substr($0,4)+0; plans++}
 /^ok [0-9]+/ {passed++}
 /^not ok [0-9]+/ {failed++}
 /^Bail out!/ {failed++}
 END {if (plans!=1 || plan!=33 || passed!=plan || failed>0) {print "FAIL: lab cases plan=" plan ", passed=" passed ", failed=" failed; exit 1} print "PASS: " passed " lab case pgTAP assertions"}
' "$out"
"${psql[@]}" -f tests/010_quiz_attempt_status.sql | tee "$out"
awk '
 /^1\.\.[0-9]+$/ {plan=substr($0,4)+0; plans++}
 /^ok [0-9]+/ {passed++}
 /^not ok [0-9]+/ {failed++}
 /^Bail out!/ {failed++}
 END {if (plans!=1 || plan!=33 || passed!=plan || failed>0) {print "FAIL: quiz status plan=" plan ", passed=" passed ", failed=" failed; exit 1} print "PASS: " passed " quiz status pgTAP assertions"}
' "$out"
"${psql[@]}" -f supabase/migrations/20261228090000_synthetic_review_queue_pages.sql
"${psql[@]}" -f tests/012_review_pages.sql | tee "$out"
awk '
 /^1\.\.[0-9]+$/ {plan=substr($0,4)+0; plans++}
 /^ok [0-9]+/ {passed++}
 /^not ok [0-9]+/ {failed++}
 /^Bail out!/ {failed++}
 END {if (plans!=1 || plan!=18 || passed!=plan || failed>0) {print "FAIL: review pages plan=" plan ", passed=" passed ", failed=" failed; exit 1} print "PASS: " passed " review page pgTAP assertions"}
' "$out"
"${psql[@]}" -f supabase/migrations/20261228093000_synthetic_review_queue_search.sql
"${psql[@]}" -f tests/013_review_search.sql | tee "$out"
awk '
 /^1\.\.[0-9]+$/ {plan=substr($0,4)+0; plans++}
 /^ok [0-9]+/ {passed++}
 /^not ok [0-9]+/ {failed++}
 /^Bail out!/ {failed++}
 END {if (plans!=1 || plan!=16 || passed!=plan || failed>0) {print "FAIL: review search plan=" plan ", passed=" passed ", failed=" failed; exit 1} print "PASS: " passed " review search pgTAP assertions"}
' "$out"
"${psql[@]}" -f supabase/migrations/20261228110000_synthetic_quiz_revisions.sql
"${psql[@]}" -f tests/014_quiz_revisions.sql | tee "$out"
awk '
 /^1\.\.[0-9]+$/ {plan=substr($0,4)+0; plans++}
 /^ok [0-9]+/ {passed++}
 /^not ok [0-9]+/ {failed++}
 /^Bail out!/ {failed++}
 END {if (plans!=1 || plan!=34 || passed!=plan || failed>0) {print "FAIL: quiz revisions plan=" plan ", passed=" passed ", failed=" failed; exit 1} print "PASS: " passed " quiz revision pgTAP assertions"}
' "$out"
"${psql[@]}" -f supabase/migrations/20261228130000_synthetic_lab_revisions.sql
"${psql[@]}" -f tests/015_lab_revisions.sql | tee "$out"
awk '
 /^1\.\.[0-9]+$/ {plan=substr($0,4)+0; plans++}
 /^ok [0-9]+/ {passed++}
 /^not ok [0-9]+/ {failed++}
 /^Bail out!/ {failed++}
 END {if (plans!=1 || plan!=39 || passed!=plan || failed>0) {print "FAIL: lab revisions plan=" plan ", passed=" passed ", failed=" failed; exit 1} print "PASS: " passed " lab revision pgTAP assertions"}
' "$out"
"${psql[@]}" -f supabase/migrations/20261228150000_synthetic_edition_inspection.sql
"${psql[@]}" -f tests/016_edition_inspection.sql | tee "$out"
awk '
 /^1\.\.[0-9]+$/ {plan=substr($0,4)+0; plans++}
 /^ok [0-9]+/ {passed++}
 /^not ok [0-9]+/ {failed++}
 /^Bail out!/ {failed++}
 END {if (plans!=1 || plan!=26 || passed!=plan || failed>0) {print "FAIL: edition inspection plan=" plan ", passed=" passed ", failed=" failed; exit 1} print "PASS: " passed " edition inspection pgTAP assertions"}
' "$out"
"${psql[@]}" -f tests/011_enrollment_directory.sql | tee "$out"
awk '
 /^1\.\.[0-9]+$/ {plan=substr($0,4)+0; plans++}
 /^ok [0-9]+/ {passed++}
 /^not ok [0-9]+/ {failed++}
 /^Bail out!/ {failed++}
 END {if (plans!=1 || plan!=16 || passed!=plan || failed>0) {print "FAIL: enrollment directory plan=" plan ", passed=" passed ", failed=" failed; exit 1} print "PASS: " passed " enrollment directory pgTAP assertions"}
' "$out"

"${psql[@]}" -f supabase/migrations/20261228170000_synthetic_completion_rules.sql
"${psql[@]}" -f tests/017_completion_rules.sql | tee "$out"
awk '
 /^1\.\.[0-9]+$/ {plan=substr($0,4)+0; plans++}
 /^ok [0-9]+/ {passed++}
 /^not ok [0-9]+/ {failed++}
 /^Bail out!/ {failed++}
 END {if (plans!=1 || plan!=40 || passed!=plan || failed>0) {print "FAIL: completion rules plan=" plan ", passed=" passed ", failed=" failed; exit 1} print "PASS: " passed " completion rule pgTAP assertions"}
' "$out"

"${psql[@]}" -f supabase/migrations/20261228190000_synthetic_quiz_grade_release.sql
"${psql[@]}" -f tests/018_quiz_grade_release.sql | tee "$out"
awk '
 /^1\.\.[0-9]+$/ {plan=substr($0,4)+0; plans++}
 /^ok [0-9]+/ {passed++}
 /^not ok [0-9]+/ {failed++}
 /^Bail out!/ {failed++}
 END {if (plans!=1 || plan!=37 || passed!=plan || failed>0) {print "FAIL: quiz grade release plan=" plan ", passed=" passed ", failed=" failed; exit 1} print "PASS: " passed " quiz grade release pgTAP assertions"}
' "$out"

"${psql[@]}" -f supabase/migrations/20261228210000_synthetic_private_completion.sql
"${psql[@]}" -f tests/019_private_completion.sql | tee "$out"
awk '
 /^1\.\.[0-9]+$/ {plan=substr($0,4)+0; plans++}
 /^ok [0-9]+/ {passed++}
 /^not ok [0-9]+/ {failed++}
 /^Bail out!/ {failed++}
 END {if (plans!=1 || plan!=51 || passed!=plan || failed>0) {print "FAIL: private completion plan=" plan ", passed=" passed ", failed=" failed; exit 1} print "PASS: " passed " private completion pgTAP assertions"}
' "$out"

"${psql[@]}" -f supabase/migrations/20261228230000_synthetic_staff_completion.sql
"${psql[@]}" -f tests/020_staff_completion.sql | tee "$out"
awk '
 /^1\.\.[0-9]+$/ {plan=substr($0,4)+0; plans++}
 /^ok [0-9]+/ {passed++}
 /^not ok [0-9]+/ {failed++}
 /^Bail out!/ {failed++}
 END {if (plans!=1 || plan!=35 || passed!=plan || failed>0) {print "FAIL: staff completion plan=" plan ", passed=" passed ", failed=" failed; exit 1} print "PASS: " passed " staff completion pgTAP assertions"}
' "$out"

"${psql[@]}" -f supabase/migrations/20261229010000_synthetic_student_course_pages.sql
"${psql[@]}" -f tests/021_student_course_pages.sql | tee "$out"
awk '
 /^1\.\.[0-9]+$/ {plan=substr($0,4)+0; plans++}
 /^ok [0-9]+/ {passed++}
 /^not ok [0-9]+/ {failed++}
 /^Bail out!/ {failed++}
 END {if (plans!=1 || plan!=26 || passed!=plan || failed>0) {print "FAIL: student course pages plan=" plan ", passed=" passed ", failed=" failed; exit 1} print "PASS: " passed " student course page pgTAP assertions"}
' "$out"

"${psql[@]}" -f supabase/migrations/20261229030000_synthetic_student_lesson_pages.sql
"${psql[@]}" -f tests/022_student_lesson_pages.sql | tee "$out"
awk '
 /^1\.\.[0-9]+$/ {plan=substr($0,4)+0; plans++}
 /^ok [0-9]+/ {passed++}
 /^not ok [0-9]+/ {failed++}
 /^Bail out!/ {failed++}
 END {if (plans!=1 || plan!=33 || passed!=plan || failed>0) {print "FAIL: student lesson pages plan=" plan ", passed=" passed ", failed=" failed; exit 1} print "PASS: " passed " student lesson page pgTAP assertions"}
' "$out"

"${psql[@]}" -f supabase/migrations/20261230010000_synthetic_course_cohorts.sql
"${psql[@]}" -f tests/023_course_cohorts.sql | tee "$out"
awk '
 /^1\.\.[0-9]+$/ {plan=substr($0,4)+0; plans++}
 /^ok [0-9]+/ {passed++}
 /^not ok [0-9]+/ {failed++}
 /^Bail out!/ {failed++}
 END {if (plans!=1 || plan!=51 || passed!=plan || failed>0) {print "FAIL: cohorts plan=" plan ", passed=" passed ", failed=" failed; exit 1} print "PASS: " passed " cohort pgTAP assertions"}
' "$out"

"${psql[@]}" -f supabase/migrations/20261230030000_synthetic_cohort_timetable.sql
"${psql[@]}" -f supabase/migrations/20261230033000_synthetic_timetable_indexes.sql
"${psql[@]}" -f tests/024_cohort_timetable.sql | tee "$out"
awk '
 /^1\.\.[0-9]+$/ {plan=substr($0,4)+0; plans++}
 /^ok [0-9]+/ {passed++}
 /^not ok [0-9]+/ {failed++}
 /^Bail out!/ {failed++}
 END {if (plans!=1 || plan!=62 || passed!=plan || failed>0) {print "FAIL: timetable plan=" plan ", passed=" passed ", failed=" failed; exit 1} print "PASS: " passed " timetable pgTAP assertions"}
' "$out"


"${psql[@]}" -f supabase/migrations/20270101000000_synthetic_admin_organisation_pagination.sql
"${psql[@]}" -f tests/025_admin_organisation_page.sql | tee "$out"
awk '
 /^1\.\.[0-9]+$/ {plan=substr($0,4)+0; plans++}
 /^ok [0-9]+/ {passed++}
 /^not ok [0-9]+/ {failed++}
 /^Bail out!/ {failed++}
 END {if (plans!=1 || plan!=14 || passed!=plan || failed>0) {print "FAIL: admin organisation page plan=" plan ", passed=" passed ", failed=" failed; exit 1} print "PASS: " passed " admin organisation page pgTAP assertions"}
' "$out"

"${psql[@]}" -f supabase/migrations/20270101010000_synthetic_studio_course_pages.sql
"${psql[@]}" -f tests/026_studio_course_pages.sql | tee "$out"
awk '
 /^1\.\.[0-9]+$/ {plan=substr($0,4)+0; plans++}
 /^ok [0-9]+/ {passed++}
 /^not ok [0-9]+/ {failed++}
 /^Bail out!/ {failed++}
 END {if (plans!=1 || plan!=14 || passed!=plan || failed>0) {print "FAIL: studio course page plan=" plan ", passed=" passed ", failed=" failed; exit 1} print "PASS: " passed " studio course page pgTAP assertions"}
' "$out"

"${psql[@]}" -f supabase/migrations/20270101020000_synthetic_student_workspace_pages.sql
"${psql[@]}" -f tests/027_student_workspace_pages.sql | tee "$out"
awk '
 /^1\.\.[0-9]+$/ {plan=substr($0,4)+0; plans++}
 /^ok [0-9]+/ {passed++}
 /^not ok [0-9]+/ {failed++}
 /^Bail out!/ {failed++}
 END {if (plans!=1 || plan!=24 || passed!=plan || failed>0) {print "FAIL: student workspace pages plan=" plan ", passed=" passed ", failed=" failed; exit 1} print "PASS: " passed " student workspace page pgTAP assertions"}
' "$out"

"${psql[@]}" -f supabase/migrations/20270101030000_synthetic_student_lesson_filters.sql
"${psql[@]}" -f tests/028_student_lesson_search.sql | tee "$out"
awk '
 /^1\.\.[0-9]+$/ {plan=substr($0,4)+0; plans++}
 /^ok [0-9]+/ {passed++}
 /^not ok [0-9]+/ {failed++}
 /^Bail out!/ {failed++}
 END {if (plans!=1 || plan!=25 || passed!=plan || failed>0) {print "FAIL: student lesson search plan=" plan ", passed=" passed ", failed=" failed; exit 1} print "PASS: " passed " student lesson search pgTAP assertions"}
' "$out"

"${psql[@]}" -f supabase/migrations/20270101040000_synthetic_student_correction_status.sql
"${psql[@]}" -f tests/029_student_correction_status.sql | tee "$out"
awk '
 /^1\.\.[0-9]+$/ {plan=substr($0,4)+0; plans++}
 /^ok [0-9]+/ {passed++}
 /^not ok [0-9]+/ {failed++}
 /^Bail out!/ {failed++}
 END {if (plans!=1 || plan!=17 || passed!=plan || failed>0) {print "FAIL: student correction status plan=" plan ", passed=" passed ", failed=" failed; exit 1} print "PASS: " passed " student correction status pgTAP assertions"}
' "$out"

"${psql[@]}" -f supabase/migrations/20270101050000_synthetic_student_notifications.sql
"${psql[@]}" -f supabase/migrations/20270101060000_synthetic_student_notification_cursor_precision.sql
"${psql[@]}" -f tests/030_student_notifications.sql | tee "$out"
awk '
 /^1\.\.[0-9]+$/ {plan=substr($0,4)+0; plans++}
 /^ok [0-9]+/ {passed++}
 /^not ok [0-9]+/ {failed++}
 /^Bail out!/ {failed++}
 END {if (plans!=1 || plan!=26 || passed!=plan || failed>0) {print "FAIL: student notification plan=" plan ", passed=" passed ", failed=" failed; exit 1} print "PASS: " passed " student notification pgTAP assertions"}
' "$out"

"${psql[@]}" -f supabase/migrations/20270101070000_synthetic_studio_assessment_pagination.sql
"${psql[@]}" -f tests/031_studio_assessment_pages.sql | tee "$out"
awk '
 /^1\.\.[0-9]+$/ {plan=substr($0,4)+0; plans++}
 /^ok [0-9]+/ {passed++}
 /^not ok [0-9]+/ {failed++}
 /^Bail out!/ {failed++}
 END {if (plans!=1 || plan!=24 || passed!=plan || failed>0) {print "FAIL: studio assessment pages plan=" plan ", passed=" passed ", failed=" failed; exit 1} print "PASS: " passed " studio assessment page pgTAP assertions"}
' "$out"

"${psql[@]}" -f supabase/migrations/20270101080000_synthetic_studio_lesson_pagination.sql
"${psql[@]}" -f tests/032_studio_lesson_pages.sql | tee "$out"
awk '
 /^1\.\.[0-9]+$/ {plan=substr($0,4)+0; plans++}
 /^ok [0-9]+/ {passed++}
 /^not ok [0-9]+/ {failed++}
 /^Bail out!/ {failed++}
 END {if (plans!=1 || plan!=26 || passed!=plan || failed>0) {print "FAIL: studio lesson pages plan=" plan ", passed=" passed ", failed=" failed; exit 1} print "PASS: " passed " studio lesson page pgTAP assertions"}
' "$out"

"${psql[@]}" -f supabase/migrations/20270101090000_synthetic_quiz_grade_notifications.sql
"${psql[@]}" -f tests/033_student_quiz_notifications.sql | tee "$out"
awk '
 /^1\.\.[0-9]+$/ {plan=substr($0,4)+0; plans++}
 /^ok [0-9]+/ {passed++}
 /^not ok [0-9]+/ {failed++}
 /^Bail out!/ {failed++}
 END {if (plans!=1 || plan!=25 || passed!=plan || failed>0) {print "FAIL: student quiz notifications plan=" plan ", passed=" passed ", failed=" failed; exit 1} print "PASS: " passed " student quiz notification pgTAP assertions"}
' "$out"

"${psql[@]}" -f supabase/migrations/20270101100000_synthetic_lab_rubrics.sql
"${psql[@]}" -f tests/034_lab_rubrics.sql | tee "$out"
awk '
 /^1\.\.[0-9]+$/ {plan=substr($0,4)+0; plans++}
 /^ok [0-9]+/ {passed++}
 /^not ok [0-9]+/ {failed++}
 /^Bail out!/ {failed++}
 END {if (plans!=1 || plan!=31 || passed!=plan || failed>0) {print "FAIL: lab rubrics plan=" plan ", passed=" passed ", failed=" failed; exit 1} print "PASS: " passed " lab rubric pgTAP assertions"}
' "$out"

"${psql[@]}" -f supabase/migrations/20270101110000_synthetic_support_requests.sql
"${psql[@]}" -f tests/035_support_requests.sql | tee "$out"
awk '
 /^1\.\.[0-9]+$/ {plan=substr($0,4)+0; plans++}
 /^ok [0-9]+/ {passed++}
 /^not ok [0-9]+/ {failed++}
 /^Bail out!/ {failed++}
 END {if (plans!=1 || plan!=35 || passed!=plan || failed>0) {print "FAIL: support requests plan=" plan ", passed=" passed ", failed=" failed; exit 1} print "PASS: " passed " support request pgTAP assertions"}
' "$out"

"${psql[@]}" -f supabase/migrations/20270102000000_synthetic_admin_person_access.sql
"${psql[@]}" -f tests/036_admin_person_access.sql | tee "$out"
awk '
 /^1\.\.[0-9]+$/ {plan=substr($0,4)+0; plans++}
 /^ok [0-9]+/ {passed++}
 /^not ok [0-9]+/ {failed++}
 /^Bail out!/ {failed++}
 END {if (plans!=1 || plan!=30 || passed!=plan || failed>0) {print "FAIL: admin person access plan=" plan ", passed=" passed ", failed=" failed; exit 1} print "PASS: " passed " admin person access pgTAP assertions"}
' "$out"

"${psql[@]}" -f supabase/migrations/20270103000000_synthetic_admin_person_eligibility.sql
"${psql[@]}" -f tests/037_admin_person_eligibility.sql | tee "$out"
awk '
 /^1\.\.[0-9]+$/ {plan=substr($0,4)+0; plans++}
 /^ok [0-9]+/ {passed++}
 /^not ok [0-9]+/ {failed++}
 /^Bail out!/ {failed++}
 END {if (plans!=1 || plan!=27 || passed!=plan || failed>0) {print "FAIL: admin person eligibility plan=" plan ", passed=" passed ", failed=" failed; exit 1} print "PASS: " passed " admin person eligibility pgTAP assertions"}
' "$out"

"${psql[@]}" -f supabase/migrations/20270104000000_synthetic_student_continue_lesson.sql
"${psql[@]}" -f tests/038_student_continue_lesson.sql | tee "$out"
awk '
 /^1\.\.[0-9]+$/ {plan=substr($0,4)+0; plans++}
 /^ok [0-9]+/ {passed++}
 /^not ok [0-9]+/ {failed++}
 /^Bail out!/ {failed++}
 END {if (plans!=1 || plan!=9 || passed!=plan || failed>0) {print "FAIL: continue lesson plan=" plan ", passed=" passed ", failed=" failed; exit 1} print "PASS: " passed " continue lesson pgTAP assertions"}
' "$out"

"${psql[@]}" -f supabase/migrations/20270104010000_synthetic_student_dashboard_outline_order.sql
"${psql[@]}" -f tests/039_student_dashboard_outline_order.sql | tee "$out"
awk '
 /^1\.\.[0-9]+$/ {plan=substr($0,4)+0; plans++}
 /^ok [0-9]+/ {passed++}
 /^not ok [0-9]+/ {failed++}
 /^Bail out!/ {failed++}
 END {if (plans!=1 || plan!=7 || passed!=plan || failed>0) {print "FAIL: dashboard outline ordering plan=" plan ", passed=" passed ", failed=" failed; exit 1} print "PASS: " passed " dashboard outline ordering pgTAP assertions"}
' "$out"

"${psql[@]}" -f supabase/migrations/20270105000000_synthetic_workspace_discovery_pages.sql
"${psql[@]}" -f tests/040_workspace_discovery_pages.sql | tee "$out"
awk '
 /^1\.\.[0-9]+$/ {plan=substr($0,4)+0; plans++}
 /^ok [0-9]+/ {passed++}
 /^not ok [0-9]+/ {failed++}
 /^Bail out!/ {failed++}
 END {if (plans!=1 || plan!=18 || passed!=plan || failed>0) {print "FAIL: workspace discovery pagination plan=" plan ", passed=" passed ", failed=" failed; exit 1} print "PASS: " passed " workspace discovery pagination pgTAP assertions"}
' "$out"

"${psql[@]}" -f supabase/migrations/20270105010000_synthetic_lab_correction_history_pages.sql
"${psql[@]}" -f tests/041_lab_correction_history_pages.sql | tee "$out"
awk '
 /^1\.\.[0-9]+$/ {plan=substr($0,4)+0; plans++}
 /^ok [0-9]+/ {passed++}
 /^not ok [0-9]+/ {failed++}
 /^Bail out!/ {failed++}
 END {if (plans!=1 || plan!=13 || passed!=plan || failed>0) {print "FAIL: correction history page plan=" plan ", passed=" passed ", failed=" failed; exit 1} print "PASS: " passed " correction history page pgTAP assertions"}
' "$out"

"${psql[@]}" -f supabase/migrations/20270106000000_synthetic_enrollment_completion_policy_assignments.sql
"${psql[@]}" -f tests/042_enrollment_completion_policy_assignments.sql | tee "$out"
awk '
 /^1\.\.[0-9]+$/ {plan=substr($0,4)+0; plans++}
 /^ok [0-9]+/ {passed++}
 /^not ok [0-9]+/ {failed++}
 /^Bail out!/ {failed++}
 END {if (plans!=1 || plan!=60 || passed!=plan || failed>0) {print "FAIL: completion policy assignment plan=" plan ", passed=" passed ", failed=" failed; exit 1} print "PASS: " passed " completion policy assignment pgTAP assertions"}
' "$out"

"${psql[@]}" -f supabase/migrations/20270107000000_synthetic_cohort_invitations.sql
"${psql[@]}" -f tests/043_cohort_invitations.sql | tee "$out"
awk '
 /^1\.\.[0-9]+$/ {plan=substr($0,4)+0; plans++}
 /^ok [0-9]+/ {passed++}
 /^not ok [0-9]+/ {failed++}
 /^Bail out!/ {failed++}
 END {if (plans!=1 || plan!=45 || passed!=plan || failed>0) {print "FAIL: cohort invitation plan=" plan ", passed=" passed ", failed=" failed; exit 1} print "PASS: " passed " cohort invitation pgTAP assertions"}
' "$out"

"${psql[@]}" -f supabase/migrations/20270108000000_synthetic_quiz_family_attempt_policy.sql
"${psql[@]}" -f tests/044_quiz_family_attempt_policy.sql | tee "$out"
awk '
 /^1\.\.[0-9]+$/ {plan=substr($0,4)+0; plans++}
 /^ok [0-9]+/ {passed++}
 /^not ok [0-9]+/ {failed++}
 /^Bail out!/ {failed++}
 END {if (plans!=1 || plan!=22 || passed!=plan || failed>0) {print "FAIL: quiz family attempt policy plan=" plan ", passed=" passed ", failed=" failed; exit 1} print "PASS: " passed " quiz family attempt policy pgTAP assertions"}
' "$out"

"${psql[@]}" -f supabase/migrations/20270109000000_synthetic_student_lab_submission_history.sql
"${psql[@]}" -f tests/045_student_lab_submission_history.sql | tee "$out"
awk '
 /^1\.\.[0-9]+$/ {plan=substr($0,4)+0; plans++}
 /^ok [0-9]+/ {passed++}
 /^not ok [0-9]+/ {failed++}
 /^Bail out!/ {failed++}
 END {if (plans!=1 || plan!=20 || passed!=plan || failed>0) {print "FAIL: student lab submission history plan=" plan ", passed=" passed ", failed=" failed; exit 1} print "PASS: " passed " student lab submission history pgTAP assertions"}
' "$out"

"${psql[@]}" -f supabase/migrations/20270110000000_synthetic_student_account_summary.sql
"${psql[@]}" -f tests/046_student_account_summary.sql | tee "$out"
awk '
 /^1\.\.[0-9]+$/ {plan=substr($0,4)+0; plans++}
 /^ok [0-9]+/ {passed++}
 /^not ok [0-9]+/ {failed++}
 /^Bail out!/ {failed++}
 END {if (plans!=1 || plan!=16 || passed!=plan || failed>0) {print "FAIL: student account summary plan=" plan ", passed=" passed ", failed=" failed; exit 1} print "PASS: " passed " student account summary pgTAP assertions"}
' "$out"

"${psql[@]}" -c "INSERT INTO venture_data.organizations(org_id,active) VALUES ('d6680000-0000-4000-8000-000000000001',true)"
"${psql[@]}" -f supabase/migrations/20270111000000_synthetic_organisation_approval_core.sql
"${psql[@]}" -f tests/047_organisation_approval_core.sql | tee "$out"
awk '
 /^1\.\.[0-9]+$/ {plan=substr($0,4)+0; plans++}
 /^ok [0-9]+/ {passed++}
 /^not ok [0-9]+/ {failed++}
 /^Bail out!/ {failed++}
 END {if (plans!=1 || plan!=18 || passed!=plan || failed>0) {print "FAIL: organisation approval core plan=" plan ", passed=" passed ", failed=" failed; exit 1} print "PASS: " passed " organisation approval core pgTAP assertions"}
' "$out"
"${psql[@]}" -c "DELETE FROM venture_data.organizations WHERE org_id='d6680000-0000-4000-8000-000000000001'"

"${psql[@]}" -f supabase/migrations/20270111100000_synthetic_organisation_approval_student_gates.sql
"${psql[@]}" -f tests/048_organisation_approval_student_gates.sql | tee "$out"
awk '
 /^1\.\.[0-9]+$/ {plan=substr($0,4)+0; plans++}
 /^ok [0-9]+/ {passed++}
 /^not ok [0-9]+/ {failed++}
 /^Bail out!/ {failed++}
 END {if (plans!=1 || plan<1 || passed!=plan || failed>0) {print "FAIL: student organisation approval gates plan=" plan ", passed=" passed ", failed=" failed; exit 1} print "PASS: " passed " student organisation approval pgTAP assertions"}
' "$out"

"${psql[@]}" -f supabase/migrations/20270111200000_synthetic_organisation_approval_staff_gates.sql
"${psql[@]}" -f tests/049_organisation_approval_staff_gates.sql | tee "$out"
awk '
 /^1\.\.[0-9]+$/ {plan=substr($0,4)+0; plans++}
 /^ok [0-9]+/ {passed++}
 /^not ok [0-9]+/ {failed++}
 /^Bail out!/ {failed++}
 END {if (plans!=1 || plan!=17 || passed!=plan || failed>0) {print "FAIL: staff organisation approval gates plan=" plan ", passed=" passed ", failed=" failed; exit 1} print "PASS: " passed " staff organisation approval pgTAP assertions"}
' "$out"

"${psql[@]}" -f supabase/migrations/20270112000000_synthetic_organisation_approval_admin.sql
"${psql[@]}" -f tests/050_organisation_approval_admin.sql | tee "$out"
awk '
 /^1\.\.[0-9]+$/ {plan=substr($0,4)+0; plans++}
 /^ok [0-9]+/ {passed++}
 /^not ok [0-9]+/ {failed++}
 /^Bail out!/ {failed++}
 END {if (plans!=1 || plan!=20 || passed!=plan || failed>0) {print "FAIL: admin organisation approval plan=" plan ", passed=" passed ", failed=" failed; exit 1} print "PASS: " passed " admin organisation approval pgTAP assertions"}
' "$out"

"${psql[@]}" -f tests/051_organisation_approval_gateway_coverage.sql | tee "$out"
awk '
 /^1\.\.[0-9]+$/ {plan=substr($0,4)+0; plans++}
 /^ok [0-9]+/ {passed++}
 /^not ok [0-9]+/ {failed++}
 /^Bail out!/ {failed++}
 END {if (plans!=1 || plan!=4 || passed!=plan || failed>0) {print "FAIL: organisation approval gateway coverage plan=" plan ", passed=" passed ", failed=" failed; exit 1} print "PASS: " passed " organisation approval gateway coverage assertions"}
' "$out"

"${psql[@]}" -f supabase/migrations/20270113000000_synthetic_student_support_notifications.sql
"${psql[@]}" -f tests/052_student_support_notifications.sql | tee "$out"
awk '
 /^1\.\.[0-9]+$/ {plan=substr($0,4)+0; plans++}
 /^ok [0-9]+/ {passed++}
 /^not ok [0-9]+/ {failed++}
 /^Bail out!/ {failed++}
 END {if (plans!=1 || plan!=41 || passed!=plan || failed>0) {print "FAIL: student support notifications plan=" plan ", passed=" passed ", failed=" failed; exit 1} print "PASS: " passed " student support notification pgTAP assertions"}
' "$out"

"${psql[@]}" -f supabase/migrations/20270114000000_synthetic_student_support_request_detail.sql
"${psql[@]}" -f tests/053_student_support_request_detail.sql | tee "$out"
awk '
 /^1\.\.[0-9]+$/ {plan=substr($0,4)+0; plans++}
 /^ok [0-9]+/ {passed++}
 /^not ok [0-9]+/ {failed++}
 /^Bail out!/ {failed++}
 END {if (plans!=1 || plan!=24 || passed!=plan || failed>0) {print "FAIL: student support detail plan=" plan ", passed=" passed ", failed=" failed; exit 1} print "PASS: " passed " student support detail pgTAP assertions"}
' "$out"

"${psql[@]}" -f supabase/migrations/20270115000000_synthetic_student_quiz_attempt_history.sql
"${psql[@]}" -f tests/054_student_quiz_attempt_history.sql | tee "$out"
awk '
 /^1\.\.[0-9]+$/ {plan=substr($0,4)+0; plans++}
 /^ok [0-9]+/ {passed++}
 /^not ok [0-9]+/ {failed++}
 /^Bail out!/ {failed++}
 END {if (plans!=1 || plan!=23 || passed!=plan || failed>0) {print "FAIL: student quiz attempt history plan=" plan ", passed=" passed ", failed=" failed; exit 1} print "PASS: " passed " student quiz attempt history pgTAP assertions"}
' "$out"

"${psql[@]}" -f supabase/migrations/20270116000000_synthetic_course_staff_management.sql
"${psql[@]}" -f tests/055_course_staff_management.sql | tee "$out"
awk '
 /^1\.\.[0-9]+$/ {plan=substr($0,4)+0; plans++}
 /^ok [0-9]+/ {passed++}
 /^not ok [0-9]+/ {failed++}
 /^Bail out!/ {failed++}
 END {if (plans!=1 || plan!=37 || passed!=plan || failed>0) {print "FAIL: course staff management plan=" plan ", passed=" passed ", failed=" failed; exit 1} print "PASS: " passed " course staff management pgTAP assertions"}
' "$out"
