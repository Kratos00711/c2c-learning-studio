# v6.30 — versioned course completion criteria

Builds on [v6.29](CHECKPOINT_v6_29.md). Course Studio authors can publish explicit completion requirements, inspect immutable version history and select exact quiz/lab editions with minimum percentage scores. Enrolled students can view the current requirements inside Learn. This implements criteria authoring and display; it does **not** evaluate results, issue private completion records or award credentials. Lesson progress stays self-marked.

## Implemented behavior

The editor loads a selected course's existing policy and published assessment catalogs. It accepts 1–100 requirements in total, with distinct assessment IDs within each kind and integral thresholds from 1 to 100. A quiz/lab edition is pinned by its immutable ID; publishing newer content does not change old criteria. One-question quiz scores remain binary, so a positive threshold requires a correct answer. Catalogs retain their existing 100-item bounds; previously selected requirements outside those catalog pages remain visible.

Publishing creates the next per-course rules version rather than changing a prior version. The policy snapshots assessment titles, edition numbers and scores. History returns 20 full snapshots per page with an exclusive version cursor. Local edits survive Studio tab changes and participate in the workspace/sign-out/unload guard. Inputs freeze after an uncertain write, and an explicit retry reuses the exact request ID, expected version and normalized criteria. A reload requires confirmation before discarding local or unconfirmed work. Temporary read failures preserve local criteria; permission failures clear protected editor state.

The student requirements view is read-only and explicitly distinguishes requirements from completion awards. Its loading/error/retry and unpublished-policy states are implemented. It exposes no correct answers, private lab cases, author controls or unpublished grading data.

## Database and API

Migration: `supabase/migrations/20261228170000_synthetic_completion_rules.sql`.

- `course_completion_policies`: append-only policy versions with publisher, timestamp, request identity, normalized rules and display snapshot.
- `completion_quiz_requirements` and `completion_lab_requirements`: normalized criteria with composite foreign keys enforcing the same tenant, course, policy version and exact assessment edition.
- `completionPolicy`: `{orgId,courseId}` → current snapshot or null, assigned author only.
- `publishCompletionPolicy`: `{orgId,courseId,expectedVersion,requestId,rules:{quizzes,labs}}` → immutable snapshot. Each requirement is `{assessmentId,minimumScore}`. Stale versions or changed request bindings return HTTP 409.
- `completionPolicyHistory`: `{orgId,courseId,beforeVersion:null|positive integer}` → `{policies,nextBeforeVersion}`.
- `studentCompletionPolicy`: `{orgId,courseId}` → current safe snapshot or null, active eligible enrollment required.

All endpoints use fixed parameterized SQL and verified identity. Author commands require MFA; publication consumes the submit budget and reads consume the read budget. Existing CSRF/request-origin/body limits remain in use. The function owners remain non-login roles with fixed search paths; no browser/gateway table grants are added. New tables have forced RLS. The author owner can select/insert but cannot update/delete published policies. Lifecycle row locks plus permission rechecks coordinate revocation, and a per-course advisory lock coordinates publication/state/history. Request locks bind retries across course/version/actor/payload changes.

Existing course, content, enrollment, submission and grading contracts are preserved. Install the migration before enabling the new screens. The design and remaining issuance/correction/assignment requirements are explained in [Course completion design](../../COURSE_COMPLETION_DESIGN.md).

## Executed verification

- [Local SQL, concurrency and restore](../../evidence/v630-completion-rules-local.log): 597 PostgreSQL assertions and 39 concurrency tests passed, including 40 new policy assertions and four publication/read/revocation races. The logical restore drill verified data fingerprints, schema/functions/policies/owners/grants and denied private-table access. Nonempty completion policies and both assessment-requirement tables survived restore, with a successful restricted-gateway policy read. Dedicated Docker resources were removed.
- [Node tests](../../evidence/v630-completion-rules-node.tap): 39 passed, including normalization, invalid/empty/duplicate criteria and total-size bounds. [Build](../../evidence/v630-completion-rules-build.log), [typecheck](../../evidence/v630-completion-rules-typecheck.log) and [pinned synthetic migration](../../evidence/v630-completion-rules-migrations.log): passed.
- [Real browser](../../evidence/v630-completion-rules-browser.log): author publication/history, immutable thresholds, same-request retry, tab persistence, enrolled-student Learn display and mobile accessibility passed. The lost-response 503 was deliberately injected after a real backend commit. The first run hit the unchanged submit rate limit and failed; the interrupted fixture was [guardedly removed](../../evidence/v630-interrupted-browser-cleanup.log), the test was changed to respect the next budget window, and the complete rerun passed. Initial failure evidence is preserved in `evidence/v630-completion-rules-browser-first-failure.log`.
- [Existing portal browser regression](../../evidence/v630-completion-rules-portal-browser.log): passed, including real student/staff/admin access and sign-out, mobile/accessibility checks, and existing explicitly simulated dashboard, navigation and review failure cases.
- [Full hosted regression](../../evidence/v630-completion-rules-hosted.log): passed, with 240 logged checks, including the existing learning/review/correction flows and new criteria publication, same-request retry, stale/empty input handling, safe student projection, tenant denial and history. Sessions and disposable MFA factors were cleaned up.
- [Final read-only audit](../../evidence/v630-completion-rules-audit.log): passed. No disposable workflow/browser fixtures or policy rows remain. All four policy endpoints have the expected owner, SECURITY DEFINER setting, fixed search path and gateway-only execution; anon/authenticated SQL execution is denied. Intentional preview/smoke accounts remain. All final verification processes exited with code 0; the preserved first browser failure remains recorded separately.

No production access, paid infrastructure, deployment, runtime execution or public credential was introduced. Private record evaluation/issuance, correction-driven validity, enrollment policy assignment, cohorts/scheduling and the wider operations/launch gates remain open. This is an incremental synthetic checkpoint, not product completion or launch approval.
