BEGIN;
SET LOCAL search_path=pg_catalog,pg_temp;
CREATE INDEX cohort_sessions_chronological ON venture_data.cohort_sessions(org_id,course_id,cohort_id,starts_at,session_id);
CREATE INDEX cohort_members_learner_groups ON venture_data.cohort_members(org_id,course_id,person_id,cohort_id);
COMMENT ON INDEX venture_data.cohort_sessions_chronological IS 'venture synthetic timetable indexes 20261230033000';
COMMIT;
