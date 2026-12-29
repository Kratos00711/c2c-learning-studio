# Security policy

This repository is a synthetic learning-platform prototype. It is not approved for production or real learner data. Current launch/security gates remain in the roadmap and versioned checkpoints.

## Private reporting

Use [GitHub private vulnerability reporting](https://github.com/Kratos00711/c2c-learning-studio/security/advisories/new). Do not post credentials, TOTP seeds, bearer tokens, database URLs/passwords, authentication traces or exploitable details in public issues or pull requests. Use synthetic, minimal reproduction examples.

## Credentials and API source

- Keep private values in ignored `.env.local`, `.env.preview.local`, `.env.staging-admin.local` and `.env.staging-auth.local`. Only `.env.example` is tracked, with blank placeholders.
- API route source is ordinary application code. Its presence in this public repository does not expose runtime environment credentials. Database access stays on the server, using the restricted gateway role.
- Do not place credentials in `NEXT_PUBLIC_*`, browser bundles, screenshots, logs, fixtures, workflow files or GitHub issues. The public revision flag is configuration, not a credential.
- GitHub secret scanning/push protection and full-history Gitleaks checks supplement reviews; they do not prove that every possible secret or security bug will be detected.
- If a credential is exposed, revoke/rotate it at its provider first, check its access/audit scope and report privately. Removing a file or adding `.gitignore` does not erase earlier Git history. Do not rewrite published history or modify production as an unreviewed cleanup shortcut.

## Development boundaries

Never point tests at production. Hosted tools pin the original synthetic project and validate role/host/TLS configuration. The web application must never use owner/admin database credentials. Preserve tenant isolation, current eligibility/enrollment checks, staff MFA, immutable published content and release/correction rules. Untrusted code execution remains disabled until its separate security and cost gates are met.

## Repository controls

`main` requires pull requests, successful `repository-safety`, `application` and `database` checks, current base synchronization and resolved conversations. Admins follow the same rules; force-push and branch deletion are blocked. There is one maintainer, so independent approval is not falsely claimed or made impossible by a self-review requirement. Add a separate authorized reviewer and enable required approvals before treating merges as independently reviewed.

Actions use commit-pinned official actions, read-only tokens and standard public Ubuntu runners. CI receives no hosted environment credentials, uses no `pull_request_target`, publishes no artifacts/caches and does not deploy. Dependency/security update PRs require the same checks and are not auto-merged. Preserve verified checkpoint tags.

See [contribution workflow](CONTRIBUTING.md), [documentation map](docs/README.md) and [GitHub branch protection docs](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-protected-branches/about-protected-branches).
