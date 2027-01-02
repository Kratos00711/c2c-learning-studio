# Development checkpoint v6.67 — student account summary

Builds on [v6.66](CHECKPOINT_v6_66.md). The signed-in learner can open an Account screen in the student workspace and review the verified Auth email, account activity, eligibility expiry, and whether an active enrollment exists in the selected organisation.

## Data and privacy boundary

- Email comes from the server-verified Supabase Auth identity for the current session. It is not copied into application tables and cannot be edited from this screen.
- A fixed server workflow command passes the verified auth subject to a database function. The function returns only active, eligible, eligibility expiry, and active-enrollment status for the caller's own account in the selected active organisation.
- Gateway roles have no direct people, enrollment, or organisation table access. Browser requests contain the selected `orgId`; the caller subject is added by the server.
- The screen provides accessible loading, bounded error, retry, and status states. It does not implement recovery email delivery or email changes.

## Verification evidence

- Docker PostgreSQL restore/concurrency harness: 16/16 new pgTAP assertions; 117/117 full concurrency checks; restore, schema, RLS, and grants passed.
- `npm test`: 62/62; typecheck passed. Production build passed for the integrated Account UI/API.
- Synthetic migration runner verified all registered migrations through v6.67 against `venture-synthetic-dev`.
- Synthetic browser regression passed workspace discovery, Account permission and network errors, retry recovery, verified email/status assertions, and exact temporary fixture cleanup (31 organisations plus related course/enrollment rows).
- No production database or paid infrastructure was used.

## Files

- Migration: [`20270110000000_synthetic_student_account_summary.sql`](../../supabase/migrations/20270110000000_synthetic_student_account_summary.sql)
- SQL tests: [`046_student_account_summary.sql`](../../tests/046_student_account_summary.sql)
- UI: [`student-account.tsx`](../../app/c2c/student-account.tsx) and [`student-portal.tsx`](../../app/c2c/student-portal.tsx)
- Browser regression: [`test-preview-workspace-discovery-browser.ts`](../../scripts/test-preview-workspace-discovery-browser.ts)

## Remaining scope

This is an incremental synthetic-development checkpoint, not launch-readiness certification. Organisation approval and complete command-level gating remain open, as do account recovery delivery, broader browser/mobile/accessibility coverage, sandboxed lab execution, independent security/load testing, restore and incident drills, monitoring, retention, and legal/partner readiness. See the [product workflow roadmap](../planning/PRODUCT_WORKFLOW_ROADMAP.md).
