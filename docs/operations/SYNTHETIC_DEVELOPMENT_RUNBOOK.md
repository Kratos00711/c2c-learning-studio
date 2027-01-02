# Synthetic development verification and recovery

This runbook describes the existing local/synthetic development tools. It is not a production recovery plan. Production restore, retention/deletion, monitoring, incident response exercises and independent security review remain launch gates.

## Boundaries

The working checkout is `C:\2. E Drive\Entrepreneurship`. Hosted scripts pin the development project `rqkdjrgeiykuftpykakq` and verify its pooler host, database, role and TLS certificate configuration. Do not remove these checks to make another environment work. Owner credentials are for scoped synthetic fixture/migration tools; the application uses the restricted gateway role on the server. Neither belongs in client code or public evidence.

Use ignored local environment files. `.env.example` contains placeholders only. Do not paste passwords, TOTP seeds, bearer tokens, database dumps or raw Auth traces into issues or pull requests. Public error logs should contain only bounded classifications, static test steps and results.

## Verification sequence

1. Confirm the branch and inspect pending changes with `git status --short`. Keep the prior checkpoint/tag intact.
2. Run `npm test`. These Node tests cover gateway and domain logic; they do not establish hosted Auth/database correctness.
3. Run `powershell -NoProfile -ExecutionPolicy Bypass -File scripts/test-local-restore.ps1 -WithConcurrency`. The harness creates a unique disposable Compose project, runs SQL/race tests, performs a local logical restore drill and removes its own resources. Its cached Node image and installed dependencies must already be available. It accepts no hosted URL.
4. Apply only the pending allowlisted synthetic migrations using `scripts/apply-synthetic-migrations.ts` and the existing private environment configuration. Do not use an owner connection in the web application.
5. Revision-aware lesson APIs and paginated views are enabled by default. Keep `NEXT_PUBLIC_LESSON_REVISIONS` unset or set it to `true` before build and keep that choice consistent for start/browser/hosted test processes. Set it to `false` only for an explicit rollback to a database that has not received the matching migrations. Run `npm run typecheck`. Never rebuild shared `.next` files while a test server uses them.
6. Run the relevant real browser script and the existing portal browser. Run preview-account browser suites sequentially, since they share one identity/TOTP state. Distinguish real backend operations from intentionally simulated 503/403 responses in the evidence.
7. Run `npm run smoke:synthetic -- --password --totp --workflow`. This verifies actual built HTTP routes, Auth, MFA and workflow isolation. The full suite requires the revision flag; it can wait for real test rate-limit windows. A quiet log is not proof of a hung process. Poll the original process to terminal completion.
8. After all fixture-owning processes finish, run the read-only `scripts/audit-synthetic-fixtures.ts` using the private synthetic owner configuration. Review counts and ACL projections. An exit code alone is not a complete assertion about every historical inventory field.
9. Save each command's actual exit code beside its log. Checkpoint documents must describe failures, reruns, cleanup and limitations. Scan staged files for secrets before committing/pushing; keep CI on standard free public runners without hosted secrets, cache/artifact storage or deployment.

## When a hosted test fails

- Preserve its first log/exit result before rerunning. Record the last completed step and the bounded error classification; do not publish raw exception objects containing connection configuration.
- A missing build flag can leave revision routes returning 404 or the client on its legacy catalog. Correct both build and test/start configuration, then rerun the affected tests. Setting a runtime variable does not replace an already compiled client build.
- A transient read or password-only sign-in 503 has a narrowly bounded existing retry. A denial, stale version, invalid input or failed assertion remains a failure. Do not retry arbitrary writes, reuse a TOTP code or relax tenant/permission checks to make the suite green.
- Direct concurrency probes pin transaction-pooler backends inside a transaction before observing lock waits. A connection failure or inability to observe the expected wait does not establish that the lifecycle race passed. Re-run after identifying the stage; retain the failure evidence.
- Let fixture cleanup run. The full smoke tool reconnects with a fresh owner connection for its own known fixture identifiers. Browser scripts guard the exact org/course/person sets they created. Do not replace these predicates with broad deletion by title or tenant.
- Historical interrupted-cleanup scripts target particular old runs. Inspect their fixed identifiers and guards before using one; they are not generic maintenance commands. Never delete intentional preview/smoke accounts simply because an inventory lists them.
- After cleanup, verify that disposable workflow users, browser fixtures, test MFA factors, policy/record rows and orphaned test organisations are absent. Intentional preview/smoke accounts may remain. If fixture ownership is uncertain, stop deletion and investigate read-only.

## Restore scope and local Docker problems

The executed restore drill creates/restores a logical test database on a disposable local cluster with roles already present. It checks selected restored records, restricted reads and denied private-table access. It does not test provider-managed backups, lost cluster roles, complete hosted disaster recovery, production recovery time/objectives or paid backup availability.

If Docker cannot mount the checkout after a drive move, use the current real checkout path and inspect Docker Desktop engine/share configuration. Do not delete unrelated containers, volumes, OneDrive files or application data. The harness cleanup targets only its unique Compose project. If startup fails, save the error and confirm the intended workspace before changing any share configuration.

## Publication and remaining operations work

Checkpoint source/evidence is published to feature branches; tags preserve verified milestones. Review/merge is separate from push. The public GitHub workflow runs on PRs/main pushes using pinned official actions, standard free public runners, read-only tokens and no persistent cache/artifact storage, hosted secrets or deployment step. See [publication rules](../development/PUBLICATION.md) and [checkpoint index](../checkpoints/README.md).

A production runbook still needs agreed service ownership, recovery objectives, verified backups/restore, consent and retention rules, account recovery/revocation procedures, monitoring/alerts, incident escalation and independent review. This document implements none of those provider or policy controls and does not make the prototype launch-ready.
