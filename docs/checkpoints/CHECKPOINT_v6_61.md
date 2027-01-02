# Checkpoint v6.61 — preserve authored lesson order in Continue

Builds on [v6.60](CHECKPOINT_v6_60.md). A focused security review found that the new full-outline Continue target was ordered by UUID, which could skip the author's lesson sequence. This checkpoint makes dashboard pagination and continuation use the same course and lesson order as the student outline.

## Product and security behavior

- Dashboard lesson pages sort by course title, course ID, authored lesson position, published revision creation time and lesson ID. Lessons without an assigned position follow positioned lessons, matching the existing student lesson list.
- “Continue lesson” selects the first unfinished lesson in that same order, across active enrolled courses. It continues to use the existing subject-, eligibility-, enrollment- and organisation-scoped revision projection.
- The dashboard cursor remains the course and lesson IDs. The SQL resolves the cursor against the currently visible lesson and its authored outline position; missing or unauthorized cursor lessons are rejected.
- Added the `/access` browser regression for 126 enrolled courses, same-cursor retry after a simulated 503, a course beyond the first 100 and its 31 paged lessons, and exact fixture cleanup.
- No production database, deployment, or paid infrastructure was used.

## Files

- Migration: `supabase/migrations/20270104010000_synthetic_student_dashboard_outline_order.sql`
- pgTAP coverage: `tests/039_student_dashboard_outline_order.sql` (7 assertions), included in `run_tests.sh`
- Synthetic migration registry: `scripts/apply-synthetic-migrations.ts`
- `/access` browser test: `scripts/test-preview-access-pagination-browser.ts`; npm command `preview:access-pagination-browser`
- Pagination contract: `docs/design/STUDENT_WORKSPACE_PAGINATION.md`

## Verification executed

- `powershell -NoProfile -ExecutionPolicy Bypass -File scripts/test-local-restore.ps1 -WithConcurrency` — passed, including the new seven SQL ordering assertions, all 99 concurrency tests and the logical restore/role/ACL checks.
- The migration applier verified and applied the outline-order migration on the designated synthetic Supabase project.
- `npm run preview:lesson-pages-browser` — passed against the synthetic project after migration, including beyond-first-page continuation and cleanup.
- `npm run preview:access-pagination-browser` — passed against the synthetic project, including all 126 courses, the late-course 25+6 lesson pages, retries and fixture cleanup.
- `npm test` — 62 passed, 0 failed; `npm run typecheck` — passed; production build with the revision flag unset — passed.
- `node scripts/check-repository-safety.mjs` — passed. GitHub Actions run #39 passed database, application and repository-safety jobs for the preceding v6.60 commit; this checkpoint's later change still requires its own CI run.

## Remaining scope

Workspace discovery still has an active 100-workspace cap; correction history has a possible per-submission 100-row cap. Legacy lesson/course APIs remain bounded at 100 only when the explicit rollback switch is enabled. Synthetic recovery-email delivery/password update still needs a controlled mailbox and callback. Organisation approval, identity verification, deletion/retention controls, cohort invitations, remaining list audit, independent security/load review, backup/incident evidence, privacy/legal work and launch readiness remain open.
