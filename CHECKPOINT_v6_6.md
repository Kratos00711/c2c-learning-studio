# v6.6 — structured lab cases

This incremental synthetic-development checkpoint builds on `CHECKPOINT_v6_5.md`. The full product and launch-readiness objective remain open.

## Behavior

- Authors assigned to a course can publish up to 20 labelled input/expected-output cases with a lab and starter. Each case can be a student-visible sample or private to assigned staff. Each input and expected output is limited to 4,096 UTF-8 bytes, with 32,768 bytes combined across cases. Published cases are immutable; editing/versioning is not yet available.
- The lab, starter and cases commit atomically under the existing author lifecycle locks. Staff inspection requires MFA and current course assignment. Enrolled learners can explicitly load samples; private cases and their positions are absent from the learner response. Learner RLS independently excludes private rows, and the gateway cannot assume the learner owner role.
- Cases are stored as data. They are not evaluated, scored or executed. Existing plain labs and saved work remain compatible. The Run button remains disabled.

## Executed evidence

- Fresh disposable Docker run passed 335 pgTAP assertions (`evidence/postgresql-lab-cases-security.tap`) and 22 concurrency tests (`evidence/postgresql-lab-cases-security-concurrency.tap`), including tenant, enrollment, private-case RLS, UTF-8 boundaries and publication versus author revocation.
- The additive migration was applied and marker verified on the pinned synthetic project (`evidence/supabase-lab-cases-migration.log`). Feature-enabled build, TypeScript and 29 Node tests passed (`evidence/lab-cases-build.log`, `evidence/lab-cases-node.tap`).
- Synthetic browser workflow passed (`evidence/supabase-lab-cases-browser-security.log`): staff published and inspected sample/private cases, student received only sample data, cross-tenant sample access returned no data, malformed nested fields were rejected, starter/draft/submission and cleanup worked, and scoped author/sample accessibility scans passed. The starter-read 503 and 401 checks were deliberately simulated.
- Full hosted regression passed 186 checks (`evidence/supabase-lab-cases-regression.log`), including MFA denial of case publication and staff case inspection. The wider student/staff/admin browser regression passed on rerun (`evidence/supabase-lab-cases-general-browser-rerun.log`). An earlier run failed during admin-screen confirmation (`evidence/supabase-lab-cases-general-browser.log`); the cause was not established, and the rerun separately waited for the actual admin response and screen.
- Independent audit reported zero disposable workflow users, browser labs, lessons, quizzes, revision lessons and organisations (`evidence/supabase-lab-cases-fixture-audit-final.log`). Preview and smoke accounts remain intentional synthetic fixtures. The local preview served HTTP 200.

## Remaining

Actual code execution still needs a separately designed and tested isolation, abuse-control and cost model. Quiz/lab revisions and case editing, larger-list pagination, formal course completion, further student/studio/admin workflows and independent security/operational launch gates remain open. Intermittent synthetic browser failures still need investigation if they recur. No production database or paid infrastructure was used.
