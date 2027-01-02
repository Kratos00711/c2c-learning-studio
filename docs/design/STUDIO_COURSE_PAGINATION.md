# Studio course pagination

## Why this exists

The older author course-list workflow returns at most 100 rows. That is still retained for existing scripts and compatibility, but user-facing Studio screens now use this page workflow so a staff member with more assignments can continue past the old ceiling.

## Request and response

`POST /api/workflow/studioCoursePage`

```json
{"orgId":"<organisation UUID>","after":null}
```

The first request uses `after: null`. A later request uses the exact `nextAfter` cursor from the preceding response.

```json
{
  "courses":[{"courseId":"<course UUID>","title":"Course title"}],
  "nextAfter":"<course UUID or null>"
}
```

Each response contains at most 25 courses. A non-null cursor means another page exists. A null cursor means pagination is complete.

## Authorization boundary

The browser supplies only the organisation and cursor. The server validates their types and exact shape, gets the subject from the verified session, and requires staff MFA. The SQL function rechecks that this subject is an active, eligible author for the organisation before reading assigned courses. The caller cannot choose a subject or role.

The function is `SECURITY DEFINER` with a fixed search path. Only the restricted gateway role can execute it. The gateway has no direct `venture_data.courses` read access. The query filters on both the requested organisation and the author's course assignments; an unassigned course or another tenant's course cannot enter the response.

## Cursor rules

Rows are ordered by course UUID. The query retrieves 26 rows, returns the first 25, and uses the 25th UUID as the exclusive cursor only when the lookahead row exists. A continuation selects IDs greater than that cursor. An empty final page has an empty `courses` array and a null cursor.

This is keyset pagination, not a database snapshot. It avoids offset drift and unbounded responses, but concurrent inserts may be seen on a later page. The UI appends pages and removes duplicate IDs. It keeps the current selection when more choices are loaded and clears access-scoped state when the organisation changes or access is denied.

## UI use

- Studio overview pages its assigned-course summary.
- Build/People/Review course controls page the author's selectable courses.
- Course Cohorts keeps the selected course and adds further choices to its selector.
- Completion Insights pages course choices independently from its already paginated learner roster.

The old `workflow/courses` command remains available for compatibility. New user-facing screens should use `studioCoursePage` when they need the full author assignment set.
