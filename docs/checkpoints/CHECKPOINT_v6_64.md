# Development checkpoint v6.64 — cohort invitations

Builds on [v6.63](CHECKPOINT_v6_63.md). Organisation authors can create a one-time copied link for an already enrolled learner to join an existing cohort.

## Product and access behavior

- Invitations are bound to one tenant, course, cohort and intended existing learner. Acceptance adds cohort membership only; it never creates organisation membership or course enrollment.
- An eligible organisation author with verified MFA can create, list and revoke invitations. The database independently rechecks author capability, active course assignment, learner eligibility, existing organisation membership, exact active enrollment and the cohort version.
- The browser creates a 32-byte random token and retains it only in memory. The server hashes it with SHA-256 before the database call. The database stores only the digest. The raw link is returned once and is absent from audit data and invitation history.
- Links expire after seven days. Acceptance is explicit, authenticated and restricted to the intended learner. Wrong-person, expired, revoked and unknown links share a generic unavailable response.
- Exact acceptance retry returns a stable receipt without duplicate membership or audit. Acceptance, cohort archive/restore, membership changes and access revocation share the existing course coordination lock. Archiving invalidates pending links atomically and restore does not revive them.
- Invitation data remains behind fixed server-only workflow commands and `venture_enroller` security-definer functions. Forced RLS is enabled; gateway and browser roles cannot read or change invitation tables directly.
- No production database, email provider or paid infrastructure was used.

## Files

- Migration: `supabase/migrations/20270107000000_synthetic_cohort_invitations.sql`
- SQL coverage: `tests/043_cohort_invitations.sql` (45 pgTAP assertions)
- Concurrency coverage: `tests/cohort-invite-concurrency.test.mjs` (5 invitation race checks; 113 total concurrency checks in the harness)
- Server validation, token hashing and routing: `server/workflow.ts`, `app/workflow-http.ts`
- Staff and student flows: `app/cohort-invitations.tsx`, `app/cohort-invitation-accept.tsx`, `app/course-cohorts.tsx`, `app/workspace-form.tsx`
- Synthetic migration registry and browser test: `scripts/apply-synthetic-migrations.ts`, `scripts/test-preview-cohort-invites-browser.ts`
- Design: [cohort invitations](../design/COHORT_INVITATIONS.md)

## Verification executed

- `scripts/test-local-restore.ps1 -WithConcurrency` — passed. Local disposable Docker PostgreSQL suites passed, including all 45 cohort-invitation pgTAP assertions, all 113 concurrency checks, and restore/schema/RLS/role/grant verification.
- `npm test` — 62 passed, 0 failed. `npm run typecheck` and `npm run build` passed.
- The pinned synthetic migration applier verified prior markers and applied/verified v6.64 on `venture-synthetic-dev` (`rqkdjrgeiykuftpykakq`).
- `npm run preview:cohort-invites-browser` — passed copied-link handling, wrong-user denial, intended learner acceptance and replay, revocation, expiry denial, archive invalidation, and unchanged course enrollment. The test removed its exact disposable organisation, course/cohorts, invitation/audit rows and temporary learner mapping; the existing synthetic Auth account remained.
- `git diff --check` — rerun after final documentation edits before commit.

## Remaining scope

This checkpoint does not close the wider product or launch-readiness goal. Controlled recovery-email delivery, organisation approval and identity verification, retention/deletion, independent security and load review, backup/incident exercises, monitoring, privacy/legal work and remaining list-cap audits remain open. A successful synthetic browser workflow will be recorded after it actually runs.
