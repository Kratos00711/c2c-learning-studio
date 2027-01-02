#!/usr/bin/env bash
set -euo pipefail
# Only the disposable Compose cluster; ignore externally configured PostgreSQL URLs.
export PGHOST=/var/run/postgresql PGPORT=5432 PGUSER=postgres PGDATABASE=venture_test_local
unset PGSERVICE PGSERVICEFILE PGOPTIONS
psql=(psql -X -v ON_ERROR_STOP=1 -qAt)
[[ "$("${psql[@]}" -c "SELECT current_database()='venture_test_local' AND current_setting('is_superuser')='on' AND inet_server_addr() IS NULL")" == t ]]
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

# Two synthetic tenants and nonempty persisted rows: SQL regression fixtures roll back.
"${psql[@]}" <<'SQL'
INSERT INTO venture_data.organizations(org_id,approval_state) VALUES
 ('00000000-0000-4000-8000-000000000001','approved'), ('00000000-0000-4000-8000-000000000002','approved');
INSERT INTO venture_data.people(person_id,auth_subject,eligible_until) VALUES
 ('00000000-0000-4000-8000-000000000011','00000000-0000-4000-8000-000000000021','2099-01-01'),
 ('00000000-0000-4000-8000-000000000012','00000000-0000-4000-8000-000000000022','2099-01-01');
INSERT INTO venture_data.org_members(org_id,person_id) VALUES
 ('00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000011'),
 ('00000000-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000000012');
INSERT INTO venture_data.courses(org_id,course_id,title) VALUES
 ('00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000031','Restore tenant A'),
 ('00000000-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000000032','Restore tenant B');
UPDATE venture_data.org_members SET can_author=true WHERE org_id='00000000-0000-4000-8000-000000000001';
INSERT INTO venture_data.course_staff(org_id,course_id,person_id) VALUES
 ('00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000031','00000000-0000-4000-8000-000000000011');
SELECT venture_cmd.create_studio_quiz('00000000-0000-4000-8000-000000000021','00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000031','Restore quiz','Question',ARRAY['A','B'],0) AS restore_quiz \gset
SELECT venture_cmd.create_text_lab('00000000-0000-4000-8000-000000000021','00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000031','Restore lab','Instructions') AS restore_lab \gset
SELECT venture_cmd.publish_completion_policy('00000000-0000-4000-8000-000000000021','00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000031',0,'00000000-0000-4000-8000-000000000041',
 jsonb_build_object('quizzes',jsonb_build_array(jsonb_build_object('assessmentId',:'restore_quiz','minimumScore',100)),
 'labs',jsonb_build_array(jsonb_build_object('assessmentId',:'restore_lab','minimumScore',60)))) AS restore_policy \gset
UPDATE venture_data.course_staff SET can_grade=true WHERE org_id='00000000-0000-4000-8000-000000000001';
INSERT INTO venture_data.enrollments(org_id,course_id,person_id) VALUES
 ('00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000031','00000000-0000-4000-8000-000000000012');
SELECT venture_cmd.create_lesson('00000000-0000-4000-8000-000000000021','00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000031','Restore ordered lesson','Restore lesson content') AS restore_lesson \gset
INSERT INTO venture_data.org_members(org_id,person_id) VALUES('00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000012');
SELECT venture_cmd.manage_course_cohort('00000000-0000-4000-8000-000000000021','00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000031','00000000-0000-4000-8000-000000000061',0,'00000000-0000-4000-8000-000000000062','create','Restore cohort',NULL) AS restore_cohort \gset
SELECT venture_cmd.manage_course_cohort('00000000-0000-4000-8000-000000000021','00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000031','00000000-0000-4000-8000-000000000061',1,'00000000-0000-4000-8000-000000000063','add',NULL,'00000000-0000-4000-8000-000000000012') AS restore_cohort_member \gset
SELECT venture_cmd.manage_cohort_session('00000000-0000-4000-8000-000000000021','00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000031','00000000-0000-4000-8000-000000000061','00000000-0000-4000-8000-000000000064',0,2,'00000000-0000-4000-8000-000000000065','create','Restore timetable','Restore session notes','2090-01-01T09:00:00Z','2090-01-01T10:00:00Z') AS restore_session \gset
SELECT venture_cmd.start_studio_quiz('00000000-0000-4000-8000-000000000022','00000000-0000-4000-8000-000000000001',:'restore_quiz')->>'attemptId' AS restore_attempt \gset
SELECT correct_option_id AS restore_option FROM venture_secret.answer_keys WHERE org_id='00000000-0000-4000-8000-000000000001' AND quiz_id=:'restore_quiz' \gset
SELECT venture_cmd.submit_answer('00000000-0000-4000-8000-000000000022','00000000-0000-4000-8000-000000000001',:'restore_attempt',:'restore_option') AS restore_receipt \gset
SELECT venture_cmd.release_quiz_grade('00000000-0000-4000-8000-000000000021','00000000-0000-4000-8000-000000000001',:'restore_attempt') AS restore_release \gset
SELECT venture_cmd.submit_text_lab('00000000-0000-4000-8000-000000000022','00000000-0000-4000-8000-000000000001',:'restore_lab','Restore source') AS restore_submission \gset
SELECT venture_cmd.review_text_lab('00000000-0000-4000-8000-000000000021','00000000-0000-4000-8000-000000000001',:'restore_submission',80,'Restore feedback') AS restore_review \gset
SELECT venture_cmd.release_lab_grade('00000000-0000-4000-8000-000000000021','00000000-0000-4000-8000-000000000001',:'restore_submission') AS restore_lab_release \gset
SELECT venture_cmd.issue_completion_record('00000000-0000-4000-8000-000000000022','00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000031',1) AS restore_completion \gset
SQL

