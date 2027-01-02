# Student lesson search and progress filters

## Purpose

The student Learn screen previously filtered only the lessons already loaded in the browser. In large courses this made later lessons undiscoverable by search and allowed the completion filter to show an incomplete view. Lesson search and progress filters now run against the enrolled course on the server, before pagination.

## Request

`POST /api/workflow/studentCourseLessonSearchPageV1`

```json
{
  "orgId": "<organisation UUID>",
  "courseId": "<course UUID>",
  "after": null,
  "focus": null,
  "query": "lesson title text",
  "progress": "all"
}
```

`after` is the previous page's lesson UUID or null. `focus` is an optional direct lesson UUID used by the Today dashboard to open a specific authorised lesson. A request cannot combine `after` and `focus`. `query` is a literal, case-insensitive title substring of at most 120 characters. `progress` is `all`, `unfinished`, or `complete`; complete means the learner has self-marked the current visible lesson revision.

The result retains the existing lesson page shape: up to 25 `lessons`, `nextAfter` when a 26th match exists, and `focusedLesson` when the independently requested focus belongs to the same currently accessible course.

## Access and pagination

Next.js validates exact fields and cursor/filter types, derives the learner subject from the authenticated session, and calls one parameterized function. The database rechecks active eligibility, organisation and enrollment while taking the same scoped read locks used by lesson pages. Search and progress filters run before the 26-row lookahead. Lesson ordering stays the existing `(created_at, lesson_id)` order; continuation starts after the last visible lesson. Search treats `%` and `_` as ordinary characters because it uses substring search instead of a caller-supplied SQL pattern.

The `SECURITY DEFINER` function has a fixed search path and is executable only by the gateway. The gateway still has no direct lesson or progress table read access. An invalid course cursor/filter is rejected. A caller without current enrollment is denied, and search does not expose other learners' progress.

## UI behavior and limits

Learn now asks for search text and progress state and submits them as one filter. Each returned page contains matching lessons only; Load more continues within those same filters. Changing filters resets the cursor. Today can still directly focus a lesson independently of the list filters.

Search is a case-insensitive title substring, not full-text search. Search results are ordered by the existing course lesson order. The complete/unfinished distinction remains explicitly self-marked progress; it is not course completion or staff grading. The legacy compatibility path remains capped and uses its prior loaded-only filtering.
