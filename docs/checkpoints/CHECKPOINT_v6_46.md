# Checkpoint v6.46 — Paginated completion criteria selectors

Builds on [v6.45](CHECKPOINT_v6_45.md). The completion criteria editor now uses the same paginated Course Studio quiz and lab catalogs, so a course with more than 100 assessments does not silently lose options from its completion rules.

## Implemented

- Loads the first 25 quizzes and labs, then offers separate continuation buttons when more records exist.
- Filters unpublished quiz editions while keeping the database's raw-page cursor, so an unpublished page does not stop traversal early.
- Appends later choices without clearing selected checkboxes or changing the form's existing criteria.
- Keeps already published policy IDs visible when those records are outside the pages currently loaded, including historical assessment editions.
- Shows the count of published quizzes/labs loaded and whether more results are available.
- Preserves the existing policy version checks, confirmation, retry, and immutable publication behavior.

No database migration or change to grading/completion semantics was needed; v6.46 consumes the restricted server endpoints introduced in v6.45.

## Main files

- `app/completion-policy.tsx` — cursor state, accumulated available choices and preserved selections.
- `scripts/test-preview-browser.ts` — simulated multi-page quiz/lab selector interaction, including a checked item retained across page load.
- `docs/design/STUDIO_ASSESSMENT_PAGINATION.md` — shared catalog behavior and consistency notes.

## Verification performed

- `npm test`: **44 passed**.
- `npm run typecheck`: passed.
- `NEXT_PUBLIC_LESSON_REVISIONS=true npm run build`: passed.
- `NEXT_PUBLIC_LESSON_REVISIONS=true npm run preview:browser`: exited 0. Course Studio and completion criteria selectors each loaded two pages, retained the checked quiz while appending page two, and removed continuation controls at the end. Pagination responses in this browser portion were simulated; database cursor behavior and authenticated endpoint validation were verified against the synthetic project in v6.45.
- `NEXT_PUBLIC_LESSON_REVISIONS=true npm run preview:completion-browser`: exited 0 against the synthetic project. The real completion workflow, release/retry, policy publication, record issuance, corrections, mobile accessibility and exact fixture cleanup passed through the updated editor.

No production database, paid infrastructure, or deployment was used.

## Remaining limits

There is no assessment search or snapshot across multiple page requests. Other legacy lists still need a separate limit and pagination audit.
