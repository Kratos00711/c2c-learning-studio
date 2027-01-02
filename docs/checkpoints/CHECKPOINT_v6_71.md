# Development checkpoint v6.71 — student support response notifications

Builds on [v6.70](CHECKPOINT_v6_70.md). This checkpoint adds a private in-app notification when platform support staff change a learner's support response. It preserves the existing request page and generic notification payload.

## Scope and security boundaries

- `staff_response_at` records when a nonempty response text is actually changed. Existing nonempty responses are backfilled from `updated_at`; clearing the response clears the timestamp. A status-only update that leaves response text unchanged does not create a new event.
- The notification is visible only to the original requester in the student workspace, for the same approved active organisation and current eligible enrollment. It contains a generic event type and opaque ticket ID; it does not include request title, details, response text, or responder identity.
- The notification query reads only the support request scope and response timestamp under a narrow RLS policy. It does not grant the gateway general support-table access.
- The support response writer and student mark-read function use the same per-learner, per-organisation transaction advisory lock. The watermark therefore cannot race past an unobserved committed response.
- Existing support pages, admin response permissions, MFA rules, idempotency and tenant isolation remain in force. The notification opens the Support destination; exact-ticket navigation is still open.

## Verification evidence

- `.\scripts\test-local-restore.ps1 -WithConcurrency`: exit 0. PostgreSQL SQL suite passed through `tests/052_student_support_notifications.sql` (41 assertions), 120 concurrency tests passed, and the disposable local restore drill verified row fingerprints, schema/function/policy/grant parity and private-table denials.
- `npm test`: 66/66 passed.
- `npm run typecheck`: passed after the final smoke-script type fix.
- `npm run build`: passed.
- `npm run preview:browser`: passed on the synthetic preview account, including the generic support-response notification route, mobile overflow and accessibility checks.
- `npm run smoke:synthetic -- --workflow`: exit 0 on the designated synthetic Supabase project. Real password sign-in, TOTP/admin workflows, existing student/staff lifecycle regressions, generic support response notification visibility, private-field omission, session revocation and cleanup all completed. A prior run exposed missing `quiz_attempt_policies` cleanup ordering; the harness now deletes policy rows before quizzes and removes only generated `workflow-<uuid>@example.test` users belonging to the disposable fixture scope.
- `npm run smoke:synthetic -- --workflow --verify-cleanup-reconnect`: exit 0; disposable fixture cleanup succeeded using a fresh database connection.
- `git diff --check`: passed.
- The support notification migration was applied to the designated synthetic project. No production database or paid infrastructure was used.

## Files

- [`20270113000000_synthetic_student_support_notifications.sql`](../../supabase/migrations/20270113000000_synthetic_student_support_notifications.sql)
- [`052_student_support_notifications.sql`](../../tests/052_student_support_notifications.sql)
- [`support-notification-read-concurrency.test.mjs`](../../tests/support-notification-read-concurrency.test.mjs)
- [`workflow.ts`](../../server/workflow.ts)
- [`student-notifications.tsx`](../../app/c2c/student-notifications.tsx)
- [`student-portal.tsx`](../../app/c2c/student-portal.tsx)
- [`test-preview-browser.ts`](../../scripts/test-preview-browser.ts)
- [`smoke-synthetic.ts`](../../scripts/smoke-synthetic.ts)

## Remaining scope

Exact-ticket notification deep links and focus, delivery channels, wider event coverage, recovery-email delivery, applicant intake and identity verification, retention/deletion, backup/incident operations, independent security and load testing, legal/partner readiness, and launch deployment gates remain open. See the [product workflow roadmap](../planning/PRODUCT_WORKFLOW_ROADMAP.md).
