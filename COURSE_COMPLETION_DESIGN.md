# Private course completion

## Product meaning and implementation boundary

A completion rule is an organisation-authored, immutable description of required assessment results for a particular course. A completion record will be a private, server-issued evidence snapshot for one learner, course and rules version. Neither is a public credential, proof of identity, accreditation or verification that the learner wrote their own code.

v6.30 introduced rule publication, author history and enrolled-student requirements display; v6.31 added explicit quiz-score release. v6.32 implements learner-scoped evaluation, immutable private issuance, paginated record history and rechecking current satisfaction after approved corrections. Self-marked lessons and a published policy alone never award completion. v6.33 adds scoped assigned-grader completion status, record history and paginated learner insights. Enrollment-specific assignment and public credentials remain separate work.

## Rules implemented in v6.30

- Only an active, eligible organisation author assigned to this course can publish or inspect author history; staff HTTP commands require MFA. The student endpoint requires active eligible identity, active organisation and active enrollment in the exact course.
- Rules contain 1–100 assessment requirements in total. Each names an exact published quiz ID or lab ID and an integral minimum percentage from 1 to 100. Duplicate IDs within a kind are rejected. Both kinds may be combined, or either used alone. An empty rule set is rejected.
- Today's quiz has a single question scored 0/1. A positive percentage threshold therefore requires the correct answer. Future multi-question grading must define the denominator before reusing this contract; a quiz threshold does not itself change grading.
- A lab requirement will use a released grade, including the latest approved correction. Draft reviews and pending/rejected corrections must not satisfy it. Defining rules does not expose those grades, hidden tests or answers.
- Assessment editions are immutable IDs. A later quiz/lab edition does not silently replace an existing requirement. The author must explicitly publish another policy version to choose the new edition.
- Lesson self-marking remains an independent progress tool. It is not an assessment requirement or completion award.
- New policies use consecutive per-course versions, with an expected-current-version check. Conflicting writers receive a conflict rather than replacing another author's criteria. Old versions, selected assessment titles, edition numbers and thresholds remain available in history.
- Publication uses a UUID request ID bound to organisation, course, author, expected version and normalized rules. Retrying that exact request returns the original immutable snapshot, including after a later version has been published. Changing any bound field conflicts. An uncertain response freezes the editor inputs and permits an explicit same-request retry.
- Author publication/state/history use the same course advisory lock. Identity/organisation/membership/course assignment rows are locked and permission is rechecked after waiting. Direct gateway/browser table access is denied; function owners have no UPDATE or DELETE on policies or requirements.
- Normalized relational quiz/lab requirements have composite foreign keys to the same tenant, course, policy version and assessment edition. Display metadata is also snapshotted in JSON. History uses an exclusive integer cursor, 20 versions per page. Existing APIs remain unchanged.
- Student display reads the current published policy in one query. This is an informational requirements view, not a calculation of eligibility or an enrollment contract. Existing policies and enrollment are not automatically migrated or grandfathered.

## Evaluation and private records

The historical architecture forbids exposing quiz scores before release. v6.31 adds the prerequisite explicit release workflow. v6.32 joins that release record before comparing a quiz score. Unreleased quiz/lab requirements return an awaiting-release state with null score/evidence; completion cannot be used to infer a hidden binary score. Existing receipt/attempt APIs remain metadata-only.

The learner workflow implements these invariants:

