# Development checkpoint v6.74 — course staff management

Builds on [v6.73](CHECKPOINT_v6_73.md). Organisation course managers can assign eligible organisation authors to one course, grant or revoke grading permission, manage course-manager permission, remove assigned staff, and inspect a private paginated change history. Organisation membership and course assignment remain separate: course team access does not itself enrol a learner or grant organisation-wide authority.

## Scope and security boundaries

- Added `venture_data.courses.staff_roster_version` for optimistic concurrency and a `can_manage_staff` permission on each course assignment.
- Course creators are managers. Existing assigned authors are backfilled as managers so the new gate does not strand their existing courses. Newly assigned authors receive neither grading nor manager permission until a manager grants it explicitly.
- Added manager-only, version-checked add/remove and permission changes, request-ID replay protection, append-only audit history, and cursor-paged roster, eligible-author candidate and history reads.
- Every database command rechecks the signed-in actor, active approved organisation membership, course assignment and required course-specific permission. Course reads lock and recheck the course and actor assignment so they cannot return a roster across a concurrent revocation.
- Preserved server-only database access and fixed workflow allowlists. Invalid command fields, missing MFA and tenant mismatches fail closed.
- The current data model exposes person UUIDs in these screens because it has no safe display-name field. Human-readable directory labels need a separate privacy-scoped design.

## Verification evidence

- `npm test`: 66/66 passed.
- `npm run typecheck`: passed after the hosted smoke fixture update.
- `npm run build`: passed.
- `npm run preview:browser`: passed, including roster and eligible-author paging, exact idempotent retry, separate grade/manager permissions, stale-version refresh, denial-state clearing, and accessibility checks. Workflow API responses in this UI sequence are simulated.
- `scripts/test-local-restore.ps1 -WithConcurrency`: passed with migration `20270116000000_synthetic_course_staff_management.sql`, SQL test `055_course_staff_management.sql`, the concurrent same-version staff-add check, and the disposable PostgreSQL restore drill.
- Applied and verified migration `20270116000000_synthetic_course_staff_management.sql` on the configured synthetic Supabase project only.
- `npm run smoke:synthetic -- --workflow`: exit code 0 on the synthetic project. Covered real sign-in and MFA, creator manager access, eligible author candidates, learner and cross-tenant denial, staff assignment, exact replay, changed-intent rejection, default-deny permissions, explicit permission grants, private history, existing course/quiz/lab/review workflows and disposable fixture cleanup.
- No production database or paid infrastructure was used.

## Files

- [`20270116000000_synthetic_course_staff_management.sql`](../../supabase/migrations/20270116000000_synthetic_course_staff_management.sql)
- [`055_course_staff_management.sql`](../../tests/055_course_staff_management.sql)
- [`course-staff-management-concurrency.test.mjs`](../../tests/course-staff-management-concurrency.test.mjs)
- [`course-staff.tsx`](../../app/course-staff.tsx)
- [`course-cohorts.tsx`](../../app/course-cohorts.tsx)
- [`workflow.ts`](../../server/workflow.ts)
- [`smoke-synthetic.ts`](../../scripts/smoke-synthetic.ts)
- [`test-preview-browser.ts`](../../scripts/test-preview-browser.ts)
- [`COURSE_STAFF_MANAGEMENT.md`](../design/COURSE_STAFF_MANAGEMENT.md)

## Remaining scope

This remains a synthetic development prototype, not a public launch. Independent security and abuse review, broader device and accessibility acceptance, real recovery-link delivery, retention/deletion, monitoring and incident response, hosted backup/restore validation, identity verification, applicant onboarding and partner/legal readiness remain open. Lab code execution and file uploads remain unavailable. See the [product workflow roadmap](../planning/PRODUCT_WORKFLOW_ROADMAP.md).
