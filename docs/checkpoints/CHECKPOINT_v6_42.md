# Checkpoint v6.42 — Student grade correction status

Builds on [v6.41](CHECKPOINT_v6_41.md). Student Feedback now explains whether the latest correction request for a released lab grade is pending, approved or rejected, and keeps the current approved/released score visible according to existing release rules.

## Implemented

- Extended the existing restricted student lab-grade page response with correction status and status timestamp. The request shape, keyset cursor, 25-row page bound and released-grade scope stay the same.
- The displayed grade continues to use the original release or latest approved correction. A pending or rejected proposal does not alter it.
- Added an internal reviewer-owned projection which verifies exact learner ownership, active enrollment, active organisation and released submission. It returns only status/timestamp. Student Feedback never receives proposed score, proposed feedback, proposal reason or rejection reason.
- Added accessible status panels for pending independent review, approved corrections and rejected corrections; no panel is added where no correction exists.
- Added SQL coverage for four states, a newer pending proposal after an older approval, score preservation, private-field omission, tenant/learner scope and function grants.

## Main files

- `supabase/migrations/20270101040000_synthetic_student_correction_status.sql` — internal status projection and enriched grade page.
- `tests/029_student_correction_status.sql` — 17 pgTAP assertions.
- `app/c2c/student-feedback.tsx` — student status display.
- `scripts/apply-synthetic-migrations.ts`, `scripts/smoke-synthetic.ts`, `scripts/test-preview-browser.ts`, `run_tests.sh` — synthetic migration, hosted, browser and Docker regression support.
- [Student grade correction status design](../design/STUDENT_GRADE_CORRECTION_STATUS.md).
- [v6.42 verification summary](../../evidence/v642-summary.md).

## Executed verification

- Disposable local Docker PostgreSQL: **986 pgTAP assertions passed**, including 17 new correction-status assertions.
- Local concurrency suite: **92 passed**.
- Local logical backup/restore drill: passed.
- `npm test`: **44 passed**.
- `npm run typecheck`: passed.
- `npm run build` with `NEXT_PUBLIC_LESSON_REVISIONS=true`: passed.
- Synthetic migration runner applied and verified the v6.42 migration on `venture-synthetic-dev`.
- Full synthetic hosted workflow and preview browser regression: passed; exact learner correction statuses/scores were checked in the hosted workflow and all status panels were exercised in the browser. See [v6.42 verification summary](../../evidence/v642-summary.md).

No production database or paid infrastructure was used.

## Still open

Correction notifications, support and account settings, remaining launch-readiness gates and the wider product roadmap remain open.
