# Checkpoint v6.43 — Student notifications

Builds on [v6.42](CHECKPOINT_v6_42.md). Adds a tenant-scoped in-app Student Notifications page for released lab grades and approved lab grade corrections.

## Implemented

- Server-only workflow endpoints return a bounded, keyset-paged activity feed and mark the current organisation feed read.
- The database derives the student from the authenticated subject and verifies active eligibility, organisation, and enrollment.
- The feed includes only event type, course/lab title, timestamp, and read state. It omits score, feedback, proposed correction, and review reasons.
- A forced-RLS watermark table records `last_read_at` per organisation and learner. Direct gateway table access is denied; concurrent mark-read writes are monotone.
- Student workspace navigation and search include loading, error/retry, empty, unread, and mark-all-read states.
- Added 26 SQL assertions and synthetic workflow and browser coverage.
- Preserved PostgreSQL microsecond precision in the keyset timestamp through a separate follow-up migration, so same-millisecond events cannot be skipped between pages.

## Main files

- `supabase/migrations/20270101050000_synthetic_student_notifications.sql` and `20270101060000_synthetic_student_notification_cursor_precision.sql` — read watermark, restricted feed functions, and exact keyset cursor precision.
- `tests/030_student_notifications.sql` — 26 pgTAP authorization, privacy, paging, and lifecycle checks.
- `server/workflow.ts` — strict endpoint allowlist, validation, and read/write budgets.
- `app/c2c/student-notifications.tsx`, `app/c2c/student-portal.tsx` — Student workspace UI.
- `scripts/smoke-synthetic.ts`, `scripts/test-preview-browser.ts`, `scripts/apply-synthetic-migrations.ts`, and `run_tests.sh` — synthetic, browser, migration, and Docker verification.
- [Student notifications design](../design/STUDENT_NOTIFICATIONS.md).
- [v6.43 verification summary](../../evidence/v643-summary.md).

## Verification

- Fresh disposable local Docker PostgreSQL harness: **1,012 pgTAP assertions passed**, including 26 notification assertions.
- `npm test`: **44 passed**.
- `npm run typecheck`: passed.
- `NEXT_PUBLIC_LESSON_REVISIONS=true npm run build`: passed.
- Full synthetic hosted workflow smoke passed with real authenticated grade-release and approved-correction notification reads, privacy checks, invalid cursors, tenant denial, and mark-read.
- Synthetic migration runner applied and verified notification migrations `20270101050000` and `20270101060000` on `venture-synthetic-dev`.
- Preview browser regression passed with mobile accessibility checks and notification feed/mark-read interaction. Notification UI endpoints are intercepted in that browser case; the workflow is separately verified against the hosted synthetic project.
- No production database or paid infrastructure was used.

## Remaining roadmap

Support and account settings, other launch-readiness gates, and the larger product roadmap remain open. This feed does not send email or push notifications.
