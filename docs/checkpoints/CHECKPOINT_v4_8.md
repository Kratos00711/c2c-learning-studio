# Venture v4.8 synthetic operator onboarding

The operator command adds a confirmed active synthetic Auth account to an active organisation as a member or author. It uses the pinned synthetic project and a local operator credential. The command accepts only example.test addresses, creates a new person's synthetic eligibility for one day, and preserves existing eligibility and inactive states. It does not create Auth accounts, organisations, or send invitations. Author access is an explicit operator decision.

    node --env-file=.env.local --env-file=.env.staging-admin.local --experimental-strip-types scripts/onboard-synthetic.ts ORGANISATION_UUID user@example.test member
    node --env-file=.env.local --env-file=.env.staging-admin.local --experimental-strip-types scripts/onboard-synthetic.ts ORGANISATION_UUID user@example.test author

Membership creation and author grants are transactional, retry-safe and recorded in a private audit table. The same user can hold memberships in multiple organisations. The application gateway has no access to the onboarding command or audit table. Existing inactive people and memberships are rejected rather than reactivated.

The hosted smoke test used two real synthetic Auth accounts and verified onboarding, retry, audit records, MFA author access, enrollment, quiz submission, tenant isolation, and cleanup. [Hosted test output](../../evidence/supabase-v48-smoke.txt). TypeScript passed. No production data was modified.

Release gates stay closed. Account creation and eligibility extension remain operator-managed; the one-day duration is for synthetic development.
