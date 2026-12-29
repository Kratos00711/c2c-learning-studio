# v6.25 — paged staff lab review queue

Builds on [v6.24](CHECKPOINT_v6_24.md). The Studio review screen now loads submissions in pages of 20 instead of stopping at the first 100. Existing review, release and correction actions remain available. The legacy `reviewQueue` command retains its original response and limit for compatibility.

## API and database contract

`POST /api/workflow/reviewPage` accepts exactly `{ orgId, courseId, after }`; `after` is null for the first page or the previous response's UUID cursor. Subject identity comes from the verified server session, never the request body. Staff MFA is required before this read command executes. The database rechecks an active eligible person, active organisation/membership, and course-specific `can_grade` on every call.

Response: `{ result: { submissions: Review[], nextAfter: string | null } }`. Each review contains submission ID, lab title, student ID, source content, submitted timestamp, score/feedback and release status. Only eligible active students with active course enrollments are included, and reviewers cannot see their own work in the queue. Private cases and answer keys are absent. A separate request to an existing review/release/correction command is still required for mutations.

Ordering is `(submitted_at, submission_id)` ascending, with a matching tenant/course index. A look-ahead row establishes whether another page exists. The cursor is the last displayed submission ID; the database resolves its full timestamp within the same tenant and course, preserving PostgreSQL microsecond precision. A cursor from another scope or an unknown submission fails with HTTP 400. HTTP 401/403/429/503 retain existing auth, permission, rate-limit and unavailable meanings. Reads use the existing read budget; the browser never automatically retries.

Migration: `supabase/migrations/20261228090000_synthetic_review_queue_pages.sql`. The function is owned by the existing `venture_lab_reviewer`, uses a fixed search path and explicit table/schema names, and grants execution only to `venture_gateway` among application callers. No direct browser table access is added. The pinned synthetic migration runner checks the function marker before skipping an applied migration. The new index/function are additive; returning an older UI to the preserved legacy command remains possible. Do not remove the new function while this UI is deployed.

## Browser behavior

Load submissions resets to the first page, with the existing dirty-form confirmation. Load more appends and deduplicates rows without remounting existing review forms, preserving typed score, feedback, correction and rejection inputs. Temporary failures leave both inputs and cursor intact for an explicit retry. HTTP 401/403 clear the stale queue and its action state. Course changes reset the cursor. The existing busy guard prevents overlapping page/actions. Search and status filters explicitly apply to loaded records; this is not a server-wide filtered search or a total-count display.

## Executed evidence

- [Final Docker SQL and restore run](evidence/v625-review-pages-docker-final.log): 442 PostgreSQL assertions passed, including 18 new pagination/permission assertions, and the local backup/restore checks passed. The new fixtures use equal microsecond timestamps and identical course/lab IDs in different tenants. They cover continuation past 100, end-of-list, foreign-tenant cursor denial, inactive/expired access and rechecked revocation. Disposable Docker resources were removed.
- [Concurrency](evidence/v625-concurrency.tap): all 25 existing concurrency tests passed against a fresh fully migrated local cluster. [Cleanup](evidence/v625-concurrency-cleanup.log).
- [Node tests](evidence/v625-review-node-final.tap): 32 passed, including retention of HTTP status for permission-aware read recovery.
- [Final build](evidence/v625-review-final-build.log) and [final typecheck](evidence/v625-review-typecheck-final.log): passed. An earlier typecheck exposed a TypeScript inference issue in the new hosted verifier; it was fixed before these final checks.
- [Hosted migrations](evidence/v625-review-migrations.log): verified/applied only against the pinned `venture-synthetic-dev` project.
- [Hosted paged read](evidence/v625-review-hosted-pages-rerun.log): restricted gateway read all 121 submissions over 7 pages with no gaps/duplicates; cross-organisation and revoked-grading continuations denied. Fixture data and temporary test-only role membership were rolled back. The first attempt correctly failed because the owner could not SET ROLE; the rerun grants SET only inside its rolled-back transaction.
- [Final browser suite](evidence/v625-review-browser-final.log): passed, including mobile accessibility, same-cursor retry, retained inputs, deduplication, last-page handling and stale queue clearing after denied access. Pagination/failure responses in this browser scenario are simulated; real synthetic student/staff/admin authentication and the wider existing browser checks also ran.
- [Real lab browser workflow](evidence/v625-review-real-lab-browser.log): passed. A separate synthetic learner submits source and a quiz, reloads the receipt, and receives only released feedback; staff use the new queue to review/release work, propose a correction and explicitly retry the same correction after its committed response is replaced with a simulated 503. The original grade remains visible until approval. Disposable browser fixtures were cleaned up. Source execution remains disabled throughout.
- [Full hosted regression](evidence/v625-review-full-hosted.log), [exit status](evidence/v625-review-full-hosted.exit): passed, including the new HTTP paged read, malformed cursor and cross-tenant checks, plus the existing lifecycle races and correction decisions.
- [Final synthetic fixture/permission audit](evidence/v625-review-final-audit.log): no disposable workflow users, smoke MFA factors, paired tenants, browser course/lesson/quiz/lab/organisation fixtures or pagination verifier courses remained. The intentional preview and smoke login accounts remain. New function execution is denied for anon/authenticated and allowed for the gateway; direct gateway submission-table reads and owner SET ROLE gateway remain denied. Local Compose project inventory was empty after cleanup.

## Limits and remaining work

No snapshot is held across separate HTTP pages. New submissions or eligibility changes can alter what later requests return; refresh starts again from the first page. This checkpoint does not implement server-wide review search, total counts, large-data performance guarantees, quiz/lab content revisions, cohorts, formal completion, code execution or production readiness. Other lists can still have their existing limits. Code execution remains disabled. No production changes, paid services or deployment were used.

References checked for this increment: [Supabase changelog](https://supabase.com/changelog.md), [PostgreSQL ordering with LIMIT](https://www.postgresql.org/docs/16/queries-limit.html), and the installed Next.js Server/Client Components guide.
