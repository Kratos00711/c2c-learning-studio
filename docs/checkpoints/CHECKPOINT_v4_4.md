# Venture v4.4 course and quiz workflow

[Checkpoint v4.3](CHECKPOINT_v4_3.md) remains tagged. This slice runs on Free `venture-synthetic-dev`. Release gates remain closed.

- In **Organisation**, sign in with MFA and select your organisation. An active member with `can_author` can create a course. Course creation also assigns its creator to that course. Assigned authors can publish an immutable, single-question quiz. The screen offers two answer choices.
- In **Student**, select the organisation and **Load my quizzes**. An active enrolment exposes the published quiz. **Open quiz** creates one 30-minute attempt per student and quiz. Reopening preserves that attempt and deadline. **Submit answer** returns a receipt. The existing database command grades and audits the submission atomically.
- An operator provisions organisation author permissions, staff assignments and student enrolments. The workflow has no self-enrolment, role assignment UI, answer-key exposure, grade release or production deployment.

The new commands use server-verified Auth subjects, independently committed rate limits, and restricted PostgreSQL function owners. Existing quiz and workspace routes remain available.

## Verification

The hosted run passed 32 HTTP checks using real Supabase Auth and the restricted database login. It verified cross-tenant denial, denial before enrolment, the private grade and one audit event, the same receipt on retry, and fixture cleanup. The 20 gateway tests, 89 native PostgreSQL assertions, and Next.js build also passed.

Run `npm run build` and `npm run smoke:synthetic -- --workflow` to exercise the existing Auth checks and the new workflow with two real synthetic identities. The smoke test provisions a separate disposable student identity, enrols it after proving unauthorised access is denied, and removes the fixture data afterward.

Apply the versioned upgrade to the already provisioned synthetic project with `node --env-file=.env.local --env-file=.env.staging-admin.local --experimental-strip-types scripts/apply-synthetic-workflow.ts`. The script checks the exact synthetic target and the foundation marker before making changes.

[Hosted workflow evidence](../../evidence/supabase-course-workflow.txt) · [PostgreSQL regression results](../../evidence/postgresql-course-workflow-regression.txt)
