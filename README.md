# Venture — synthetic development

Project-owned source is licensed under [GNU GPL v3.0](LICENSE) (`GPL-3.0-only`). See [public-source and contribution workflow](docs/development/PUBLICATION.md) and [third-party notices](THIRD_PARTY_NOTICES.md).

Browse the [development checkpoint index](docs/checkpoints/README.md) for all versioned progress records. See the [documentation map](docs/README.md), [contribution guide](CONTRIBUTING.md) and [security policy](SECURITY.md).

The latest incremental synthetic-development checkpoint is [v6.36](docs/checkpoints/CHECKPOINT_v6_36.md), following [v6.35](docs/checkpoints/CHECKPOINT_v6_35.md), [v6.34](docs/checkpoints/CHECKPOINT_v6_34.md), [v6.33](docs/checkpoints/CHECKPOINT_v6_33.md), [v6.32](docs/checkpoints/CHECKPOINT_v6_32.md), [v6.31](docs/checkpoints/CHECKPOINT_v6_31.md), [v6.30](docs/checkpoints/CHECKPOINT_v6_30.md), [v6.29](docs/checkpoints/CHECKPOINT_v6_29.md), [v6.28](docs/checkpoints/CHECKPOINT_v6_28.md), [v6.27](docs/checkpoints/CHECKPOINT_v6_27.md), [v6.26](docs/checkpoints/CHECKPOINT_v6_26.md), [v6.25](docs/checkpoints/CHECKPOINT_v6_25.md), [v6.24](docs/checkpoints/CHECKPOINT_v6_24.md), [v6.23](docs/checkpoints/CHECKPOINT_v6_23.md), [v6.22](docs/checkpoints/CHECKPOINT_v6_22.md), [v6.21](docs/checkpoints/CHECKPOINT_v6_21.md), [v6.20](docs/checkpoints/CHECKPOINT_v6_20.md), [v6.19](docs/checkpoints/CHECKPOINT_v6_19.md), [v6.18](docs/checkpoints/CHECKPOINT_v6_18.md) and earlier checkpoints. The [workflow roadmap](docs/planning/PRODUCT_WORKFLOW_ROADMAP.md) covers the wider product. This is a development prototype with synthetic data, not a production deployment. It includes workspace discovery, course authoring, versioned lessons and self-marked progress, shared quiz drafts and immutable editions with attempt status, shared lab drafts and immutable editions with starter source and stored test cases, read-only author inspection of historical quiz/lab editions, versioned completion criteria and immutable private records with current satisfaction checks, scoped staff completion Insights with paged learner search and private history, a 25-item student Learn course catalog with server title/ID search beyond the first 100 courses, ordered lesson pagination and direct authorized dashboard focus, audited versioned course cohorts with enrollment-bound membership, searchable paged review, explicit quiz score release with student result pages, lab grade release and corrections. Server-only database access, tenant isolation, zero initial infrastructure spend and versioned checkpoints remain required.

Run `npm test` and `npm run typecheck` from this folder. Run the disposable Docker PostgreSQL harness with the commands below; it requires a fresh local cluster and never a hosted database. Hosted smoke tests use only the designated synthetic project and require the ignored local environment files; consult the checkpoint before running them. No production database should be used. See the [synthetic verification/recovery runbook](docs/operations/SYNTHETIC_DEVELOPMENT_RUNBOOK.md) for flag consistency, failure evidence, cleanup and restore boundaries.

The [v6.0 work-in-progress record](docs/archive/wip/WORK_IN_PROGRESS_v6_0.md) preserves historical import work; use the newest checkpoint for current implementation and executed evidence. The initial c2c shell with real synthetic workspace access is at `http://localhost:3000/studio`; preview-account instructions are in [Synthetic preview](docs/development/SYNTHETIC_PREVIEW.md).

For the revised local SQL and concurrency tests in PowerShell, use a fresh, dedicated Compose project name. The concurrency runner shares the database container's network namespace so its existing loopback-only safety check remains effective. It mounts only tests and installed Node dependencies, and the database publishes no host port. Run `npm install` first if dependencies are absent.

