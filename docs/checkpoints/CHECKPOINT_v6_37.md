# Checkpoint v6.37 — Course cohort timetables

Builds on [v6.36](CHECKPOINT_v6_36.md). Organisation authors can schedule and maintain sessions for a course cohort; a student can view sessions only for an active cohort they belong to. A timetable is informational: it does not enroll learners, create assessment deadlines, track attendance, or run code.

This records one verified development increment. It does not close the broader product or launch goal.

## Implemented

- Added server-only timetable reads and mutations: `cohortTimetable`, `studentCohortTimetable`, and `manageCohortSession`.
- Authors can create, edit, cancel, and restore sessions. Writes carry both the session version and cohort version, plus a request ID. Replays of the same operation remain idempotent; stale writes conflict.
- Cohort and timetable changes share lifecycle coordination. Session changes advance the cohort epoch, so paged reads cannot quietly mix different schedule versions.
- Student reads require active identity, organisation membership, course enrollment, and the exact active cohort association. They reveal no roster or audit data.
- Session pages are ordered by UTC start and session UUID. Student defaults to upcoming sessions; staff can view scheduled, cancelled, or all sessions.
- The UI accepts device-local date/time inputs, validates a positive interval of at most 24 hours, previews UTC, and preserves an unchanged instant across DST folds. Dirty and ambiguous requests participate in existing workspace navigation guards.
- Added database indexes, fixed search paths, restricted grants, forced RLS, and append-only session audit records.

## Main files

- `supabase/migrations/20261230030000_synthetic_cohort_timetable.sql` — schema, policies, commands, reads, locking, and audit.
- `supabase/migrations/20261230033000_synthetic_timetable_indexes.sql` — timetable indexes.
- `app/cohort-timetable.tsx`, `app/cohort-time.ts`, `app/cohort-time.test.ts` — shared timetable UI and local/UTC date handling.
- `app/course-cohorts.tsx`, `app/c2c/student-learn.tsx` — staff and student integration.
- `server/workflow.ts`, `app/workflow-http.ts` — server-only routes and request validation.
- `tests/023_course_cohorts.sql`, `tests/024_cohort_timetable.sql`, `tests/cohort-timetable-concurrency.test.mjs` — SQL and race coverage.
- `scripts/test-preview-timetable-browser.ts` — hosted synthetic browser, accessibility, and cleanup regression.
- [Timetable design](../design/COHORT_TIMETABLE.md) — data boundaries, race model, and UI behavior.

## Executed verification

The checks below were executed in this workspace; the hosted browser test used the synthetic development project and removed its exact test fixtures. No production database was used and no paid resource was created.

- Fresh disposable local Docker PostgreSQL harness: **892 pgTAP assertions passed** across the security, workflow, cohort, and timetable suites.
- Local concurrency suite: **92 tests passed**.
- Logical backup/restore drill passed, including restored cohort and timetable reads, policy/grant checks, and direct-table denial checks.
- Gateway unit suite: **20 passed**.
- Complete Node test suite: **44 passed**.
- `npm run typecheck` and `npm run build` passed.
- `npm run preview:timetable-browser` passed against the synthetic project. It covered staff MFA, assigned-course discovery, create/edit/cancel/restore, identical retry after a simulated lost response, stale cohort rejection, paged UTC chronology, student own-group access, cross-group denial, enrollment/association revocation, mobile width, and axe checks. The script removed its disposable organisation, learner fixtures, groups, sessions, and audits.

## Still open

The browser run is scoped to this synthetic flow. It is not a whole-site accessibility audit, production-scale load test, independent security review, or production backup/restore exercise. Broader product work and launch readiness remain open; see the project goal and prior checkpoints.
