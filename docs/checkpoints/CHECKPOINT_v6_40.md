# Checkpoint v6.40 — Complete student workspace pages

Builds on [v6.39](CHECKPOINT_v6_39.md). Today, Practice, and Feedback now use bounded keyset pages for learner course progress, lessons, published quizzes, text labs, and released lab grades. Learners can continue past the former 100-row legacy cap while the database continues to decide enrollment scope, quiz status, and grade-release visibility.

## Implemented

- Added four restricted SQL projections: `student_dashboard_lesson_page`, `student_quiz_page`, `student_lab_page`, and `student_lab_grade_page`. Each returns at most 25 rows and a cursor; lesson pages use a `(course_id, lesson_id)` cursor pair.
- Quiz pages expose attempt status and timing without answers or unreleased scores. Lab feedback pages only include released grades. All projections require the current eligible learner and active enrollment in the selected organisation.
- Added server-only workflow commands with strict input shapes and cursors. Subject identity comes from the authenticated session; the browser cannot supply a subject or role.
- Replaced the Today dashboard, Practice list, and Feedback grade list reads with page workflows and “Load more” actions. Dashboard requests are generation guarded so a response from an old workspace cannot overwrite the current one.
- Updated the workspace search keyboard selection and revised browser fixtures to match paged API shapes and current student/Studio empty-state copy.
- Added SQL coverage with 27 lessons/quizzes/labs and 26 released grades, covering first and final pages, stable cursors, privacy, direct grants, invalid cursors, and tenant isolation.

## Main files

- `supabase/migrations/20270101020000_synthetic_student_workspace_pages.sql` — four restricted database read projections.
- `tests/027_student_workspace_pages.sql` — 24 pgTAP assertions for pagination and privacy.
- `server/workflow.ts` — strict server command contracts.
- `app/c2c/student-portal.tsx`, `app/workflow-panel.tsx`, `app/c2c/student-feedback.tsx` — paginated learner views.
- `scripts/apply-synthetic-migrations.ts`, `scripts/smoke-synthetic.ts`, `scripts/test-preview-browser.ts`, `run_tests.sh` — synthetic migration, API, browser and local SQL checks.
- [Student workspace pagination design](../design/STUDENT_WORKSPACE_PAGINATION.md) — request contracts, tenant boundary and cursor behavior.
- [v6.40 verification summary](../../evidence/v640-summary.md).

## Executed verification

- Disposable local Docker PostgreSQL: **944 pgTAP assertions passed**, including the new 24 student page checks.
- Local concurrency suite: **92 passed**.
- Local logical backup/restore drill: passed.
- `npm test`: **44 passed**.
- `npm run typecheck`: passed.
- `npm run build`: passed.
- Synthetic migration runner: verified all migrations through v6.40 against `venture-synthetic-dev`.
- `npm run smoke:synthetic -- --workflow`: passed, including password and TOTP sign-in, workflow lifecycle, new student page reads, malformed actor/cursor rejection, tenant isolation and cleanup.
- `npm run preview:browser`: passed home/student/Studio/admin accessibility and workflow checks, student search and empty states, quiz deadline behavior, mobile feedback, MFA denial and sign-out. The test intentionally simulates transient 503 responses for retry/error-state coverage.

No production database or paid infrastructure was used.

## Still open

These are keyset pages rather than snapshots across requests. Student lesson pages use deterministic UUID order in the Today overview; Learn keeps its separate course-scoped lesson order. The broader product and launch-readiness goal remains open.