1. An evaluation request identifies the exact course and expected policy version. Load only that version; reject a changed current version rather than silently applying different criteria. The screen must show the version and every unmet requirement.
2. Reuse immutable quiz submissions and current released lab grades. Compute percentages on the server from authoritative grading data, with no learner-supplied score. Do not reuse 100-row catalog projections to evaluate requirements; evaluate every FK-backed row of the selected policy.
3. Coordinate evaluation/issuance with organisation/identity/enrollment revocation, rule publication and lab grade release/correction approvals. Use a documented lock order and observe actual waits in concurrency tests. Evaluation cannot grant achievement from a draft, pending correction or partially committed grade.
4. Store one immutable issue snapshot per learner/course/policy version, containing requirement IDs, scores, grading evidence IDs and timestamps. Repeated issuance returns the same record. Do not overwrite an older issue snapshot when criteria or grades change.
5. Preserve historical issuance separately from current validity. A later approved downward grade correction can invalidate satisfaction of the recorded requirements. The UI must distinguish previously issued, currently satisfied, superseded rules and revoked access. Add an append-only revocation/reinstatement design if durable status events are required; do not silently continue showing a valid award from stale scores.
6. Every active enrollment uses the current published policy for new issuance. The learner explicitly checks and submits its expected version; a concurrent change conflicts. Existing records keep their original rules and evidence. An exact retry of an existing older record returns that original record with live satisfaction and an older-policy flag; it does not issue a new award under superseded rules. Cohort/enrollment-specific assignment or grandfathering is not implemented.
7. Private read access is restricted to the authenticated enrolled learner. Student endpoints do not accept a learner ID. Separate v6.33 staff endpoints require MFA, active eligible grading authority for the exact course and an active eligible enrolled learner, with live permission checks after lock waits. No public verification URL, PDF certificate, employer sharing or third-party credential provider is enabled.
8. Cover normal success, unmet score, unreleased grade, approved/rejected/pending corrections, missing results, all tenant/role denials, expiry/revocation while waiting, policy changes while evaluating, duplicate issuance, unknown write responses, mobile/a11y and exact disposable-fixture cleanup in local and hosted tests.

## v6.32 contract and consistency

`completionStatus` takes `{orgId,courseId,expectedVersion}` and rejects a changed head. `issueCompletion` accepts the same fields; the unique tenant/course/learner/policy key makes retries idempotent without accepting caller-supplied scores, identity or record IDs. `completionRecord` takes `{orgId,courseId,policyVersion}` and returns only the caller's previously issued record or null. `completionRecordHistory` takes `{orgId,courseId,beforeVersion}` and pages 20 immutable issue summaries using an exclusive version cursor.

The issue snapshot includes the original policy, course title, released assessment scores, evidence IDs and effective timestamps. `gradedAt` in evidence means quiz release time or lab release/latest approved correction time; it is not a claim about when code executed or when automatic grading started. Code remains unexecuted. The response separates the immutable `record` from a fresh `evaluation` and `isCurrentPolicy` flag. `evaluation.checkedAt` identifies an observation snapshot, not continuously updated validity. No durable revoke/reinstate ledger is claimed; current satisfaction is recomputed on explicit reads.

Lock order: organisation → learner identity → enrollment → per-course policy advisory lock (shared with author publication) → sorted quiz publication/attempt locks and quiz release advisory locks → sorted lab/person submission advisory locks → sorted submission review/correction advisory locks. Eligibility is rechecked after waits and again after gathering evidence. All required relational rows are evaluated, independently of 100-item catalog display limits. A pending/rejected correction does not replace released evidence; the latest approved correction uses the same timestamp/ID ordering as existing grade views. New issuance is blocked if any requirement is unmet or unavailable.

The course advisory lock also serializes different learners' evaluations in one course. This is a correctness-first synthetic implementation and requires load measurement before a real rollout; it is not a scalability guarantee. A dedicated non-login/NOBYPASSRLS owner has narrow evidence-column reads, record/audit insert rights and lock-only lifecycle permissions. It cannot read answers, selected options or learner source and cannot update/delete issues. Audit failure rolls back issuance. Default browser/gateway table access remains denied.

The student UI preserves an unknown request's exact policy version, blocks navigation/course changes until it is resolved, and offers an explicit idempotent retry or a confirmed status check. Historical record inspection shows both original issuance evidence and the current satisfaction of those original requirements. A later policy is always labeled separately.

## Remaining extensions

Multiple attempts, family-wide attempt limits, assessment retirement, cohorts, due dates, exemptions, rubric changes, enrollment-specific rule assignment, manually revoked records and public credentials must define their interaction with completion before implementation. A generic certificate checkbox would not address these requirements.

## Recovery and compatibility

The v6.30–v6.32 migrations are additive and synthetic-only. Existing course/enrollment/assessment commands and grading functions are unchanged. Disable the new UI/API callers to stop using rules/records while preserving history; do not drop policy or issue tables to undo a frontend change. The local logical backup/restore harness includes nonempty policies, released grades and private records and verifies restored schema, data, owners, grants and learner re-evaluation. This is not evidence of hosted disaster recovery. Production remains outside the authorized scope.
