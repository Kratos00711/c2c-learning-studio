# Development checkpoint v6.70 — auth expiry and admin accessibility

Builds on [v6.69](CHECKPOINT_v6_69.md). This checkpoint adds deterministic tests for server-verified access-token claims and improves keyboard focus handling for consequential platform-admin organisation actions.

## Scope and boundaries

- `verifyIdentity` still asks Supabase Auth to validate the access token before reading claims. Its existing issuer, audience, subject, session ID and expiration checks now call a small pure helper with a deterministic clock input for tests.
- Expiry is rejected when `exp` is equal to or earlier than the current second. This unit test does not replace a live provider revocation or expired-session integration test.
- Opening organisation approval or status panels moves focus to the first relevant control; approval history moves focus to its panel heading. Successful or cancelled actions restore focus to the originating control, with a heading fallback if that control was removed.
- Approval, status and retry authorization/state behavior is unchanged. No database schema, SQL command, permission, or infrastructure changed.

## Verification evidence

- `npm test`: 66/66 passed, including four new auth-claim cases.
- `npm run typecheck`: passed.
- `npm run build`: passed.
- `npm run preview:admin-browser`: passed on the synthetic preview account. It verified approval history and decisions with keyboard activation, focus restoration, 390px overflow checks, and scoped WCAG 2.1 AA axe checks; it also completed organisation suspension/reactivation, eligibility renewal, account revocation and support-response flows. The disposable organisation fixture was cleaned up.
- `git diff --check`: passed.
- No production database, paid infrastructure or Docker SQL suite was used; this increment made no SQL changes.

## Files

- [`auth-claims.ts`](../../server/auth-claims.ts)
- [`auth-identity.test.ts`](../../server/auth-identity.test.ts)
- [`auth.ts`](../../server/auth.ts)
- [`admin-portal.tsx`](../../app/c2c/admin-portal.tsx)
- [`test-preview-admin-browser.ts`](../../scripts/test-preview-admin-browser.ts)

## Remaining scope

Real provider-level expiry/revocation regression, student/Studio mobile and keyboard coverage beyond the current scenarios, exact notification-item deep links, notification delivery channels and broader events, recovery-email delivery, applicant intake and organisation identity verification, retention/deletion, backup/incident operations, independent security/load testing, and legal/partner readiness remain open. See the [product workflow roadmap](../planning/PRODUCT_WORKFLOW_ROADMAP.md).
