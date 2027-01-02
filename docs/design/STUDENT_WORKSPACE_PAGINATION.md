# Student workspace pagination

## Purpose

The Today dashboard, Practice summary, and Feedback summary previously used list workflows capped at 100 rows. The student-visible views now request bounded pages of 25 and can continue through all results available to that learner in the selected organisation.

## Server workflows

The browser sends only an organisation ID and cursor to the Next.js workflow route. The server verifies the Supabase session, derives the subject from that identity, validates the exact request keys, and forwards the request through the restricted database gateway. Students do not need staff MFA for these reads.

| Workflow | Cursor | Result |
| --- | --- | --- |
| `studentDashboardLessonPage` | `{ courseId, lessonId }` | Current visible lesson page, cursor, and first unfinished lesson across the learner's complete enrolled outline |
| `studentQuizPage` | Quiz UUID | Published quizzes and server-derived attempt status/deadline |
| `studentLabPage` | Lab UUID | Published text labs and whether the learner submitted |
| `studentLabGradePage` | Lab UUID | Released lab grades and feedback only |

Each function reads at most 26 rows, returns at most 25, and uses the 25th row as an exclusive keyset cursor when a lookahead row exists. Lesson order uses the `(course_id, lesson_id)` pair. Quiz and lab records use stable UUID order. A null cursor means there is no next page.

## Privacy and tenant boundary

Each function is `SECURITY DEFINER` with `search_path=pg_catalog,pg_temp`, and its execute privilege is restricted to `venture_gateway`. The gateway still has no direct read privilege on the underlying learner, enrollment, course, lesson, quiz, attempt, lab, submission, review, or release tables. Database functions derive learner records from the verified subject and require an active, eligible learner, active organisation, and active enrollment in the requested tenant.

Quiz pages return status and timing information only; they do not return question answers or unreleased scores. Lab grade pages join a grade release before returning score or feedback. A learner who lacks a qualifying enrollment gets an empty scoped page. Existing gateway authorization can return a permission error earlier where the workflow requires a tenant association.

## UI behavior

Today loads the five bounded views independently so a failure in one category does not discard successful categories. Each category has a Load more action when its cursor is non-null. The dashboard's Continue lesson target is selected across the full enrolled lesson outline, even when every item in the visible first page is already self-marked complete; subsequent page requests do not repeat that lookup. Requests are tied to the current organisation/page generation so stale responses cannot update a later workspace. Practice and Feedback use the same paged workflow contracts for their full lists.

## Limits

These are keyset pages, not snapshot transactions across multiple HTTP requests. New rows inserted during navigation may appear on a later page. UUID ordering is deterministic but is not a user-authored lesson sequence; the Learn screen has its own course-scoped ordered lesson workflow. A later product revision can choose a friendlier display order without changing the access boundary or the page-size contract.
