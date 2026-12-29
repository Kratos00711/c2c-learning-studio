# v6.29 — read-only historical quiz and lab inspection

Builds on [v6.28](CHECKPOINT_v6_28.md). Course Studio authors can inspect the full published content of any quiz/lab edition listed in its paginated history. Quiz inspection includes the original prompt, ordered choices and correct choice. Lab inspection includes instructions, language, exact starter source and sample/private cases. The preview is read-only and separate from the current shared draft. No content is restored or published automatically; code remains unexecuted.

## Contract and isolation

`POST /api/workflow/quizRevisionEdition` takes exactly `{ orgId, quizId, version }`; `labRevisionEdition` takes `{ orgId, labId, version }`. IDs identify the canonical family root and version is a positive integer. The response is `{ result: { quizId | labId, version, content } }`, or result:null when that edition is unavailable. An unpublished draft is never returned as a published edition. Version 1 reads the original immutable object; later versions resolve through the tenant/root/version publication record.

Both commands require a verified session, staff MFA, the read budget and current active eligible author membership/course assignment. Existing lifecycle/root locks are reused, including rechecked permissions after waiting. Learners, other tenants and revoked authors are denied. The new SECURITY DEFINER functions are owned by existing venture_author with fixed search paths and qualified relations; execution is revoked for public/anon/authenticated/worker and granted to the gateway. No table grants, roles, schema exposure or write commands are added.

Migration: `supabase/migrations/20261228150000_synthetic_edition_inspection.sql`. Older clients and publication/draft/learner APIs retain their contracts. Install the additive migration before enabling this UI. Historical reads do not alter draft counters, content, publication records, submissions or grades. Audit/read-budget activity is separate from content mutation.

## Screen behavior

Each history row now offers Inspect quiz/lab edition N. The preview shows an explicit published edition number and a read-only/draft-unchanged description. Quiz correct answers and lab private cases remain inside the assigned-author view. Preview text is rendered as escaped React text, including code/case data; it is never interpreted or run. Long source/output uses scrollable, keyboard-focusable preformatted blocks.

Opening a different preview clears the preceding content before the request. Temporary failures leave the draft untouched and remove stale preview content; the user can explicitly request that edition again. Missing editions give an unavailable/reload-history message. HTTP 401/403 clear protected preview and editor state. Closing/reloading a preview does not apply it to a draft. Existing dirty/unconfirmed write guards and same-request publication retries remain intact.

## Executed verification

- [Local SQL/concurrency/restore](../../evidence/v629-edition-inspection-local.log): 557 PostgreSQL assertions, all 35 concurrency tests and logical restore checks passed; dedicated Compose resources removed. New inspection assertions cover original/new answer mapping and private cases; unavailable/unpublished versions; invalid versions; canonical roots; tenant/learner denial; revocation; and unchanged draft/publication state.
- [Build](../../evidence/v629-edition-inspection-build.log), [synthetic migration](../../evidence/v629-edition-inspection-migrations.log) and [Node tests](../../evidence/v629-edition-inspection-node.tap): passed (36 Node tests). Migration was applied only on the pinned synthetic project.
- [Typecheck](../../evidence/v629-edition-inspection-typecheck.log): passed.
- [Quiz browser](../../evidence/v629-quiz-inspection-browser.log) and [lab browser](../../evidence/v629-lab-inspection-browser.log): passed against the real synthetic backend, including original/new edition content, preserved local drafts, mobile layout and accessibility checks. Temporary 503 and permission-denied 403 responses were deliberately simulated to verify failure handling; normal authentication, authoring and inspection used the hosted backend.
- [Hosted HTTP regression](../../evidence/v629-edition-inspection-hosted.log): passed, with 231 logged checks, including role/tenant denial, original/new content, unavailable editions and invalid versions. Test sessions and disposable MFA factors were cleaned up.
- [Final fixture and permission audit](../../evidence/v629-edition-inspection-audit.log): passed, with no disposable workflow/browser fixtures remaining. Both inspection functions have the expected venture_author owner, SECURITY DEFINER setting and fixed search path; gateway execution is allowed and anon/authenticated execution denied. Intentional preview/smoke accounts remain. Every verification process exited with code 0.

No production access, paid resource, deployment, automatic content restoration, code execution or file storage was introduced. Other goal work—including schedules/cohorts/rubrics/completion, user/admin operations, scale testing and independent launch/security/legal gates—remains open. This checkpoint does not establish production readiness.
