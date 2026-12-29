# Venture v4.9 Docker and onboarding verification

The revised Docker Compose harness passed all 89 pgTAP assertions and applied the v4.4 through v4.8 migrations on a fresh PostgreSQL 16 cluster. Seven concurrency tests passed after the upgrades. Docker ran in an isolated local Linux VM, with no database port published. The disposable Compose project was removed afterward.

The hosted synthetic workflow passed 42 checks. The operator onboarding coverage now includes rejecting non-synthetic addresses and inactive memberships, plus repeating an author grant without duplicating audit events. The existing two-user Auth, MFA, enrollment, quiz and tenant isolation checks also passed.

[Docker pgTAP evidence](../../evidence/postgresql-v48-docker.tap), [Docker concurrency evidence](../../evidence/postgresql-v48-concurrency.tap), [hosted evidence](../../evidence/supabase-v49-smoke.txt).
