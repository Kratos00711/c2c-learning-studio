# Development checkpoint v6.72 — requester-scoped support ticket deep links

Builds on [v6.71](CHECKPOINT_v6_71.md). A learner can open the exact support request from a generic response notification. The server resolves the opaque ticket ID only within the signed-in learner's approved organisation and active enrollment scope.

## Scope and security boundaries

- Added the fixed workflow command `studentSupportRequestDetail` with organisation and ticket identifiers. It returns the request's own fields, including staff response, only to the original eligible requester; a ticket outside the permitted scope returns `null`.
- Added `venture_cmd.student_support_request_detail` in migration `20270114000000_synthetic_student_support_request_detail.sql`. Execution is limited to the gateway role; the function checks the active eligible student, approved active organisation, current enrollment, requester identity and exact student workspace.
- The notification remains generic and does not carry support response content. The UI requests the ticket detail after the learner opens the notification and focuses the matching request. Refresh clears stale focus.
- The synthetic migration verifier now handles superseded historical migration markers and safely verifies the support timestamp column before applying the new function migration.

## Verification evidence

- `npm test`: 66/66 passed.
- `npm run typecheck`: passed after v6.72 changes.
- `npm run build`: passed.
- `npm run preview:browser`: passed after rebuilding the current app; covered the notification-to-ticket route and exact request focus.
- `npm run smoke:synthetic -- --workflow`: passed against the designated synthetic Supabase project, including real password sign-in, TOTP/admin workflows, support response notification, exact requester-scoped ticket detail and disposable fixture cleanup.
- `.\scripts\test-local-restore.ps1 -WithConcurrency`: passed through `tests/053_student_support_request_detail.sql` (24 assertions), 120/120 concurrency checks and disposable restore checks.
- The local PostgreSQL runner's test-number parser was corrected to accept the `1..N` TAP plan. The test 053 fixture now supplies the response timestamp required by the existing invariant.
- These checks use the designated synthetic project and disposable local Docker database. No production database or paid infrastructure was used.

## Files

- [`20270114000000_synthetic_student_support_request_detail.sql`](../../supabase/migrations/20270114000000_synthetic_student_support_request_detail.sql)
- [`053_student_support_request_detail.sql`](../../tests/053_student_support_request_detail.sql)
- [`workflow.ts`](../../server/workflow.ts)
- [`student-portal.tsx`](../../app/c2c/student-portal.tsx)
- [`student-notifications.tsx`](../../app/c2c/student-notifications.tsx)
- [`smoke-synthetic.ts`](../../scripts/smoke-synthetic.ts)
- [`apply-synthetic-migrations.ts`](../../scripts/apply-synthetic-migrations.ts)

## Remaining scope

This is a synthetic development prototype, not a production or public-launch readiness claim. Independent security and abuse review, broader mobile/accessibility/load acceptance, recovery-email delivery, retention/deletion, monitoring and incident response, hosted backup/restore validation, organisation verification and partner/legal readiness remain open. See the [product workflow roadmap](../planning/PRODUCT_WORKFLOW_ROADMAP.md).
