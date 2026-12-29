# v6.2 — published lesson history (synthetic development)

This incremental checkpoint builds on `CHECKPOINT_v6_1.md`; it is not a product-completion or production-release claim.

## Changes

- Assigned, MFA-authenticated course authors can load and expand a lesson's published versions, including original content. History excludes unpublished drafts and returns at most the 100 newest versions. Authors must still have current organisation membership and course assignment; the database rechecks those permissions while holding lifecycle locks.
- The revision-aware gateway and history UI remain behind the same feature setting described in `docs/development/SYNTHETIC_PREVIEW.md`. The synthetic database migration is additive and server-only. The student Today view can navigate directly to an unfinished lesson.
- A dedicated multi-session test covers a history read racing with author revocation. The browser test covers draft privacy, version history, foreign-tenant denial, stale progress, same-request retry after a deliberately simulated lost response, the direct lesson link and a scoped axe scan.

## Executed evidence

- Fresh disposable PostgreSQL Docker run: 274 pgTAP assertions passed (`evidence/postgresql-lesson-history-race-base.tap`). All 18 database, admin and revision concurrency tests passed (`evidence/postgresql-lesson-history-race-final.tap`).
- Synthetic migration applied and marker verified (`evidence/supabase-lesson-history-migration-rerun.log`). The first migration attempt failed with `42501` and rolled back; the function comment was moved to the function-owning role before rerun (`evidence/supabase-lesson-history-migration.log`).
- Feature-enabled build passed (`evidence/lesson-history-build.log`); TypeScript and 28 Node tests passed (`evidence/lesson-history-node.tap`).
- The complete hosted synthetic regression passed 182 checks, including four author revision MFA denials (`evidence/supabase-lesson-history-regression.log`).
- The full synthetic browser workflow and scoped history accessibility scan passed (`evidence/supabase-lesson-history-a11y-browser-final.log`). Earlier browser attempts recorded a sign-in timeout, a temporary service-unavailable response, and a later course-list timeout; each failed run is retained in `evidence/`. The final rerun passed; the underlying cause of those intermittent failures has not been established.
- Independent post-run fixture audit found zero disposable workflow users, browser lessons, revision lessons, quizzes, labs or organisations (`evidence/supabase-lesson-history-fixture-audit.log`). The designated preview and smoke accounts remain intentional synthetic fixtures. The preview served HTTP 200 at `http://localhost:3000/studio` after the build.

## Remaining work

The full objective remains open: quiz and lab content revisions, paginated histories and other large lists, formal course completion, broader student/studio/admin workflows, launch operations and independent security review still need work. Code execution is disabled until an isolation, abuse-control and cost design is implemented and verified. No production database or paid infrastructure was used.
