# Checkpoint v6.44 — Signed-in account summary

Builds on [v6.43](CHECKPOINT_v6_43.md). Adds a verified, read-only account summary to the Account and workspace disclosure.

## Implemented

- Successful server-verified workspace access returns the authenticated account's Supabase email and verified session MFA state.
- Account and workspace controls show email, selected workspace role, and whether MFA was verified for the current session.
- The display does not grant authorization. Server commands keep performing their existing identity, MFA, membership, eligibility, enrollment and tenant checks.
- No account data is stored in the application database or browser storage, and no migration was required.

## Main files

- `server/auth.ts` — adds the verified Auth email to the server-only identity result.
- `server/routes.ts` — includes the identity summary only after workspace authorization succeeds.
- `app/workspace-form.tsx` — renders the account details inside the existing account/workspace disclosure.
- `scripts/test-preview-browser.ts` — verifies student and MFA-authenticated admin identity summaries in the synthetic browser journey.
- [Account profile design](../design/ACCOUNT_PROFILE.md).

## Verification

- `npm test`: **44 passed**.
- `npm run typecheck`: passed.
- `NEXT_PUBLIC_LESSON_REVISIONS=true npm run build`: passed.
- `npm run preview:browser`: passed with exit code 0. The run verified the signed-in synthetic student's email and non-MFA status, and the synthetic administrator's email and MFA-verified status, alongside the existing student, organisation and admin journeys and accessibility checks.
- No production database, paid infrastructure, or deployment was used.

## Remaining scope

This does not provide profile editing, email/password change, account recovery, MFA management, session revocation across devices or support requests. Each requires additional provider and product-policy decisions.
