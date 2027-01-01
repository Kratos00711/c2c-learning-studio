# Repository organization and security review

Observed 29 December 2026 for the public `Kratos00711/c2c-learning-studio` repository. This is repository configuration and development verification, not an independent application-security review or production launch approval.

## Applied and read back from GitHub

| Control | Verified setting |
| --- | --- |
| main changes | PR required, enforced for admins |
| Required status checks | repository-safety, application, database; current base required |
| Review conversations | Resolution required |
| Force-push / main deletion | Disabled |
| Independent approvals | 0; sole maintainer, no false peer-review claim |
| Checkpoint tags | Active update/deletion ruleset, no bypass actors, checkpoint-v* pattern |
| Secret scanning / push protection | Enabled |
| Open secret / Dependabot alerts | 0 observed; alerts can change as scanning evolves |
| Dependency alerts / security update PRs | Enabled |
| Private vulnerability reports | Enabled |
| Actions | Official GitHub actions only, full-SHA pinning required |
| Default workflow token | Read-only; bot PR approval disabled |
| Automatic product merging / deployment | Disabled / absent |

## Source and history checks

Gitleaks v8.30.1 scanned the published branch/tag history: 29 commits, approximately 3.17 MB, zero findings. A separate in-memory comparison checked 580 public blobs against nine configured private-value variants: zero matches. Neither check prints or commits the private values. Unpublished legacy history was not uploaded or substituted for the public-history scope. No exposed credential was found that required rotation.

Ignored private environment files remain local. Only the blank `.env.example` is tracked. New repository checks reject credential/dump/capture paths, unsafe CI triggers, unpinned actions, hosted CI secrets, persistent artifact/cache usage and nonstandard runners. API route source stays public application code; runtime credentials stay on the server.

## Organization and contribution controls

Architecture, design, development, planning and historical WIP files moved under `docs/`, with relative links repaired. Versioned checkpoints remain together in `docs/checkpoints/`. Source/runtime directories and original design assets are preserved. Root contributor/security guides, CODEOWNERS, PR and issue templates and weekly grouped dependency-update configuration were added.

PR CI runs Node tests/build/typecheck, source/history safety checks and disposable Docker SQL/concurrency/restore. Standard public Ubuntu runners have no compute charge; no caches/artifacts, paid runners, hosted secrets, production database or deployment are configured. Reassess before changing visibility or runner/storage policy. Pinned Gitleaks downloads are checksum-verified.

## Executed local verification

- 41 Node tests passed, including two negative/positive repository-policy tests.
- Optimized application build passed with the revision flag enabled; its TypeScript check passed.
- Repository safety and current staged private-value scan passed.
- Owned Markdown local links were checked with no missing targets.
- The [first CI run](https://github.com/Kratos00711/c2c-learning-studio/actions/runs/52566758135) passed application/history checks, SQL and 53 concurrency tests but could not find the restore script in its container. The workflow was corrected to copy that script explicitly, matching the local harness. Its failure remains visible; the rerun must pass before merge.
- Actual GitHub workflow runs/check results are authoritative on the hardening PR; required checks must pass before merge. This document does not pre-claim a CI result.

The source reorganization changes no application or database behavior. Existing product draft PRs/checkpoints remain separately versioned; repository hardening does not make the broader product goal complete.

## References

- [Protected branches and availability](https://docs.github.com/en/rest/branches/branch-protection)
- [Public standard runner billing and storage boundaries](https://docs.github.com/en/billing/concepts/product-billing/github-actions)
- [Secret scanning scope and remediation](https://docs.github.com/en/code-security/concepts/secret-security/secret-scanning)
- [Rulesets](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-rulesets/available-rules-for-rulesets)

## Follow-up verification — 1 January 2027

- GitHub's public `main` branch metadata reports `protected: true` and requires the `repository-safety`, `application` and `database` status checks. The authenticated branch-protection detail endpoint returned 403 to the available GitHub connector, so this follow-up does not claim a fresh read of the admin-only details (such as administrator enforcement or force-push settings); those remain documented from the earlier settings review above.
- The active `Immutable verified checkpoints` ruleset applies update and deletion blocks to `checkpoint-v*` tags and lists no bypass actors.
- GitHub Actions reported the v6.43 PR workflow successful for commit `57e76ae56e464fa12ad2ae2c01dcc776a913b212`.
- Local repository safety check passed. Gitleaks v8.30.1 scanned all 40 available commits (about 3.72 MB), with zero findings. `.env.local`, `.env.preview.local`, `.env.staging-admin.local` and `.env.staging-auth.local` are ignored; `.env.example` contains blank credential placeholders.
- The v6.43 application checkpoint remains pushed and tagged as `checkpoint-v6.43`. At this check's recorded time, PR #9 remained draft/unmerged and its description was stale because the GitHub connector returned 403. After the user reconnected GitHub, PR #9's title and description were updated and read back at 21:23 UTC to reflect v6.44; the PR remains draft and unmerged.

This is a repository hygiene follow-up, not a full credential exposure audit of external services and not an application-security certification.
