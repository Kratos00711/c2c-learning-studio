# Lesson revision design — work in progress

This is an implementation design, not a completed checkpoint. It applies only to the synthetic development project until separately reviewed.

## Required behavior

- Existing published `course_lessons` rows remain immutable and represent version 1. Their existing identifiers, old commands and self-marked progress remain available for compatibility.
- A course author may save a draft based on the current published version. Draft writes use an expected draft revision; stale writes must fail rather than overwrite another edit. A draft is private to authorised course authors and is never returned to learners.
- Publishing takes the expected draft revision and expected published version, acquires the same per-lesson coordination lock used by completion, rechecks author/course/organisation eligibility, and appends a new immutable published version. Repeated publication requests use a unique request ID and may return the original result without publishing twice.
- The current learner view reads the latest published version only. It carries the version number to the completion command. A stale tab cannot mark a newer version complete. Existing version-1 marks remain intact; a newer version starts without a self-marked completion until the student marks that version. No version mark is a formal completion award.
- The previous learner API remains a version-1 compatibility view and its old completion command retains its original meaning. New version-aware APIs and screens must not silently mix legacy progress with a newer version.
- Every command uses server-verified identity, database role checks, tenant/course joins, bounded input and appropriate audit events. Gateway roles get function execution only; published content and audit rows cannot be updated or deleted through the application role.
- The organisation suspension and author/enrollment revocation lock ordering must be preserved. Races between save, publish, completion and revocation require deterministic multi-session tests, not timing assumptions.

## Delivery gates

1. Add additive private tables, least-privilege roles, commands and local PostgreSQL tests; do not expose an incomplete publishing control.
2. Prove version selection, author and tenant isolation, draft conflicts, idempotency, revocation and concurrent publication/completion in disposable Docker.
3. Add version-aware gateway routes and integrate both Studio and student views, including a clear version label and explicit conflict/uncertain-write handling.
4. Apply only to the pinned synthetic project; execute real hosted HTTP and browser workflows with dedicated disposable fixtures, audit cleanup and retain evidence.
5. Keep legacy compatibility, existing tests and uncommitted work intact. Formal course-completion rules, production rollout and security review remain separate requirements.

## Current implementation checkpoint (unfinished)

- Two additive migrations and local pgTAP tests implement author drafts, immutable publications and per-version learner progress. The pinned synthetic migration runner applied and verified them on `venture-synthetic-dev`; see `evidence/supabase-lesson-revisions-migration.log` (exit 0). No production database was used.
- The disposable Docker run recorded 259 pgTAP assertions in `evidence/postgresql-lesson-revision-student-initial.tap` (exit 0). Seven author and learner race tests passed in `evidence/postgresql-lesson-revision-concurrency-current.tap` (exit 0).
- Gateway command definitions and validation include MFA for author commands, write budgets and conflict/uncertain-outcome handling. A feature switch gates both the new gateway operations and the integrated Studio and student views. Its value must be `true` at both build and runtime after revision publication, because the legacy API intentionally shows version 1. `npm test` (28 tests) and `npx tsc --noEmit` passed locally.
- See `docs/checkpoints/CHECKPOINT_v6_1.md` for the expanded browser, accessibility, fault-injection, hosted-regression and cleanup results. This is not a release-readiness claim.
