# Development checkpoint v6.66 — student lab submission history

Builds on [v6.65](CHECKPOINT_v6_65.md). Students can inspect a paginated history of their lab submissions, including immutable lab edition identity, course context, submission time, and the exact source attached to each receipt.

## Product behavior and access

- The Feedback screen shows the learner's own submission history, newest first, in 25-row keyset pages. Empty, loading, error, and permission-denied states are explicit.
- History is metadata-only. A source view uses the existing scoped submission receipt workflow for that exact immutable lab edition; source from another learner or edition is not returned.
- Access requires the current authenticated learner, active organisation membership, active enrollment, and eligibility. Database locks recheck lifecycle state after waiting.
- The cursor includes the full UTC timestamp precision and submission UUID tie-breaker, so equal timestamps do not skip or duplicate rows.
- Lab execution remains unavailable. This feature only displays saved source and receipt metadata.

## Implementation

- Added `venture_cmd.student_lab_submission_history_page`, restricted execution, forced-RLS backing access, and an index for the learner's descending submission history.
- Added a shared C2C history component and mounted it on the student Feedback route. The legacy workflow panel only renders it for the relevant student views.
- Extended the synthetic preview browser flow to submit original and revised lab editions, inspect both receipts and exact source, run accessibility checks, and remove the disposable fixtures.
- The synthetic migration registry now accepts the exact known successor comments for two functions replaced by the later v6.65 quiz-family migration. Unknown markers remain rejected.

## Verification evidence

- Docker PostgreSQL restore and SQL suite: 20/20 new pgTAP assertions; full concurrency suite 117/117; restore, schema, RLS, and grants checks passed.
- `npm test`: 62/62.
- TypeScript check and production build passed.
- Synthetic migration runner verified all registered migrations through v6.66 against `venture-synthetic-dev`.
- Hosted synthetic browser regression passed for lab revision/retry/history, exact source by edition, accessibility, and cleanup. It reported removal of the exact disposable lab, course, drafts, and editions.
- No production database or paid infrastructure was used.

## Files

- Migration: [`20270109000000_synthetic_student_lab_submission_history.sql`](../../supabase/migrations/20270109000000_synthetic_student_lab_submission_history.sql)
- SQL tests: [`045_student_lab_submission_history.sql`](../../tests/045_student_lab_submission_history.sql)
- Concurrency test: [`student-lab-history-concurrency.test.mjs`](../../tests/student-lab-history-concurrency.test.mjs)
- Student UI: [`student-lab-submission-history.tsx`](../../app/c2c/student-lab-submission-history.tsx)
- Browser regression: [`test-preview-lab-revisions-browser.ts`](../../scripts/test-preview-lab-revisions-browser.ts)

## Remaining scope

This checkpoint is an incremental synthetic-development record, not launch-readiness certification. Organisation approval and full access gating, browser/mobile/accessibility breadth, lab sandbox execution, recovery-mail verification, independent security review, load testing, restore/incident drills, monitoring, retention, and legal/partner readiness remain open. See the [product workflow roadmap](../planning/PRODUCT_WORKFLOW_ROADMAP.md).