cat > "$work/manifest.sql" <<'SQL'
SELECT format('SELECT %L, count(*), md5(coalesce(string_agg(to_jsonb(t)::text, chr(10) ORDER BY to_jsonb(t)::text), %L)) FROM %I.%I t;',
 n.nspname || '.' || c.relname, '', n.nspname, c.relname)
FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
WHERE c.relkind='r' AND n.nspname LIKE 'venture_%' ORDER BY n.nspname,c.relname
\gexec
SQL
"${psql[@]}" -f "$work/manifest.sql" > "$work/before-data"
pg_dump --schema-only | sed '/^\\restrict /d; /^\\unrestrict /d' > "$work/before-schema"
pg_dump --format=custom --file="$work/backup.dump"
# A later source write must not leak into the restored snapshot.
"${psql[@]}" -c "UPDATE venture_data.courses SET title='After backup' WHERE course_id='00000000-0000-4000-8000-000000000031'"
createdb --template=template0 venture_restore_local
pg_restore --exit-on-error --single-transaction --dbname=venture_restore_local "$work/backup.dump"
export PGDATABASE=venture_restore_local
"${psql[@]}" -f "$work/manifest.sql" > "$work/after-data"
pg_dump --schema-only | sed '/^\\restrict /d; /^\\unrestrict /d' > "$work/after-schema"
diff -u "$work/before-data" "$work/after-data"
echo 'PASS: all venture table row counts and ordered row fingerprints match backup'
diff -u "$work/before-schema" "$work/after-schema"
echo 'PASS: schema, function bodies, RLS policies, owners and grants match backup'
[[ "$("${psql[@]}" -c "SELECT title='Restore tenant A' FROM venture_data.courses WHERE course_id='00000000-0000-4000-8000-000000000031'")" == t ]]
echo 'PASS: restored snapshot excludes post-backup source write'
[[ "$("${psql[@]}" -c "SET ROLE venture_gateway; SELECT (p->>'version')::int=1 AND jsonb_array_length(p->'quizzes')=1 AND jsonb_array_length(p->'labs')=1 FROM (SELECT venture_cmd.course_completion_policy('00000000-0000-4000-8000-000000000021','00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000031') AS p) item")" == t ]]
echo 'PASS: nonempty completion policy and assessment requirements survive restore and gateway read'
[[ "$("${psql[@]}" -c "SET ROLE venture_gateway; SELECT (venture_cmd.student_quiz_grade_page('00000000-0000-4000-8000-000000000022','00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000031',NULL)->'grades'->0->>'score')::int=100")" == t ]]
echo 'PASS: nonempty quiz release and audit survive restore with restricted learner grade read'
[[ "$("${psql[@]}" -c "SET ROLE venture_gateway; SELECT (r->'evaluation'->>'eligible')::boolean AND (r->'record'->>'policyVersion')::int=1 FROM (SELECT venture_cmd.completion_record('00000000-0000-4000-8000-000000000022','00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000031',1) AS r) item")" == t ]]
echo 'PASS: private completion issue evidence and audit survive restore with live learner re-evaluation'
[[ "$("${psql[@]}" -c "SET ROLE venture_gateway; SELECT (venture_cmd.staff_completion_record('00000000-0000-4000-8000-000000000021','00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000031','00000000-0000-4000-8000-000000000012',1)->'evaluation'->>'eligible')::boolean")" == t ]]
echo 'PASS: restored scoped staff completion inspection retains function permissions and live evaluation'
[[ "$("${psql[@]}" -c "SET ROLE venture_gateway; SELECT jsonb_array_length(venture_cmd.student_course_progress_page('00000000-0000-4000-8000-000000000022','00000000-0000-4000-8000-000000000001',NULL,'Restore tenant')->'courses')=1")" == t ]]
echo 'PASS: restored searchable student course page retains enrollment scope and permissions'
[[ "$("${psql[@]}" -c "SET ROLE venture_gateway; SELECT jsonb_array_length(venture_cmd.student_course_lesson_page('00000000-0000-4000-8000-000000000022','00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000031',NULL,NULL)->'lessons')=1")" == t ]]
echo 'PASS: restored ordered lesson page retains restricted enrollment scope and function grants'
[[ "$("${psql[@]}" -c "SET ROLE venture_gateway; SELECT (r->'cohort'->>'version')::int=3 AND r->'members'->0->>'learnerId'='00000000-0000-4000-8000-000000000012' FROM (SELECT venture_cmd.course_cohort_members('00000000-0000-4000-8000-000000000021','00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000031','00000000-0000-4000-8000-000000000061',NULL) AS r) item")" == t ]]
echo 'PASS: restored cohort membership, version/audit and restricted author roster read survive restore'
[[ "$("${psql[@]}" -c "SET ROLE venture_gateway; SELECT r->'sessions'->0->>'title'='Restore timetable' AND (r->'cohort'->>'version')::int=3 FROM (SELECT venture_cmd.student_cohort_timetable('00000000-0000-4000-8000-000000000022','00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000031','00000000-0000-4000-8000-000000000061',NULL,NULL,'upcoming') AS r) item")" == t ]]
echo 'PASS: nonempty timetable and audit survive restore with restricted own-group student read'

for role in venture_gateway anon authenticated; do
  if "${psql[@]}" -c "SET ROLE $role; SELECT * FROM venture_data.people" > "$work/denied" 2>&1; then
    echo "FAIL: $role accessed private people table"; exit 1
  fi
  grep -q 'permission denied' "$work/denied"
  echo "PASS: $role direct private-table access remains denied"
done
echo 'PASS: local database restore drill (existing cluster roles; no hosted recovery tested)'
