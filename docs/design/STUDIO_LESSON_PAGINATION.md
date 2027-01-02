# Course Studio lesson pagination and ordering

Status: implemented for the synthetic development environment in v6.47.

## User behavior

Course Studio loads published lessons in stable pages of up to 25 items. Authors can load every lesson in a course rather than seeing only the former first 100. Move controls work between loaded neighbors; at the end of a page, the next neighbor stays unavailable until the next page loads. After an order change the list returns to page one so its cursor cannot describe the old order.

## API contract

The server-only workflow `studioLessonPage` accepts `{ orgId, courseId, after }`. `after` is `null` for the first page or the returned cursor with `unpositioned`, `outlinePosition`, `createdAt`, and `lessonId`. Responses contain `lessons` and `nextAfter`. The cursor preserves the sort order `(outline_position IS NULL, outline_position, created_at, lesson_id)` and includes PostgreSQL timestamp microseconds. The SQL reads at most 26 rows to decide whether another page exists.

`swapCourseLessonPair` accepts the course and adjacent lesson IDs and returns a fresh first page. A transaction advisory lock serializes moves for one organisation/course. The database rechecks current adjacency across the entire outline, so an old page cannot reorder a stale pair. The positive outline position has no 100-item ceiling.

The application validates cursor fields before sending SQL. Both commands require an authenticated staff author with MFA. The SQL functions use restricted `SECURITY DEFINER` ownership, scope all rows to the organisation/course and current author assignment, and grant execute only to `venture_gateway`; the gateway still has no direct course lesson reads.

## Compatibility and migration

Existing `studio_lessons` and `swap_course_lessons` SQL functions remain available for older callers. Course Studio uses the new page and ordering commands. Migration `20270101080000_synthetic_studio_lesson_pagination.sql` removes the old 1–100 position constraint and adds the positive-position constraint, page command, and full-outline pair swap. It is intended for the synthetic development project. Do not apply it to production.

## Verification

`tests/032_studio_lesson_pages.sql` covers 127 lessons, page boundaries, exact cursor precision, traversal without duplicates, order moves after item 100, stale and non-adjacent pairs, tenant and author checks, malformed cursors, function grants, and no direct gateway table access. `run_tests.sh` runs it after the existing Studio assessment pagination suite.

See [checkpoint v6.47](../checkpoints/CHECKPOINT_v6_47.md) for verification actually run.
