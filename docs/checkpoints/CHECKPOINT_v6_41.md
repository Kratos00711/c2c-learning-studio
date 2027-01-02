# Checkpoint v6.41 — Server-side lesson search and progress filters

Builds on [v6.40](CHECKPOINT_v6_40.md). Student Learn now applies title search and the self-marked progress filter on the server before paging the course lessons. Learners can find a lesson beyond the first 100 without loading every page, and Load more continues only through matching rows.

## Implemented

- Added `venture_cmd.student_course_lesson_search_page(subject, org, course, after, focus, query, progress)` as a restricted 25-row keyset projection.
- Added case-insensitive literal substring search. `%` and `_` are not interpreted as SQL wildcards. Supported progress states are all, unfinished and self-marked complete.
- The database checks current active learner eligibility, organisation and enrollment, keeps existing course ordering, validates same-course cursors and preserves direct authorized lesson focus independent of list filters.
- Added strict workflow validation for exact request fields, UUIDs, maximum query length and allowed progress values. The subject remains session-derived.
- Updated Learn to submit filter changes, reset the cursor and load more within the current filter. The legacy feature-flag fallback remains loaded-only.
- Added SQL tests with 126 ordered lessons, including search for a result past row 100, full filtered traversal, literal wildcard, progress filter, cursor, focus, tenant and permission checks. Browser regression now exercises both the actual synthetic search endpoint and mocked empty/search states.

## Main files

- `supabase/migrations/20270101030000_synthetic_student_lesson_filters.sql` — scoped filtered lesson page.
- `tests/028_student_lesson_search.sql` — 25 pgTAP assertions.
- `server/workflow.ts` — strict `studentCourseLessonSearchPageV1` command.
- `app/c2c/student-learn.tsx` — server-backed search/filter and continuation UI.
- `scripts/apply-synthetic-migrations.ts`, `scripts/smoke-synthetic.ts`, `scripts/test-preview-browser.ts`, `run_tests.sh` — migration, API, browser and local regression support.
- [Student lesson search design](../design/STUDENT_LESSON_SEARCH.md) — request contract and access behavior.
- [v6.41 verification summary](../../evidence/v641-summary.md).

## Executed verification

- Disposable local Docker PostgreSQL: **969 pgTAP assertions passed**, including 25 lesson search/filter checks.
- Local concurrency suite: **92 passed**.
- Local logical backup/restore drill: passed.
- `npm test`: **44 passed**.
- `npm run typecheck`: passed.
- `npm run build`: passed with `NEXT_PUBLIC_LESSON_REVISIONS=true` for the exercised revision workflows.
- Synthetic migration runner: verified migrations through `20270101030000_synthetic_student_lesson_filters.sql` on `venture-synthetic-dev`.
- Full synthetic API workflow: passed, including lesson search, malformed-input, forged-subject and cross-tenant checks, plus the complete existing hosted workflow regression.
- Playwright preview browser: passed against the synthetic hosted project, including real lesson search, no-match result and opening a lesson after clearing filters.

No production database or paid infrastructure was used.

## Still open

Search is title-substring only; it does not search lesson content. These remain keyset pages rather than a consistent database snapshot across requests. The wider product and launch-readiness goal remains open.
- GitHub Actions run [53188959127](https://github.com/Kratos00711/c2c-learning-studio/actions/runs/53188959127): passed all required jobs for this checkpoint.
