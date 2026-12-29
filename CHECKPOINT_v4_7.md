# Venture v4.7 synthetic migration workflow

The synthetic setup can now apply and verify the v4.4, v4.5 and v4.6 database upgrades in order. The script validates the pinned synthetic project, requires the existing foundation marker, checks markers for already applied upgrades, and applies pending upgrades in one transaction. The disposable Docker test harness also applies all three upgrades after its original pgTAP suites.

Run the upgrade on the synthetic project with:

    node --env-file=.env.local --env-file=.env.staging-admin.local --experimental-strip-types scripts/apply-synthetic-migrations.ts

Verification on a fresh local PostgreSQL 16 cluster included 89 pgTAP assertions, all three upgrades applied using the non-superuser staging operator, and seven concurrency tests. The hosted migration check was run twice successfully. TypeScript and shell syntax checks passed. Docker execution of the revised harness remains pending.

The next product slice is a safe operator-managed onboarding workflow for synthetic organisation members and authors. Live onboarding and release gates remain closed.
