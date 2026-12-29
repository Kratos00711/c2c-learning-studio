# Venture v4.3 development checkpoint

The [v4.2 checkpoint](CHECKPOINT_v4_2.md) and the original v4.1 baseline remain tagged. This checkpoint applies the existing security slice to the Free [venture-synthetic-dev project](https://supabase.com/dashboard/project/rqkdjrgeiykuftpykakq). G0–G6 remain closed. No production or paid infrastructure was created or modified.

## Executed checks

| Check | Result |
| --- | --- |
| Local Docker Compose with PostgreSQL 16.16 | All 73 original and 16 workspace pgTAP assertions passed |
| Multi-session PostgreSQL tests | Seven passed in Docker and on native PostgreSQL |
| Gateway and application | All 20 existing gateway tests passed. Next.js build and TypeScript passed |
| Hosted Auth and restricted PostgreSQL | Connection probe passed |
| Hosted HTTP checks | Built app rendered, denied a cross-origin request and missing identity, and rejected an altered bearer token |
| Hosted password and MFA smoke test | Passed against real Supabase Auth, including tenant isolation and session revocation |

Docker Desktop and WSL were unavailable in the Windows session. The Compose run used Docker Engine 29.9.3 in a disposable local Linux VM without exposing a database port. The test Compose project was removed afterward. See [pgTAP results](../../evidence/postgresql-v4.3-docker.tap), [concurrency results](../../evidence/postgresql-concurrency-docker.tap), and [hosted HTTP results](../../evidence/supabase-synthetic-negative-smoke.txt).

## Verified on synthetic Supabase

- Auth health and the restricted gateway probe both passed. The probe checks TLS to the PostgreSQL backend, the two-second server statement timeout, and the expected command grants.
- The gateway can execute a scoped command, cannot read raw tables, and has no membership in the reader or grader owner roles. The provider's `anon` and `authenticated` roles cannot enter the command schema or execute the workspace command.
- SSL enforcement is enabled. Public signup and anonymous Auth are disabled. Data API is disabled, the publishable key receives HTTP 401 at the REST root, the project has no Storage buckets, and no Venture tables are in the Realtime publication.
- The staging migration applied in a native disposable database as a non-superuser bootstrap role. All 89 pgTAP assertions passed against it. The migration is transactional and leaves the provider's global grants and defaults untouched.

See [hosted connection evidence](../../evidence/supabase-synthetic-hosted.txt). The v4.2 pre-provisioning checks are historical.

On 2026-12-17, a confirmed synthetic Auth fixture was seeded in `venture-synthetic-dev` with a generated password. The built app passed real password sign-in, TOTP sign-in, tenant-scoped student and organisation access, admin denial, and session revocation. The fixture account remains available for repeat tests. The temporary factor, sessions, application records and per-user rate buckets were cleared. [Hosted Auth smoke evidence](../../evidence/supabase-synthetic-auth-smoke.txt)

## Run the checks

`npm run check:supabase` uses the ignored `.env.local` and requires only the publishable key and restricted gateway credential. The app never loads the owner credential file.

`npm run provision:synthetic` accepts the owner Session pooler URL from the ignored `.env.staging-admin.local`. The script is pinned to the synthetic project and uses certificate and hostname verification. It refuses an unrecognised or already-managed login it cannot authenticate. The versioned migration contains no credentials or fixture data. Any interrupted first provisioning stores its restricted credential for recovery in an ignored local file.

`npm run build` and `npm run smoke:synthetic` exercise the built app against hosted Auth and PostgreSQL. The smoke run also requires a confirmed operator-created `v42-student@example.test` account, with credentials in the ignored `.env.staging-auth.local`. It adds only transient synthetic course and tenant records and cleans them up afterward. Its temporary TOTP enrollment is used to verify the real MFA path.

The seven multi-session tests exercise identical and competing submissions, post-lock eligibility rechecks, committed budget on a rejected submission, window reset and concurrent submit, read and pre-auth cap enforcement. The development workflow runs them in a Node container sharing the disposable PostgreSQL container's network namespace, without publishing a database port.
