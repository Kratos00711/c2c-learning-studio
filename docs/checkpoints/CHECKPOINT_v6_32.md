# v6.32 — learner private completion records

Builds on [v6.31](CHECKPOINT_v6_31.md). Student Learn now evaluates exact versioned completion criteria against released quiz/lab evidence, issues an immutable private record when all requirements pass, and shows private history with current re-evaluation. A later approved downward lab correction can make the original requirements no longer satisfied without rewriting the original issue evidence. This is a private learning record, not a public credential or proof that code executed.

## Rules, issuance and validity

New issuance uses the latest published policy for every active enrollment. The learner supplies only the expected policy version; concurrent policy changes conflict. An existing record retains its original policy and evidence. An exact retry for an already-issued older version returns the original record and its live satisfaction, labeled as older rules. A learner cannot create a previously unissued record under superseded rules.

All required relational rows are evaluated; the 100-item catalog display limits are not used for eligibility. Exact immutable assessment IDs are required. Released newer editions do not substitute for a pinned original edition. A quiz's internal 0/1 score is compared as 0%/100% only after its explicit release. Unreleased quiz/lab scores and grading evidence stay null. Lesson self-marking does not contribute an award. Lab evaluation uses the latest approved correction with the same timestamp/ID ordering as the existing grade views; pending and rejected corrections do not change released satisfaction.

One tenant/course/learner/policy business key identifies an immutable issue. It stores the original policy, course title, issue ID/time and released scores/evidence IDs/effective timestamps. The first issue transaction inserts one audit event. Repeated requests return the same record, including after corrections or newer policies. An audit failure aborts the issue. `gradedAt` means quiz release or lab release/latest approval time, not runtime execution or grading-start time.

Responses separate immutable `record`, fresh `evaluation` and `isCurrentPolicy`. Current satisfaction is an observation at `evaluation.checkedAt`; it is rechecked on explicit reads and is not a durable revoke/reinstate ledger. Revoked/expired identity, organisation or enrollment denies reads and issuance while retaining stored history. Private staff overview screens and public verification are not introduced.

## Student screen and request recovery

The existing criteria view offers an explicit completion check. It shows each requirement, minimum and released result, missing/unreleased/unavailable state and evidence IDs. A record action is enabled only after a successful satisfied check; the server rechecks everything during issuance.

An unknown write response preserves the exact policy version and offers Retry same completion request. Parent state combines practice drafts and completion uncertainty in the existing account/workspace guard. Pending issuance blocks course/lesson navigation, leaving Learn, criteria reload and unconfirmed sign-out/workspace changes. A confirmed status check can resolve the pending operation without issuing another record. Definitive permission denial clears protected current/historical records. Policy conflicts require reloading published criteria. Private history pages 20 issue summaries and supports inspection of both original issue evidence and current satisfaction of those same original rules; superseded rules are explicitly labeled.

## Database/API and consistency

Migration: `supabase/migrations/20261228210000_synthetic_private_completion.sql`.

- `course_completion_records`: immutable snapshots, FK-bound to the exact tenant/course/enrollment/policy version; unique record and natural business keys.
- `completion_issue_events`: one actor-bound audit event per issue, transactionally coupled to the record.
- Dedicated `venture_completion` is non-login, NOINHERIT and NOBYPASSRLS, with narrow evidence-column reads and issue/audit inserts. It cannot read answer keys, selected quiz options or learner source, and cannot update/delete records. New tables force RLS. Gateway/browser direct table access and internal-helper execution remain denied.
- `completionStatus`: `{orgId,courseId,expectedVersion}` → `{record,evaluation,isCurrentPolicy}`; changed policy → HTTP 409.
- `issueCompletion`: the same fields → the same result shape; unsatisfied requirements → HTTP 409. Identity, scores, evidence, record IDs and issue time are computed server-side. Issuance uses the existing submit budget; reads use the read budget.
- `completionRecord`: `{orgId,courseId,policyVersion}` → that authenticated learner's record plus re-evaluation, or null.
- `completionRecordHistory`: `{orgId,courseId,beforeVersion:null|positive integer}` → `{records,nextBeforeVersion}`, with an exclusive version cursor.

Lock order: organisation → learner identity → enrollment → course policy advisory lock shared with publication → sorted quiz publication/attempt locks and release advisory locks → sorted lab/person submission locks → sorted submission review/correction locks. Live permission and expiry are rechecked after waits and after gathering evidence. Different learners in the same course currently serialize at the course lock; load measurement is still required before rollout. Existing content, grading, correction and lesson APIs retain their contracts.

See [Completion design](../../COURSE_COMPLETION_DESIGN.md) for assignment semantics, invariants and remaining extensions.

## Executed verification

- [Local SQL, concurrency and restore](../../evidence/v632-private-completion-local.log): 685 SQL assertions and 53 concurrency tests passed. The 51 new assertions cover missing/unreleased results, exact editions, immutable retries, other learner/tenant denial, corrections, newer policies, history pagination across gaps, narrow grants, revocation and audit rollback. Eight new races cover duplicate issue, concurrent policy publication, quiz/lab release commit, approved downward correction, enrollment/organisation revocation and eligibility expiry while waiting. Nonempty issue/evidence/audit data survived logical restore and restricted learner re-evaluation. Dedicated Compose resources were removed.
- [Node tests](../../evidence/v632-private-completion-node.log): 39 passed. [Build](../../evidence/v632-private-completion-build.log), [typecheck](../../evidence/v632-private-completion-typecheck.log) and [pinned synthetic migration](../../evidence/v632-private-completion-migrations.log): passed.
- [Real synthetic browser](../../evidence/v632-private-completion-browser.log): passed. Existing release/retry and 21-row review pagination worked. Real private issuance with a deliberately hidden successful response created one record/audit; exact retry and navigation/course/workspace/sign-out guards passed. Real pending/approved correction reads changed current satisfaction while preserving the original record. Policy replacement, separate issue, old-rule inspection, history and mobile/accessibility checks passed. A deliberately simulated 403 cleared protected records. Exact disposable fixture cleanup and session sign-out completed.
- [Existing portal browser](../../evidence/v632-private-completion-portal-browser.log): passed, including real student/staff/admin access and existing explicitly simulated dashboard/navigation/review cases, mobile and scoped accessibility checks.
- [Full hosted regression](../../evidence/v632-private-completion-hosted.log): passed with 272 logged checks. New checks cover unreleased-score privacy through evaluation, exact policy conflicts, issue/retry, safe evidence projection, staff/tenant/forged-identity denial, private history, pending versus approved correction validity, unchanged old evidence, separate newer-policy issuance and revoked-enrollment denial. Existing synthetic sessions, MFA factors and workflow fixtures were cleaned up.
- [Final read-only audit](../../evidence/v632-private-completion-audit.log): passed. No disposable workflow/browser fixtures, completion records or policy fixtures remain. All four private-record functions have the expected venture_completion owner, SECURITY DEFINER setting, fixed search path and gateway-only SQL execution. The owner is non-login/non-superuser/NOBYPASSRLS and cannot read selected options, answer keys or learner source, or update issue records. Intentional preview/smoke accounts remain. Every final verification process exited with code 0.

No production operation, paid resource, deployment, public credential or runtime execution was introduced. Cohorts/schedules, enrollment-specific assignment, manual durable revocation, staff completion overviews, broader operations and independent launch/security/legal gates remain open. This checkpoint does not complete the overall goal or establish production readiness.
