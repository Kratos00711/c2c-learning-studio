# Checkpoint v6.39 — Paginated Studio course assignments

Builds on [v6.38](CHECKPOINT_v6_38.md). Organisation staff can now reach every course assigned to them through bounded 25-course pages. The Studio overview, Build, People/Cohorts, and completion Insights screens use the same restricted server workflow instead of the older list capped at 100 rows.

## Implemented

- Added `venture_cmd.studio_course_page(subject, org, after)`, returning at most 25 assigned course IDs and titles plus an exclusive UUID cursor when another page exists.
- The database function validates current author eligibility and membership on each request. It reads only the requested organisation and courses assigned to that author. It is executable by the server gateway only; the gateway still has no direct course-table read privilege.
- The server derives the actor from the verified session, validates the exact request shape, and requires staff MFA. A caller cannot submit a different subject or role.
- Studio overview, author course controls, course cohorts, and staff completion insights append pages and keep their selected course when more choices load. The previous endpoint remains for compatibility with existing tooling.
- Added local pgTAP coverage for bounded results, exclusive continuation, final/empty pages, tenant and role rejection, membership revocation, and direct-table/function grants.
- Updated the synthetic timetable browser workflow to seed 27 assigned courses and verify that page two makes all 28 select options available while preserving the chosen course.

## Main files

- `supabase/migrations/20270101010000_synthetic_studio_course_pages.sql` — restricted keyset page function.
- `tests/026_studio_course_pages.sql` — 14 SQL assertions.
- `server/workflow.ts` — server command, exact input validation, and MFA requirement.
- `app/c2c/organisation-portal.tsx`, `app/workflow-panel.tsx`, `app/course-cohorts.tsx`, `app/staff-completion-insights.tsx` — paginated Studio UI.
- `scripts/apply-synthetic-migrations.ts`, `scripts/smoke-synthetic.ts`, and `scripts/test-preview-timetable-browser.ts` — synthetic migration, API and browser checks.
- [Studio course pagination design](../design/STUDIO_COURSE_PAGINATION.md) — data boundary and cursor behavior.

## Executed verification

- Disposable local Docker PostgreSQL: **920 pgTAP assertions passed**.
- Local concurrency suite: **92 passed**.
- Local logical backup/restore drill: passed, including existing restricted workflow grants.
- Complete Node suite: **44 passed**.
- TypeScript check and Next.js production build: passed.
- Idempotent migration verification and synthetic API smoke passed on `venture-synthetic-dev`.
- Hosted synthetic timetable, cohort, lab, and staff completion browser suites passed, including the 27-course first/next-page UI test and exact synthetic fixture cleanup; details are in [v6.39 evidence](../../evidence/v639-summary.md).

No production database or paid infrastructure was used.

## Still open

These pages use UUID keyset order, not a snapshot: additions between requests may be visible on later reads. Course search, course names/metadata expansion, and pagination for unrelated product records remain separate work. This checkpoint does not close the broader launch-readiness goal.
