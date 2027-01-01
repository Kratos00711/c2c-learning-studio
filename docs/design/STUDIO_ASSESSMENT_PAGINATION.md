# Course Studio assessment catalog pagination

Status: implemented for the synthetic development environment in v6.45.

## User behavior

Course Studio and the completion criteria editor load a selected course's quizzes and labs in separate, stable pages of up to 25 records. A “Load more” button appears only when the database reports another page. Switching course clears both lists and cursors. Creating a new quiz or lab clears that catalog's loaded state so its next reload sees the new record. The completion criteria editor filters unpublished quizzes but keeps the database cursor, displays loaded counts, and preserves checkbox selections as another page is appended.

Quiz entries keep their published state, root quiz ID, and edition. Lab entries keep instructions, root lab ID, and edition. Existing revision editors and starter/test-case inspection continue to receive the same item-level IDs.

## API contract

The server-only workflow commands are `studioQuizCatalogPage` and `studioLabCatalogPage`. Each accepts `{ orgId, courseId, after }`; `after` is `null` on the first request, then the database cursor object returned by the previous page. A quiz cursor has `{ title, quizId }`; a lab cursor has `{ title, labId }`.

Responses contain `quizzes` or `labs` and `nextAfter`. Each page returns at most 25 records. SQL reads up to 26 to decide whether another page exists. The cursor is the title and ID of the last visible record. Comparing `(title, ID)` provides stable ordering when many records share a title, without offset scans or gaps caused by tied titles.

The server validates exact input fields, cursor shape, title size and UUID before it contacts PostgreSQL. Both commands require a verified MFA session. Their SQL functions run with the restricted `venture_author` owner role, confirm active author access, and scope records to the requested organisation, assigned course and author. Only `venture_gateway` can execute the page functions; browser roles and the gateway have no direct catalog table reads. The browser never receives answer keys.

The previous array-returning catalog commands remain for compatibility with older callers. Course Studio's assessment picker uses the new pages.

## Consistency and limits

Keyset pagination orders by `(title, UUID)`. Pages are not a cross-request database snapshot: if an author creates or renames an assessment while paging, a record that sorts before the current cursor appears after restarting the list. Reload the catalog to see a fresh ordered view. The page size is fixed at 25 and there is no catalog search yet.

This migration is additive and intended for the synthetic development database. It must not be applied to production as part of this checkpoint.

## Verification

`tests/031_studio_assessment_pages.sql` builds 27 quizzes and 27 labs with identical titles, then checks bounded first pages, continuation, deterministic tie handling, no omissions or duplicates, original edition metadata, malformed cursors, tenant isolation, author authorization, execute grants and absence of direct gateway table access. `run_tests.sh` applies the migration after the existing student notification tests.

See [checkpoint v6.45](../checkpoints/CHECKPOINT_v6_45.md) for the commands and results actually observed for this implementation.
