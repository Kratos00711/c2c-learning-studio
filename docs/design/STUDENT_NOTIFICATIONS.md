# Student notifications

## Scope

The first notification feed shows two learner events in the selected active organisation: a lab grade release and an approved grade correction. It is in-app only. No email, push delivery, provider, or background job is part of this feature. Entries show course and lab names, event type, time, and read state. They deliberately omit score, feedback, correction proposal, and reviewer rationale.

## Data and authorization

The feed projects existing `lab_grade_releases` and `lab_correction_approvals` rows. It does not create a second event copy, so released grades and approved corrections remain the source of truth. Every read verifies the authenticated subject against an active eligible person, active organisation, and active enrollment. Source rows are joined through that learner's own submissions and the requested tenant.

`venture_data.student_notification_reads` stores one `last_read_at` watermark per organisation/person pair. The table has forced RLS and is unavailable directly to the gateway. Restricted `SECURITY DEFINER` functions owned by `venture_lab_student` read or update it after checking the real subject and active enrollment. Mark-read uses `GREATEST` on conflict, so two concurrent requests cannot move the watermark backwards. Events newer than the watermark remain unread.

`student_notifications_page` returns at most 25 rows and uses an exclusive keyset cursor of timestamp, source ID, and event kind. The timestamp keeps PostgreSQL microsecond precision so events created within the same millisecond are not skipped at a page boundary. The three fields make ordering stable when multiple events share a timestamp or ID. The cursor shape is validated in the server workflow before calling the database. The server derives identity from the session; the caller cannot submit a subject/person ID.

## UI behavior

The Student workspace has a searchable Notifications page with loading, error/retry, empty, unread, and loaded feed states. Mark all read stores a server-side watermark and reloads the current feed. Read status is computed by the database, not trusted from browser storage. The page remains scoped to the active organisation selected by the signed-in workspace.

## Verification

`tests/030_student_notifications.sql` checks event sources/order, privacy, tenant and learner scope, watermark behavior, no direct gateway table access, and function grants. `scripts/smoke-synthetic.ts --workflow` verifies the real workflow endpoint against the synthetic project. `scripts/test-preview-browser.ts` checks the responsive, accessible feed and mark-read interaction in a browser.
