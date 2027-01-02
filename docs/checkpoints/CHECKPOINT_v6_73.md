# Development checkpoint v6.73 — private paginated student quiz history

Builds on [v6.72](CHECKPOINT_v6_72.md). Learners can inspect their own quiz attempts across published and older quiz editions in the selected organisation. The history reports state, close time, submission time and the learner's receipt. It omits prompts, options, correct answers, scores and unreleased grade data.

## Scope and security boundaries

- Added `venture_cmd.student_quiz_attempt_history_page` behind the fixed server workflow command `studentQuizAttemptHistoryPage`.
- The SQL function verifies the approved active organisation, current active eligible student, active enrollment and exact organisation scope before returning attempt metadata. Tenant and actor are bound inside SQL; the browser cannot query attempt rows directly.
- Results use a stable `(deadline, attempt_id)` keyset cursor, return at most 25 entries per page, and include a supporting partial index for workflow attempts.
- The Practice screen has a dedicated attempt-history panel with explicit load, reload, continuation, empty, busy and error states. Access denials clear previously rendered history.
- Closed attempts remain visible, submitted receipts remain visible, and history can include attempts tied to earlier editions. No answer or grade is included in the history response.

## Verification evidence

- `npm test`: 66/66 passed.
- `npm run typecheck`: passed.
- `npm run build`: passed.
- `npm run preview:browser`: passed, including the Practice attempt-history panel, receipt display and cursor continuation. The new history response in this browser assertion is simulated; hosted data verification is separately recorded below.
- `npm run smoke:synthetic -- --workflow`: passed against the designated synthetic Supabase project. It verified a submitted old quiz edition and a new in-progress edition appear only for their student, tenant-scoped requests return no foreign history, partial cursors are rejected, and answer/prompt/score fields are absent.
- `scripts/test-local-restore.ps1 -WithConcurrency`: passed through `tests/054_student_quiz_attempt_history.sql` (23 assertions), 120/120 concurrency checks, and local restore verification.
- No production database or paid infrastructure was used.

## Files

- [`20270115000000_synthetic_student_quiz_attempt_history.sql`](../../supabase/migrations/20270115000000_synthetic_student_quiz_attempt_history.sql)
- [`054_student_quiz_attempt_history.sql`](../../tests/054_student_quiz_attempt_history.sql)
- [`student-quiz-attempt-history.tsx`](../../app/c2c/student-quiz-attempt-history.tsx)
- [`workflow.ts`](../../server/workflow.ts)
- [`workflow-panel.tsx`](../../app/workflow-panel.tsx)
- [`smoke-synthetic.ts`](../../scripts/smoke-synthetic.ts)
- [`test-preview-browser.ts`](../../scripts/test-preview-browser.ts)

## Remaining scope

This remains a synthetic development prototype, not a production or public-launch readiness claim. Independent security and abuse review, broader mobile/accessibility/load acceptance, real recovery-link/password-change testing, retention/deletion, monitoring and incident response, hosted backup/restore validation, organisation identity verification, anonymous applicant intake and partner/legal readiness remain open. Code execution and file uploads remain unavailable. See the [product workflow roadmap](../planning/PRODUCT_WORKFLOW_ROADMAP.md).

Run local database, concurrency and restore checks from the repository root with:

```powershell
.\scripts\test-local-restore.ps1 -WithConcurrency
```
