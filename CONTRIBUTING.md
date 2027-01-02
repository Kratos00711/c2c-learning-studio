# Contributing

Project-owned source uses GPL-3.0-only; see LICENSE and THIRD_PARTY_NOTICES.md. Do not contribute code/assets you cannot license under the applicable terms.

1. Work locally on a feature/fix/chore branch. Keep changes focused, with current source and checkpoint evidence.
2. Keep secrets in ignored local environments; use `.env.example` as a blank template. Read SECURITY.md before sharing a reproduction.
3. Run `node scripts/check-repository-safety.mjs`, `npm test`, `npm run typecheck` and `npm run build`. Revision-aware lesson APIs and pagination are enabled by default; use `NEXT_PUBLIC_LESSON_REVISIONS=false` only as an explicit rollback for a database without the matching migrations. Keep the build and server setting consistent.
4. Run disposable SQL/concurrency/restore checks for database changes. Use only the pinned synthetic project for hosted verification; never production. Clearly distinguish actual hosted operations from simulated browser faults.
5. Open a PR using the template. State exact executed commands/results, unrun checks, migrations, compatibility, remaining limits and cleanup. Never infer a pass from old logs.
6. Wait for required checks and resolve review conversations. Sync with main when required and rerun after meaningful changes. `main` cannot receive direct/force pushes, including by admins.
7. Merge through the PR workflow once checks pass; do not disable protection to bypass a failure. Preserve checkpoint tags and history. Stacked feature PRs should be integrated in dependency order.

Only one maintainer currently has access. Required independent approval is intentionally zero; CODEOWNERS requests the maintainer's attention but does not constitute independent review. When another reviewer joins, configure required approval before claiming peer-reviewed merges. No bot auto-merge is enabled.

CI uses free standard runners for this public repository, with no paid runner, artifact/cache upload, production/hosted secrets or deployment. Reassess this policy before changing repository visibility or runner/storage settings. See [GitHub billing](https://docs.github.com/en/billing/concepts/product-billing/github-actions).

Architecture, design, development instructions, planning and historical WIP records are organized in [docs](docs/README.md). Preserve architectural decisions and existing behavior; do not treat archived checkpoint claims as current verification.
