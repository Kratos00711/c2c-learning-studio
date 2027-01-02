# Checkpoint v6.50 — structured lab review rubrics

Builds on [v6.49](CHECKPOINT_v6_49.md). Course Studio authors can attach a versioned 100 point rubric to a lab edition. Assigned reviewers score each criterion, and learners see the breakdown only after grade release.

## Implemented

- Added up to ten rubric criteria per lab revision. Each criterion has a stable ID, label, description, ordering, and maximum points. A nonempty rubric must total exactly 100.
- Published rubrics are stored against the immutable lab edition. Later edits create another edition and do not alter the rubric attached to earlier learner submissions.
- Added author editing and historical edition preview, student rubric display, staff per-criterion scoring, server-calculated totals, and immutable review snapshots.
- Kept grade release as the visibility boundary. Pending correction state hides the old criterion breakdown because it no longer explains the current corrected grade.
- The legacy numeric review command cannot bypass the rubric for a rubric-backed edition.
- Fixed smoke fixture cleanup to remove stale synthetic test-account fixtures by their exact test identity and tenant scope. Browser fixture cleanup now includes rubric rows.
- Made the quiz-notification migration safe to rerun when its policies already exist; adjusted the migration verifier so an already-applied newer grade-page marker is not downgraded by the preceding migration check.

## Verification

- `npm test`: **48 passed, 0 failed**.
- `npm run typecheck`: passed.
- `npm run build`: passed.
- `powershell -ExecutionPolicy Bypass -File scripts/test-local-restore.ps1 -WithConcurrency`: exited 0. This includes the SQL harness, **92 concurrency tests**, and local restore checks. No hosted recovery was claimed by this local restore drill.
- `scripts/apply-synthetic-migrations.ts`: verified the allowlisted synthetic project and migrations `20270101090000` and `20270101100000`.
- `NEXT_PUBLIC_LESSON_REVISIONS=true ... scripts/smoke-synthetic.ts --password --totp --workflow`: exited 0 on `venture-synthetic-dev`, including real password and TOTP sign-in, rubric publication, criterion scoring, release-only learner visibility, and disposable fixture cleanup.
- `npm run preview:lab-revision-browser`: exited 0 on the synthetic preview. It exercised rubric editing and immutable edition inspection, lost-response retry behavior, private-case preservation, permission-error clearing, mobile overflow, accessibility, and exact fixture cleanup.

No production database was used and no paid resource was created. Broader launch and security readiness work remains open.
