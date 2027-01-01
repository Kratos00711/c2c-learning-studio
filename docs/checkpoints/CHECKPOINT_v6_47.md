# Checkpoint v6.47 — paginated Course Studio lesson library

Date: 2027-01-02

## Delivered

- Replaced Course Studio's capped all-lessons request with a server-only 25-item keyset page.
- Removed the 100-position maximum while keeping lesson ordering positive and deterministic.
- Added full-outline, concurrency-serialized adjacent lesson swaps. Moves return a fresh first page, and the UI exposes a move across a page boundary only after loading its neighbor.
- Added exact cursor validation, author/MFA checks, synthetic migration marker verification, SQL coverage and browser flow coverage.
- Preserved the existing array-returning lesson commands for compatibility.

## Verification

- `npm test`: 44 passed.
- `npm run typecheck`: passed.
- `NEXT_PUBLIC_LESSON_REVISIONS=true npm run build`: passed.
- Local Docker `run_tests.sh`: passed all configured SQL suites, including all 26 assertions in `tests/032_studio_lesson_pages.sql`.
- Synthetic migration runner applied and verified `20270101080000_synthetic_studio_lesson_pagination.sql` against the configured synthetic project.
- `npm run preview:verify`: passed role/workflow checks and removed its disposable submission fixture.
- `npm run preview:browser`: Course Studio lesson paging and reorder UI checks passed with controlled API responses; the full browser suite also checks accessibility and existing student/staff journeys. These paging/reorder responses are simulated; hosted SQL behavior is covered by Docker and the separate synthetic endpoint check.

## Scope boundary

No production database, deployment, paid infrastructure, or hosted write beyond the synthetic development migration was used. The product and launch-readiness goal remains open.

## Files

- Design: [STUDIO_LESSON_PAGINATION.md](../design/STUDIO_LESSON_PAGINATION.md)
- Migration: `supabase/migrations/20270101080000_synthetic_studio_lesson_pagination.sql`
- SQL tests: `tests/032_studio_lesson_pages.sql`
