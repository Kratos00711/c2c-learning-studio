# Development checkpoint v6.62 — paged workspace and correction history

Builds on [v6.61](CHECKPOINT_v6_61.md). Adds a safe page-at-a-time workspace picker and paginated lab correction history for authorised reviewers. The two reads stay behind the server gateway and keep their organisation, identity, eligibility, membership, enrollment, and MFA checks.

## Product and access behavior

- Workspace discovery returns at most 25 organisation IDs and a cursor. Student results require the current person to have an active enrollment; organisation results require active membership and the existing MFA gate. The browser can append pages without duplicate rows. Selecting an organisation remains a navigation choice; the database rechecks access on every later operation.
- Lab correction history returns at most 25 rows, ordered newest first by timestamp and correction ID. Its cursor preserves PostgreSQL microsecond timestamp precision and breaks timestamp ties with the correction UUID. Only the current authorised reviewer can read it; the page includes proposal and decision status needed by the review UI.
- Review and workspace reads use fixed command functions through the server-only gateway. Direct client execution and raw private-table access remain denied.
- Browser regressions now exercise the current paged quiz API and use exact sign-out controls. Preview retry tests clear only the configured synthetic preview account’s rate-limit buckets to make the long browser run independent of earlier actions.
- No production database, deployment, or paid infrastructure was used.

## Files

- Workspace migration: `supabase/migrations/20270105000000_synthetic_workspace_discovery_pages.sql`
- Correction migration: `supabase/migrations/20270105010000_synthetic_lab_correction_history_pages.sql`
- SQL coverage: `tests/040_workspace_discovery_pages.sql` (18 pgTAP assertions) and `tests/041_lab_correction_history_pages.sql` (13 assertions), registered in `run_tests.sh`
- Gateway route and command mapping: `server/routes.ts`, `server/workflow.ts`
- Picker and reviewer UI: `app/workspace-form.tsx`, `app/workflow-panel.tsx`
- Synthetic migration registry: `scripts/apply-synthetic-migrations.ts`
- Browser coverage: `scripts/test-preview-workspace-discovery-browser.ts`, `scripts/test-preview-lab-browser.ts`, `scripts/test-preview-completion-browser.ts`, and `scripts/test-preview-browser.ts`
- Design notes: [workspace discovery pagination](../design/WORKSPACE_DISCOVERY_PAGINATION.md) and [lab correction history pagination](../design/LAB_CORRECTION_HISTORY_PAGINATION.md)

## Verification executed

- `powershell -NoProfile -ExecutionPolicy Bypass -File scripts/test-local-restore.ps1 -WithConcurrency` — passed. This run included the complete Docker PostgreSQL SQL harness, both new pgTAP suites (18/18 and 13/13), 99/99 concurrency tests, and the restore/schema/role/grant checks.
- The synthetic migration applier applied and verified both new migrations on the designated development project.
- `npm run preview:workspace-discovery-browser` — passed against the synthetic project: 31 disposable organisations were read as pages of 25 and 7, cursor exhaustion was verified, and all test-created records were removed.
- `npm run preview:lab-browser` — passed against the synthetic project, including quiz and lab submission, review, grade release, correction retry/rejection checks, reload persistence, and exact fixture cleanup.
- `npm run preview:completion-browser` — passed against the synthetic project, including the 20-item quiz review page plus its final one-item page, released-grade/privacy checks, completion history, and fixture cleanup.
- `npm run preview:browser` — passed against the synthetic project, including workspace picker append/deduplication and dashboard retry. Its harness clears only the configured synthetic test account’s rate-limit buckets.
- `npm test` — 62 passed, 0 failed. `npm run typecheck`, `npm run build`, `node scripts/check-repository-safety.mjs`, and `git diff --check` — passed.

## Remaining scope

The latest list audit found no active user-facing first-100 truncation in the inspected current paths; remaining matches appear in legacy or explicit rollback paths. Next product candidates are cohort invitations and per-enrollment completion-policy assignment, each requiring a separate tenant-scoped lifecycle design. Synthetic recovery-email delivery still needs a controlled mailbox and callback. Organisation approval, identity verification, retention/deletion workflows, independent security and load review, incident/monitoring evidence, privacy/legal work, and launch readiness remain open. This checkpoint is not a production-readiness claim.
