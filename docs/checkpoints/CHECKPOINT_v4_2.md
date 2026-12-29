# Venture v4.2 development checkpoint

The v4.1 archive is preserved at Git tag `v4.1`. [Architecture.md](../architecture/ARCHITECTURE.md) and its historical baseline still govern the venture. This checkpoint is for synthetic development. G0–G6 remain closed.

## Executed checks

| Check | Result |
| --- | --- |
| Original PostgreSQL assertions | 73 passed on native PostgreSQL 16.16 and pgTAP 1.3.5 |
| Workspace access assertions | 16 passed on the same disposable database |
| Original gateway unit tests | 20 passed on Node 24.18.0 |
| Next.js | Production build and TypeScript check completed |
| Application smoke checks | 23 passed against the built app, native PostgreSQL and a local Auth fixture |
| Docker Compose | Blocked on this Windows host. Docker and WSL are unavailable |
| Hosted Supabase | Auth health and shared pooler TLS verified. Application database login pending |

The native SQL run used a fresh test cluster bound to loopback and stopped it afterward. Both original suites also passed under PGlite. The SQL evidence is in [the native TAP log](../../evidence/postgresql-v4.2-native.tap). The [gateway TAP log](../../evidence/gateway-tests-v4.2.tap) and [application smoke output](../../evidence/application-v4.2-smoke.txt) cover the other executed checks. The smoke run exercised the restricted PostgreSQL login, quiz operations, tenant isolation, MFA gating, cookie sign-in/sign-out, and the read-only connection probe with fixture responses. Actual hosted MFA challenges, revocation, TLS and provider bypass controls still need verification.

## Run locally

Use Node 24, then run `npm ci`, `npm test` and `npm run build`. On a machine with Docker Compose, run the following from this directory against the disposable test project.

```sh
docker compose up -d --build --wait
docker compose exec -T db bash /workspace/run_tests.sh
docker compose down -v
```

The last command removes the test project's volumes. The harness checks for a fresh database and runs the two original suites and the workspace access suite.

Copy `.env.example` to `.env.local` for a synthetic development environment. Run `npm run dev` and open the exact origin set in `VENTURE_ORIGIN`. The root page signs in invited accounts and checks workspace access. Quiz routes preserve the original POST contracts. Use JSON, the configured Origin, and `X-Venture-Request: 1` for API calls. Calls can use the same-origin session cookie or a Supabase bearer access token. The browser cookie lasts at most 15 minutes and the app does not retain refresh tokens. Staff and platform admins can enter a code from their first verified TOTP factor. Factor enrolment and recovery remain operator-managed.

## Supabase connection

### Hosted verification on 2026-12-16

The Free Venture Development organisation hosts [venture-synthetic-dev](https://supabase.com/dashboard/project/rqkdjrgeiykuftpykakq) on Nano compute in Frankfurt. The v4.2 Auth health probe returned HTTP 200 using the publishable key. The shared transaction pooler at `aws-1-eu-central-1.pooler.supabase.com:6543` negotiated TLS 1.3 with certificate and hostname validation using the Supabase CA. This handshake did not authenticate a database user. The dashboard showed SSL enforcement disabled, so the pooler-to-database hop was not verified. [Supabase SSL enforcement](https://supabase.com/docs/guides/platform/ssl-enforcement)

The Data API switch was off. With the publishable key, the REST root returned HTTP 401 and the GraphQL root returned HTTP 503. A read-only dashboard query succeeded on PostgreSQL 17.12 and found no `venture_gateway` role or `venture_cmd` schema. The complete v4.2 probe returned a failing status because the restricted login and command grants are not provisioned. Local ignored configuration now contains the Auth URL, publishable key and Supabase CA. The database URL is blank. No database objects, project settings or billing settings were changed in this verification.

### Provisioning and end-to-end checks

Use a synthetic project with public signups, anonymous sessions and unused providers disabled. Disable the Data API and unused Realtime and Storage access. Provision the application commands and restricted role through a separately reviewed staging migration. The reference SQL in `db/` is for a disposable local cluster. Keep the database URL and optional TLS CA in server-only configuration. Use the `venture_gateway` login, or its project-qualified pooler username, with a URL-encoded password and a URL without query parameters. Configure the hosted role's PostgreSQL statement timeout to two seconds. Never use an owner or service-role credential in the app.

After provisioning, run `npm run check:supabase` for read-only Auth reachability and database grants. Verify a real invited sign-in and revocation, cross-tenant denial, staff MFA and the direct Data API/Storage/Realtime denials before marking the hosted connection verified. Useful references are [Supabase database connectivity](https://supabase.com/docs/guides/database/connecting-to-postgres), [Auth sessions](https://supabase.com/docs/guides/auth/sessions), and [Data API security](https://supabase.com/docs/guides/api/securing-your-api).

The student workspace requires an active enrolment. The organisation workspace requires active membership in the requested tenant. The platform admin workspace uses a separate membership table and inherits no tenant privileges. Active people and unexpired eligibility are checked in PostgreSQL. Staff and platform admins additionally require provider-verified AAL2. Course-specific permissions remain a requirement for future staff commands.

No production database, remote repository or deployment was changed. There was no infrastructure spend. Vercel remains an option for a qualifying non-commercial prototype under its [Hobby plan terms](https://vercel.com/docs/plans/hobby).
