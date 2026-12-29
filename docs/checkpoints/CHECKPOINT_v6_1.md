# v6.1 — synthetic lesson revisions (incremental checkpoint)

This checkpoint adds lesson revisions to the ongoing c2c/Figma integration. It is not a launch-readiness or whole-product completion claim. Earlier checkpoints and the v6.0 work in progress remain intact.

## Behavior

- Assigned, MFA-authenticated course authors can load the current lesson, save a shared private draft and explicitly publish an immutable new version. Expected-version checks reject stale drafts. A publication request ID makes retries idempotent; the editor retains the same request while its result is uncertain.
- Enrolled learners see the latest published lesson. Self-marked progress is recorded separately for each version; prior progress remains stored and a stale tab cannot mark a newer version. This is not formal course completion.
- The student Today view can open its shown unfinished lesson directly when the version-aware API is enabled. If the lesson becomes unavailable, Learn shows a clear fallback instead of an empty reader.
- The original version-1 APIs remain for compatibility. Revision-aware Studio, `/studio` student, `/access` student and gateway commands are enabled together with `NEXT_PUBLIC_LESSON_REVISIONS=true` at build and runtime. Keep this enabled on applications serving a project containing revisions: a legacy view shows only version 1. See `docs/development/SYNTHETIC_PREVIEW.md`.
- The gateway verifies identity and MFA for author commands, validates fixed fields, applies write limits and handles conflicts. Database functions enforce tenant, course, enrollment and lifecycle checks. Credentials and database access remain server-side.

## Executed evidence

- Fresh disposable Docker suite: 259 pgTAP assertions passed; `evidence/postgresql-lesson-revision-ui-final.tap` and its `.exit` file. The 17 database, admin and revision concurrency tests passed in `evidence/postgresql-lesson-revision-ui-concurrency.tap`.
- Two additive migrations were applied to and verified on the pinned `venture-synthetic-dev` project only: `evidence/supabase-lesson-revisions-migration.log`.
- The feature-enabled Next.js build passed (`evidence/lesson-revisions-build-final.log`); TypeScript and 28 Node tests passed (`evidence/lesson-revisions-node-final.tap`).
- Real synthetic browser workflow passed (`evidence/supabase-lesson-revisions-browser-expanded.log`): private draft, publish, separate version progress, stale-write rejection, cross-tenant draft denial, forged-field rejection and targeted cleanup. It also scanned the revision editor with axe and deliberately replaced a successful publish response with a simulated 503 to verify same-ID retry and a single publication. The simulated response is a fault-injection test, not a real provider outage.
- After adding direct lesson continuation, the feature-enabled build and browser workflow passed again (`evidence/lesson-revisions-continue-build.log`, `evidence/supabase-lesson-revisions-continue-browser.log`). The browser test includes opening the dashboard's actual unfinished lesson and returning to the course list. The subsequent fixture audit found no disposable fixtures (`evidence/supabase-lesson-revisions-continue-audit.log`).
- The existing hosted regression passed 178 checks (`evidence/supabase-lesson-revisions-regression.log`). The independent final fixture audit reported no disposable browser/workflow fixtures (`evidence/supabase-lesson-revisions-fixture-audit-final.log`). The retained preview and smoke accounts are intentional synthetic accounts.

## Remaining

Revision history viewing, revisions for quizzes and labs, pagination, formal completion, complete role/admin operations and the other product, operational and independent security-review gates remain open. Actual code execution remains disabled pending a separately designed and tested isolation and cost model. The feature has not been tested against production and is not authorised for production deployment by this checkpoint.
