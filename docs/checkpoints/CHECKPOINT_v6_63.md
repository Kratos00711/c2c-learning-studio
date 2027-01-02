# Development checkpoint v6.63 — per-enrollment completion criteria

Builds on [v6.62](CHECKPOINT_v6_62.md). Adds Course Studio controls for assigning immutable completion criteria to each active enrollment. An author can pin a learner to a published policy version or set the enrollment to follow future publications.

## Product and access behavior

- Course completion policy versions stay immutable. Publishing a new course policy does not silently change an enrollment pinned to an older version.
- Each `(organisation, course, learner)` assignment has an append-only, increasing assignment version. No assignment row means version 0 and follow-latest. A row with a null policy version explicitly follows latest; a row with a version pins to that immutable policy.
- Assignment management is restricted to an eligible organisation author with course assignment and MFA. Grader-only staff keep completion review/status access and can see the effective policy summary in the roster, but cannot open assignment history or change an assignment.
- Students can read the effective policy selected for their own active enrollment and request status or issuance using both policy and assignment versions. A stale token returns a conflict and requires a reload.
- An exact retry for an already-issued record remains idempotent across later reassignment and returns the same immutable record. A stale request for new issuance is rejected. Assignment changes do not rewrite old records or evidence.
- The database remains server-only behind fixed workflow commands and the restricted gateway role. The assignment table has forced RLS; the gateway has no direct table access.
- The student browser contract check uses the exact assignment projection returned by the gateway through a narrow route mock because the configured preview login is not the synthetic learner. Real learner authorization and status/issue permissions are covered in pgTAP.
- No production database or paid infrastructure was used.

## Files

- Migration: `supabase/migrations/20270106000000_synthetic_enrollment_completion_policy_assignments.sql`
- SQL coverage: `tests/042_enrollment_completion_policy_assignments.sql` (60 pgTAP assertions)
- Concurrency coverage: `tests/completion-assignment-concurrency.test.mjs` (107 total concurrency checks in the harness)
- Server command validation and SQL routing: `server/workflow.ts`, `app/workflow-http.ts`
- Course Studio UI and student completion UI: `app/enrollment-completion-assignment.tsx`, `app/completion-policy.tsx`, `app/student-completion-record.tsx`, `app/staff-completion-insights.tsx`, `app/workflow-panel.tsx`
- Synthetic migration registry and browser checks: `scripts/apply-synthetic-migrations.ts`, `scripts/test-preview-completion-assignment-browser.ts`, `scripts/test-preview-completion-browser.ts`, `scripts/test-preview-staff-completion-browser.ts`
- Design: [enrollment completion-policy assignment](../design/ENROLLMENT_COMPLETION_POLICY_ASSIGNMENT.md)

## Verification executed

- `powershell -NoProfile -ExecutionPolicy Bypass -File scripts/test-local-restore.ps1 -WithConcurrency` — passed. The complete local Docker PostgreSQL SQL suite passed; assignment tests passed 60/60, concurrency tests passed 107/107, and restore/schema/RLS/role/grant checks passed.
- `npm test` — 62 passed, 0 failed. `npm run typecheck` and `npm run build` passed.
- The pinned synthetic migration applier verified all prior migration markers and applied/verified v6.63 on the designated `venture-synthetic-dev` project.
- `npm run preview:completion-assignment-browser` — passed. Course Studio pinned a distinct enrolled learner to policy v1, retained that pin after v2 publication, rejected a stale assignment version, reset to follow-latest, and showed v3 after publication. The student UI rendered the gateway-verified v1 and v3 projections. Exact disposable fixture cleanup passed.
- `npm run preview:completion-browser` — passed, including hidden-success issue retry, immutable record history, superseded assignment messaging, denied-read clearing, and accessibility checks.
- `npm run preview:staff-completion-browser` — passed, including staff completion roster pagination, live correction validity, immutable history, denied-read clearing, and accessibility checks.
- `node scripts/check-repository-safety.mjs` and `git diff --check` — passed.

## Remaining scope

Course invitations and controlled recovery email delivery still need separate synthetic designs and tests. Organisation approval, identity verification, retention/deletion and backup-restore operations, independent security and load review, monitoring/incident exercises, privacy/legal work, and launch readiness remain open. This checkpoint records synthetic development evidence; it is not a production-readiness claim.
