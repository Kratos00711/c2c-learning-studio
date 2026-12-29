# Checkpoint v6.34 — student course navigation at scale

Builds on [v6.33](CHECKPOINT_v6_33.md). Student Learn now loads enrolled courses in 25-item pages and searches course titles/IDs on the server. Students can reach enrolled courses beyond the old first-100 list. Figma colors, layout, self-marked progress labels, existing course/lesson actions and the migration-gated legacy path remain preserved.

## Behavior and boundaries

- `courseProgressPageV2` accepts exactly `{orgId, after: UUID | null, query: string}`; the server supplies the authenticated subject. Search is literal, case-insensitive substring matching (including `%` and `_`), trimmed and limited to 120 characters.

- Stable course-UUID keyset ordering returns `{courses, nextAfter}`. Each course includes its title and existing visible revision-aware lesson/progress counts. A 26th candidate determines the next cursor; at most 25 are returned.

- Search applies explicitly, starts a fresh page and remains applied while loading more or returning from lessons. Editing an unsubmitted search cannot change a continuation request. Empty results retain the search form.

- A failed continuation keeps loaded courses and the same cursor for retry. Protected rows are cleared on 401/403. Duplicate clicks and stale responses are guarded; duplicate returned IDs are not appended twice.

- Course/lesson navigation and refreshed self-marked progress work for a course beyond position 100. Self-marked progress remains separate from formal private completion.

- The dashboard/legacy course APIs still return at most 100 courses; course lesson outlines still return at most 100 lessons. This checkpoint addresses the modern Learn course catalog only. Pages are not a cross-request database snapshot; concurrent course/enrollment changes can alter later pages. Load and query-plan validation at production scale remain open.

## Database and security

The additive migration [20261229010000](../../supabase/migrations/20261229010000_synthetic_student_course_pages.sql) adds one parameterized read function owned by the existing non-login `venture_lab_student` role. It uses `SECURITY DEFINER` with the fixed `pg_catalog,pg_temp` search path. Only the restricted gateway can execute it; anon/authenticated direct SQL access stays denied. No new table grants or browser database credentials are introduced.

It checks the current subject, active eligible identity, active organisation and active enrollment. Organisation/person SHARE locks and bounded enrollment row locks coordinate with lifecycle changes; eligibility is rechecked after waits. Revoked enrollments are omitted; identity/organisation revocation or eligibility expiry deny the read. Existing tenant-scoped lesson projections are reused rather than exposing raw tables.

Only the pinned synthetic Supabase project received the additive migration. Disposable local Docker resources were used for SQL, races and restore. No production changes, deployment, paid resources or untrusted code execution were authorized or performed.

## Running the modern checks

`NEXT_PUBLIC_LESSON_REVISIONS=true` must be present for **both build and test/start**. Next embeds public flags into the client build. Set it in the invoking PowerShell process before building; do not rebuild `.next` while a test server is using it:

```powershell

$env:NEXT_PUBLIC_LESSON_REVISIONS = 'true'

npm run build

npm run preview:course-pages-browser

npm run preview:browser

npm run smoke:synthetic -- --password --totp --workflow

```

Ignored local credential files are required. The full workflow now fails early if this flag is missing, rather than running with modern commands disabled. Apply the synthetic migration before enabling the feature. Keep credentials out of source, public logs and chat.

## Executed verification

- [Local SQL/concurrency/restore](../../evidence/v634-student-course-pages-local.log): 746 PostgreSQL assertions and 63 concurrency tests passed. New coverage includes 119 active course records over five pages, duplicate titles, literal wildcard characters, title/ID search, inactive/peer/unenrolled exclusions, legacy compatibility, role denial and four lifecycle races. A restricted new-page read also passed after a disposable local logical restore. Local Compose resources were removed.

- [Node tests](../../evidence/v634-student-course-pages-node.log): 39 passed. [Enabled build](../../evidence/v634-student-course-pages-build.log), [typecheck](../../evidence/v634-student-course-pages-typecheck.log) and [synthetic migration](../../evidence/v634-student-course-pages-migrations.log): passed.

- [Real synthetic catalog browser](../../evidence/v634-student-course-pages-browser.log): passed with 126 enrolled courses through the final page, title/UUID search, empty-result recovery, the late-course lesson and refreshed self-marked progress, mobile width and scoped accessibility checks. Deliberate 503/403 responses checked retry/cursor preservation and protected-row clearing; normal operations used the real synthetic backend. Disposable organisation/course/lesson/progress/enrollment fixtures and the browser session were cleaned up.

- [Existing portal browser](../../evidence/v634-student-course-pages-portal.log): passed, including the adapted simulated duplicate-title catalog/search case, actual login/MFA/workspace access and scoped accessibility checks. Simulated data/fault scenarios remain explicitly labeled in its log.
- [Real staff/completion browser regression](../../evidence/v634-student-course-pages-staff-regression.log): passed, including score release and lost-response retry, private issuance/correction validity, original immutable evidence, a 31-learner staff roster, mobile/accessibility and exact fixture cleanup.
- [Full hosted regression](../../evidence/v634-student-course-pages-hosted.log): 292 logged checks passed with the revision flag enabled. This includes all five lesson-revision MFA denials, the existing student/staff/admin workflows and the new catalog search/legacy compatibility/tenant/forged-field/cursor checks. Sessions and the disposable TOTP factor were removed.
- [Final read-only audit](../../evidence/v634-student-course-pages-audit.log): passed after all fixture-owning processes terminated. No disposable workflow users, smoke factors, browser courses/lessons/labs, policy/release/record fixtures or catalog rows remain. The intentional preview and smoke Auth accounts remain. The new function's owner, fixed search path and gateway-only execute permissions are asserted. Existing no-answer/no-source/no-role-assumption restrictions were inspected in the read-only output. All ten final verification commands exited 0; earlier failed attempts remain separately recorded below.

Earlier failed attempts are retained: the first [browser preflight](../../evidence/v634-student-course-pages-browser-first-attempt.log) stopped before fixture creation because its feature flag was absent. An intermediate [sign-in attempt](../../evidence/v634-student-course-pages-browser-signin-attempt.log) failed with its fixtures removed; its exact provider/UI cause was not captured, so it is not attributed to the flag. The first [hosted regression](../../evidence/v634-student-course-pages-hosted-first-attempt.log) reached the new endpoint checks but failed because revision commands were disabled in its build. The enabled build and matching test configuration fix that verified configuration mismatch; bounded retry is restricted to transient sign-in 503 responses. A second [hosted attempt](../../evidence/v634-student-course-pages-hosted-second-attempt.log) failed after the lab tenant-denial step without a usable error classification; its cause is unconfirmed. Safe static-step/error classifications were added before the standalone rerun, without logging request bodies, credentials or raw exception messages.

The [synthetic verification/recovery runbook](../operations/SYNTHETIC_DEVELOPMENT_RUNBOOK.md) documents tool scope, build-flag consistency, sequential shared-account browser tests, guarded fixture cleanup and local restore limitations. It does not claim production recovery readiness.

## Wider goal

The overall goal remains active and unfinished. Cohorts/schedules/deadlines, structured rubrics, account/support/notification flows, broader operator controls, remaining large-list pagination and independent launch/security/legal gates remain open. Safe executable labs require a separate isolation, abuse and cost gate; Run remains disabled.
