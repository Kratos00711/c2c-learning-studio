# Checkpoint v6.56 — platform account access revocation

Builds on [v6.55](CHECKPOINT_v6_55.md). The platform admin portal now includes a paged account access screen for synthetic operator review and account-level access revocation.

## Implemented

- Added a server-only database projection for account IDs, active state, eligibility expiry, platform-admin state, and the current admin marker. It returns 25 rows per page and does not return email addresses or other profile data.
- Added an MFA-gated admin command to revoke another person's Venture application access. It disables the account and its active platform-admin role, writes a reason to forced-RLS audit, prevents self-revocation, and serializes/replays requests with stable request IDs.
- Added the account access panel to the admin portal. It pages results, asks for an explicit reason, retains the request ID after an uncertain response, and hides the action on the signed-in admin row.
- Added migration registration, 30 pgTAP checks, concurrent duplicate-revocation coverage, and an actual synthetic admin browser flow.

## Verification

- `npm test`: **56 passed, 0 failed**.
- `npm run typecheck`: passed.
- `NEXT_PUBLIC_LESSON_REVISIONS=true npm run build`: passed.
- Local disposable Docker run, `scripts/test-local-restore.ps1 -WithConcurrency`: passed. It includes the **30 account access pgTAP assertions**, **95 database concurrency tests**, and local backup/restore drill.
- `scripts/apply-synthetic-migrations.ts`: verified migration `20270102000000_synthetic_admin_person_access.sql` on the pinned synthetic project `rqkdjrgeiykuftpykakq`.
- `npm run preview:admin-browser`: passed against the synthetic project. It created a disposable synthetic account, revoked account and platform-admin access in the browser, verified exactly one audit event, then cleaned up all test fixtures. The same browser flow also verified organisation suspension/reactivation and support request/response.
- `NEXT_PUBLIC_LESSON_REVISIONS=true npm run smoke:synthetic -- --workflow`: passed against the pinned synthetic Supabase project, including Auth/TOTP, tenant-bound learning flows, lab lifecycle and corrections, course cohorts/timetable, support, and cleanup of disposable identities and factors.
- No production database was accessed and no paid resource was created.

## Scope and limits

This action disables Venture application access and the platform-admin role. It preserves the Supabase Auth identity and does not delete the account or invoke Supabase Auth's global session revocation API. Protected application requests reject the inactive account on their next server-side access check. Account-access design details are in [ADMIN_ACCOUNT_ACCESS.md](../design/ADMIN_ACCOUNT_ACCESS.md).