```powershell
$project = 'venture_v60_disposable'
$folder = (Get-Location).Path
docker compose -p $project up -d --build --wait
docker compose -p $project exec -T db bash /workspace/run_tests.sh
docker run --rm --network "container:$project-db-1" `
  --mount "type=bind,source=$folder\tests,target=/tests,readonly" `
  --mount "type=bind,source=$folder\node_modules,target=/node_modules,readonly" `
  --env VENTURE_TEST_PG_PASSWORD=local-test-only-not-production `
  node:22-bookworm-slim node --test /tests/database-concurrency.test.mjs
docker compose -p $project down -v
```

Only use `down -v` for the disposable project you created for this test. On this machine Docker Desktop's CLI is under `%LOCALAPPDATA%\Programs\DockerDesktop\resources\bin` if it is not already on `PATH`.

For a self-contained local SQL regression and backup/restore drill, run `powershell -NoProfile -ExecutionPolicy Bypass -File scripts/test-local-restore.ps1`. It creates and removes its own disposable project; see [v6.24](docs/checkpoints/CHECKPOINT_v6_24.md) for evidence and recovery limitations. Add `-WithConcurrency` to run all discovered concurrency suites before the restore drill; this option requires installed node_modules and the cached node:22-bookworm-slim image. See [v6.26](docs/checkpoints/CHECKPOINT_v6_26.md) for the combined executed run.

## Historical v4.1 handoff

The following text records the initial checkpoint and includes historical statements about test execution and functionality. See the versioned checkpoints for current results.

Start here. Read `docs/architecture/ARCHITECTURE.md` first (latest decisions); `docs/archive/Architecture_v4_Historical.md` and `docs/archive/Review_Matrix.md` retain v4 context. This is the first incremental coding checkpoint, not a completed website or a production migration.

## Run gateway tests (Node 22.16+; no npm packages)
```sh
node --experimental-strip-types --test gateway/core.test.ts
```
Gateway and fixed parameterized query adapters are dependency-injected. Tests use mocks; they do not validate real Supabase tokens or execute SQL. No fake production login.

## Run SQL tests (Docker Desktop; disposable only)
From the extracted `Venture_v4_1` directory in PowerShell or terminal:
```sh
docker compose up -d --build --wait
docker compose exec -T db bash /workspace/run_tests.sh
docker compose down -v
```
The last command destroys only this disposable Compose project's volumes. Repeat with a fresh cluster. No host DB port exposed. The scripts require local superuser and fixed local DB name. Never apply this pack directly to hosted Supabase. 59 original + 14 new assertions; currently unexecuted. CI definition included, not run.

## Next checkpoint acceptance
1. Run SQL suites; save TAP output and fix failures. Add multi-session contention, rate counter commits after rejected commands, cap/boundary and lifecycle concurrency tests. Limiter uses fixed windows, not exact rolling limits, and is not production DDoS protection.
2. Verify synthetic hosted Supabase role grants, TLS pooler connection, disabled Data API and Storage/Realtime bypass checks. Configure Auth provider and server verification. Never use service-role or postgres login from web.
3. Add actual Next.js gateway route adapters, body size and request timeout caps, session/CSRF/MFA checks, and first Student/Organisation/Admin workflow. Install and pin supported dependencies with lockfile on a network-enabled machine; no packages installed here.
4. Keep G0–G6 closed until evidence; research via anonymous Google Forms can run in parallel. No paid/cloud/legal commitment for current synthetic development.

## Files
- `db/001_security_slice.sql`, `tests/001_security.sql`: unchanged original v4 SQL and tests.
- `db/002_rate_limit.sql`, `tests/002_rate_limit.sql`: portable limiter and grants.
- `gateway/core.ts`, `gateway/adapters.ts`, `gateway/core.test.ts`: executable gateway logic and mock tests.
- `evidence/gateway-tests.txt`: actual Node test log.
- `.github/workflows/development.yml`: reproducible checks for a future repository.

Official references checked: https://supabase.com/changelog.md ; https://supabase.com/docs/guides/database/connecting-to-postgres ; https://supabase.com/docs/guides/api/securing-your-api ; https://supabase.com/docs/guides/auth/server-side/creating-a-client
