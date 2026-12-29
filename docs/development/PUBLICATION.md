# Public source and version control

Public repository: https://github.com/Kratos00711/c2c-learning-studio

The initial public source baseline is checkpoint v6.32. This is a synthetic development prototype, not a production service or launch-ready release. Published checkpoints describe the scope and limits of their executed verification. The v6.32 evidence files accompany this baseline; older raw logs, screenshots, local handoffs and exports remain local. Their absence from the public repository does not mean those checks were rerun during publication.

The existing local Git history is preserved separately. The public history starts from the requested GitHub GPL-3.0 license commit and the reviewed v6.32 source snapshot. Product development resumed on `wip/staff-completion` at the user's request. Subsequent checkpoint documents record their implementation and verification; unmerged branch work does not change the tagged v6.32 baseline.

## Working workflow

Edit and test in the local project folder. Use a feature branch for each subsequent checkpoint, commit a coherent change with its validation and open a pull request against `main`. GitHub is the remote copy and review surface; local edits are not uploaded automatically. Keep the tested baseline tagged separately from work in progress. Never use a force push to replace public history during normal development.

All `.env` files except the placeholder `.env.example` remain ignored. Do not commit passwords, MFA secrets, database URLs containing credentials, private keys, production data, database dumps or authentication traces. Stored synthetic credentials are not contributor credentials. Contributors must configure their own isolated development environment and must not point tests or migrations at production. Hosted scripts intentionally refuse projects other than the original pinned synthetic project; do not remove that guard as a setup shortcut.

Run `npm ci`, `npm test`, `npm run typecheck` and `npm run build` for application checks. Follow README for disposable Docker SQL/concurrency/restore checks. Hosted verification requires privately configured synthetic access and is not included in public CI. The repository-hardening workflow now runs on PRs and main pushes using standard public runners, with read-only permissions, pinned actions and no persistent cache/artifact storage. Required checks cover source safety, Node/build/typecheck and disposable SQL/concurrency/restore. No hosted database credentials or deployment are included. See [contributing](../../CONTRIBUTING.md) and [security policy](../../SECURITY.md).

## License scope

Project-owned source is licensed under GNU GPL version 3, using SPDX identifier `GPL-3.0-only`; see LICENSE. Third-party dependencies retain their own licenses, as described in THIRD_PARTY_NOTICES.md and their distributed license files. Public source publication does not grant rights to third-party brands, externally hosted images or other assets beyond the permissions their owners provide. Do not copy private credentials, internal handoffs or exported user data into the public repository.
