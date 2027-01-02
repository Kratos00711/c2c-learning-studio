# Development checkpoint v6.68 — organisation approval gates

Builds on [v6.67](CHECKPOINT_v6_67.md). Operators can set an organisation's internal approval state to `pending`, `approved`, or `rejected`, inspect its append-only decision history, and retry an uncertain decision with the same request ID. This approval state is separate from the existing active/suspended status.

## Access and concurrency boundary

- Existing organisations are backfilled as approved; newly provisioned organisations default to pending. The migration tests both behaviors.
- Workspace discovery hides pending and rejected organisations, and every direct learner, author, enrolment, review, grading, correction, support and lifecycle command is guarded, including versioned studio catalogs. The command coverage test checks the gateway-executable function set and handles the three workspace-discovery checks separately.
- A narrow internal database role takes a shared organisation-row lock before tenant work. Admin decisions take the corresponding update lock, so an already-authorized operation completes before a pending/rejected decision commits, and waiting work is denied after that decision.
- Admin decisions require the existing eligible active platform-admin identity and MFA. The audit table is append-only through application roles, records the operator, reason, previous/target state and idempotency request ID, and uses paired timestamp/request-ID keyset paging.
- This is an internal status for pre-provisioned synthetic organisations. It does not verify an organisation's identity or documents, create an applicant/owner flow, or provide second-person approval.

## Verification evidence

- `scripts/test-local-restore.ps1 -WithConcurrency`: all Docker PostgreSQL suites through tests 001–051 passed; new approval suites passed 18 + 140 + 17 + 20 + 4 assertions; all 119 concurrency tests passed; schema/permissions restore comparison passed. The disposable Docker project and network were removed.
- `npm test`: 62/62. `npm run typecheck` and `npm run build` passed.
- Synthetic migration runner verified migrations through v6.68 against `venture-synthetic-dev`.
- Synthetic browser regression passed workspace discovery, pending-organisation picker exclusion, direct pending-tenant denial, Account retry/error states, admin approval/rejection/pending, lost-response idempotent retry, 20+4 approval-history paging, suspension/reactivation, admin account controls and support response. Temporary rows and the preview user's rate-limit buckets were cleaned up.
- No production database or paid infrastructure was used.

## Files

- Migrations: [`20270111000000_synthetic_organisation_approval_core.sql`](../../supabase/migrations/20270111000000_synthetic_organisation_approval_core.sql), [`20270111100000_synthetic_organisation_approval_student_gates.sql`](../../supabase/migrations/20270111100000_synthetic_organisation_approval_student_gates.sql), [`20270111200000_synthetic_organisation_approval_staff_gates.sql`](../../supabase/migrations/20270111200000_synthetic_organisation_approval_staff_gates.sql), [`20270112000000_synthetic_organisation_approval_admin.sql`](../../supabase/migrations/20270112000000_synthetic_organisation_approval_admin.sql)
- SQL coverage: [`047_organisation_approval_core.sql`](../../tests/047_organisation_approval_core.sql), [`048_organisation_approval_student_gates.sql`](../../tests/048_organisation_approval_student_gates.sql), [`049_organisation_approval_staff_gates.sql`](../../tests/049_organisation_approval_staff_gates.sql), [`050_organisation_approval_admin.sql`](../../tests/050_organisation_approval_admin.sql), [`051_organisation_approval_gateway_coverage.sql`](../../tests/051_organisation_approval_gateway_coverage.sql)
- Race coverage: [`admin-organisation-approval-concurrency.test.mjs`](../../tests/admin-organisation-approval-concurrency.test.mjs)
- API and UI: [`workflow.ts`](../../server/workflow.ts), [`admin-portal.tsx`](../../app/c2c/admin-portal.tsx), [`admin-approval-history.tsx`](../../app/c2c/admin-approval-history.tsx)
- Synthetic browser regressions: [`test-preview-admin-browser.ts`](../../scripts/test-preview-admin-browser.ts) and [`test-preview-workspace-discovery-browser.ts`](../../scripts/test-preview-workspace-discovery-browser.ts)

## Remaining scope

This incremental synthetic-development checkpoint is not launch-readiness certification. Identity and document verification, application-created organisation requests, second-person approval policy, account recovery delivery, retention/deletion, broader mobile/accessibility/load and independent security reviews, incident/restore operations, monitoring, and legal/partner readiness remain open. Code execution and file upload remain unavailable. See the [product workflow roadmap](../planning/PRODUCT_WORKFLOW_ROADMAP.md).
