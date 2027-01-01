# Student notifications

## Scope

The notification feed shows three learner events in the selected active organisation: a lab grade release, an approved lab grade correction, and a quiz grade release. It is in-app only. No email, push delivery, provider, or background job is part of this feature. Entries show course and assessment names, event type, time, and read state. They deliberately omit score, feedback, correction proposal, and reviewer rationale.

## Data and authorization

The feed projects existing `lab_grade_releases`, `lab_correction_approvals`, and `quiz_grade_releases` rows. It does not create a second event copy, so grade workflows remain the source of truth. Every read verifies the authenticated subject against an active eligible person, active organisation, and active enrollment. Lab rows are joined through that learner's own submissions; quiz rows are joined through that learner's submitted workflow attempt. All joins stay inside the selected tenant.

`venture_data.student_notification_reads` stores one `last_read_at` watermark per organisation/person pair. The table has forced RLS and is unavailable directly to the gateway. The restricted `SECURITY DEFINER` function owned by `venture_lab_student` reads only the minimum quiz attempt, release, and title columns needed for notification labels; the role gets no score or answer access. It validates the real subject and active enrollment. Mark-read uses `GREATEST` on conflict, so two concurrent requests cannot move the watermark backwards. Events newer than the watermark remain unread.

`student_notifications_page` returns at most 25 rows and uses an exclusive keyset cursor of timestamp, source ID, and event kind. The timestamp keeps PostgreSQL microsecond precision so events created within the same millisecond are not skipped at a page boundary. The three fields make ordering stable when multiple events share a timestamp or ID. The cursor shape is validated in the server workflow before calling the database. The server derives identity from the session; the caller cannot submit a subject/person ID.

## UI behavior

The Student workspace has a searchable Notifications page with loading, error/retry, empty, unread, and loaded feed states. Mark all read stores a server-side watermark and reloads the current feed. Read status is computed by the database, not trusted from browser storage. The page remains scoped to the active organisation selected by the signed-in workspace.

## Verification

`tests/030_student_notifications.sql` checks the lab event sources/order, privacy, tenant and learner scope, watermark behavior, no direct gateway table access, and function grants. `tests/033_student_quiz_notifications.sql` checks the quiz event, privacy, release and enrollment scope, cursor behavior, watermark, and least-privilege grants. `scripts/smoke-synthetic.ts --workflow` verifies the real workflow endpoint against the synthetic project. `scripts/test-preview-browser.ts` checks the responsive, accessible feed and mark-read interaction in a browser.
