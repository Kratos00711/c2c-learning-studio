# Checkpoint v6.59 — operator-managed eligibility renewal

Builds on [v6.58](CHECKPOINT_v6_58.md). Adds an audited platform-admin workflow for extending an active synthetic account's eligibility window.

## Product and security behavior

- Platform admins with active, eligible accounts and verified MFA can renew another active account for 1–365 days with a required reason. The UI offers 30, 90, 180 and 365 days.
- A renewal never shortens a longer existing eligibility window, never reactivates a disabled account, and never creates an organisation membership. An administrator cannot renew their own eligibility.
- The fixed server workflow command uses the authenticated subject, enforces admin MFA and write rate limits, and maps idempotency conflicts to a bounded response.
- The database rechecks operator status after locking the target row. Advisory request locking serializes retries; one immutable forced-RLS audit record stores the actor, target, previous and resulting expiry, requested duration and reason.
- The browser retains the same request ID and payload after an uncertain response. The real synthetic browser flow drops a committed response and retries it, then verifies one audit event. Synthetic test-only rate-budget resets isolate independent browser scenarios without changing product limits.
- The no-MFA request is denied before the database command. Account identifiers remain the only target identity data shown in the admin screen.

## Files

- Migration: `supabase/migrations/20270103000000_synthetic_admin_person_eligibility.sql`
- pgTAP coverage: `tests/037_admin_person_eligibility.sql` (27 assertions), included in `run_tests.sh`
- Concurrency coverage: `tests/admin_eligibility_renewal_concurrency.test.mjs` (4 targeted cases)
- Workflow and UI: `server/workflow.ts`, `app/workflow-http.ts`, `app/c2c/admin-account-access.tsx`
- Browser coverage: `scripts/test-preview-admin-browser.ts`, `scripts/test-preview-browser.ts`
- Workflow contract and design notes: `app/workflow-http.test.ts`, `docs/design/ADMIN_ACCOUNT_ACCESS.md`

## Verification executed

- `npm test` — 56 passed, 0 failed.
- `npm run typecheck` — passed.
- `NEXT_PUBLIC_LESSON_REVISIONS=true npm run build` — passed.
- `npm run preview:browser` — complete synthetic-config browser suite passed, including accessibility checks and explicit MFA denial for renewal.
- `npm run preview:admin-browser` — passed against the synthetic project: admin suspension/reactivation, renewal, a dropped post-commit response and exact retry, one audit event, account revocation, support request/response, and fixture cleanup.
- `powershell -NoProfile -ExecutionPolicy Bypass -File scripts/test-local-restore.ps1 -WithConcurrency` — all SQL suites passed, all 99 concurrency tests passed, and the local logical restore/role/ACL checks passed. The new eligibility SQL suite passed all 27 assertions.
- The synthetic migration application had previously completed and verified the new migration on the designated synthetic project. No production database, deployment, or paid infrastructure was used.
- `git diff --check` passed.

## Remaining scope

This increment does not verify identity documents or establish real-world eligibility. It does not delete Supabase Auth identities or revoke their provider sessions. The platform-admin account recovery workflow, organisation approval/verification, production-scale review, independent security/load/mobile/accessibility review, hosted restore and incident-response evidence, privacy/legal work, partner agreements, and secure code execution remain open. The product goal is still active.
