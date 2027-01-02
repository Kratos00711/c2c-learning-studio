# Checkpoint v6.51 — private support requests

Builds on [v6.50](CHECKPOINT_v6_50.md). Students and organisation members can submit private support requests or complaints from their current workspace. MFA platform administrators can triage and answer them in an in-app queue.

## Implemented

- Added tenant and workspace-scoped requester submission and paginated request history.
- Added an MFA-gated platform administrator queue, status transitions, in-app responses, version checks, and audited idempotent retries.
- Added forced RLS and restricted database command functions; browser roles cannot query the support or audit tables directly.
- Added support sections to student and organisation workspaces and a platform support queue to the admin workspace.
- Explained privacy boundaries in the UI: no email, uploads, or third-party support service; users are asked not to enter credentials or secrets.
- Added a preview browser E2E path for organisation submission, admin response, and requester-visible response. Cleanup is restricted to the fixed disposable synthetic browser fixture.
- Corrected a hosted smoke assertion: a test identity that has both enrollment and organisation membership is allowed to choose either authorized workspace. Cross-tenant scope remains separately denied and tested.

## Verification

- `npm test`: **48 passed, 0 failed**.
- `npm run typecheck`: passed.
- `npm run build`: passed.
- `scripts/test-local-restore.ps1 -WithConcurrency`: exited 0; SQL harness and local restore checks passed, including **94 concurrency tests**. No hosted backup restore was claimed.
- Synthetic migration runner verified `20270101110000_synthetic_support_requests.sql` on the allowlisted `venture-synthetic-dev` project.
- Hosted synthetic `smoke-synthetic.ts --password --totp --workflow`: exited 0. Password/TOTP, workspace and tenant checks, existing course/quiz/lab/review/correction/cohort/timetable workflows, support submission, admin response, retry behavior, and fixture cleanup passed.
- `npm run preview:admin-browser`: exited 0. Browser submitted an organisation support request, saved an admin response, confirmed the response in the organisation workspace, and cleaned the disposable fixture.
- `git diff --check`: passed.

No production database or paid resource was used. Support retention, deletion periods, attachments, email notifications, and service-level commitments remain open product/privacy decisions.
