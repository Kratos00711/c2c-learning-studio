# Development checkpoint v6.65 — quiz family attempt policy

Builds on [v6.64](CHECKPOINT_v6_64.md). An organisation author can set an optional total attempt limit across a quiz and its immutable published editions. The original one-attempt-per-edition behavior remains the default.

## Product behavior

- A finite family limit accepts 1 through 20 total attempts across the root quiz and all published editions. The server counts submitted and expired starts too.
- Starting the same edition again returns its existing attempt, including at a full family limit. Learners can resume an in-progress attempt; a new edition start is blocked when the family is exhausted.
- Publishing another edition does not reset the count. Raising or lowering a cap leaves historical attempts intact. Lowering below the current count blocks new starts.
- Authors can restore the legacy per-edition rule by clearing the optional family cap. The editor retains the same policy request for an explicit retry and blocks edition publication while a policy edit is unsaved.
- The student Practice screen shows family usage and remaining attempts. A finished cap disables only fresh starts and keeps an existing in-progress edition resumable.

## Access and concurrency

- `venture_data.quiz_attempt_policies` is keyed by `(org_id, root_quiz_id)` and uses a null cap for legacy behavior. Published editions resolve through `quiz_published_revisions`.
- The browser only calls server workflow endpoints. Author commands require MFA and server-side input validation. Forced RLS and fixed security-definer commands protect the policy table; gateway roles have no direct policy-table access.
- A family-level advisory lock orders policy changes against starts. Starts then take a separate per-learner family lock, so different learners do not serialize behind one another. Existing lifecycle row locks and post-wait enrollment/eligibility checks remain in the start path.
- Student page metadata contains only the configured cap, that learner’s family count, and remaining count. It does not expose answer keys or another learner’s attempts.

## Files

- Migration: [`20270108000000_synthetic_quiz_family_attempt_policy.sql`](../../supabase/migrations/20270108000000_synthetic_quiz_family_attempt_policy.sql)
- SQL coverage: [`044_quiz_family_attempt_policy.sql`](../../tests/044_quiz_family_attempt_policy.sql) (22 pgTAP assertions)
- Concurrency coverage: [`quiz-family-attempt-concurrency.test.mjs`](../../tests/quiz-family-attempt-concurrency.test.mjs), plus existing quiz-start lifecycle cleanup updates
- Server validation and command routing: [`workflow.ts`](../../server/workflow.ts), [`workflow-http.ts`](../../app/workflow-http.ts)
- Author and learner UI: [`quiz-revision-editor.tsx`](../../app/quiz-revision-editor.tsx), [`workflow-panel.tsx`](../../app/workflow-panel.tsx)
- Synthetic migration registry and browser regression: [`apply-synthetic-migrations.ts`](../../scripts/apply-synthetic-migrations.ts), [`test-preview-quiz-revisions-browser.ts`](../../scripts/test-preview-quiz-revisions-browser.ts)
- Design: [quiz attempt policies](../design/QUIZ_ATTEMPT_POLICIES.md)
- Corrected cohort course-picker documentation: [course cohorts](../design/COURSE_COHORTS.md)

## Verification executed

- `scripts/test-local-restore.ps1 -WithConcurrency` — passed in disposable local Docker PostgreSQL. All SQL suites passed, including 22/22 new quiz-family assertions; all 116 concurrency tests passed. The restore drill verified data fingerprints, schema, function bodies, RLS policies, owners and grants, including the new policy behavior.
- `npm test` — 62 passed, 0 failed. `npm run typecheck` and `npm run build` passed.
- The pinned synthetic migration applier verified prior markers and applied/verified v6.65 on the synthetic development project `venture-synthetic-dev` (`rqkdjrgeiykuftpykakq`).
- `npm run preview:quiz-revision-browser` — passed policy load and save retry, immutable edition publish/retry/history checks, student visibility, one family start, resumable existing attempt and disabled new edition at the family cap. Its exact disposable course, quiz editions, policy and attempt rows were removed; a follow-up read found zero matching test courses.
- The browser suite also retained its existing completion-policy journey and scoped mobile axe checks. This is feature-specific browser evidence, not a full site-wide accessibility or device audit.
- No production database, paid infrastructure, email delivery or live learner data was used.

## Remaining scope

This checkpoint does not close the wider product or launch-readiness goal. Hosted password recovery still needs an authorized synthetic mailbox and callback configuration. Organisation approval and identity verification, retention/deletion, independent security and load review, backup/incident exercises, monitoring, privacy/legal work, and broader route/device/accessibility coverage remain open.
