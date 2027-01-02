# Quiz family attempt policies

## Purpose

Quiz editions are immutable snapshots. A quiz family is the original quiz and every published edition created from its shared draft. Organisations can leave the existing rule in place or set one total attempt limit that counts starts across the whole family.

## Policy behavior

- The default is one attempt for each published edition. Existing organisations keep this behavior until an author explicitly saves a family-wide limit.
- A finite family limit is an integer from 1 through 20. It counts every workflow attempt, including submitted and expired attempts, across the original quiz and its published editions.
- Starting the same edition again returns the existing attempt, even when the family limit is full. A learner can resume an in-progress attempt; the limit only blocks a new attempt.
- Publishing an edition does not reset the family count. Raising a limit does not remove or rewrite attempt history. Lowering a limit below the existing count blocks future new starts.
- A course author can set a finite limit or restore the legacy per-edition rule. The author editor preserves a pending save request for an explicit retry and prevents publishing while policy edits remain unsaved.

## Data and request path

`venture_data.quiz_attempt_policies` stores one row per organisation and root quiz. A null `max_attempts` represents legacy per-edition behavior. Published editions resolve to the root through `venture_data.quiz_published_revisions`.

The browser calls the server-only workflow route. `server/workflow.ts` validates the input, requires the staff MFA gate, applies the write budget, and calls `venture_cmd.save_quiz_attempt_policy` or `venture_cmd.quiz_attempt_policy_state`. The gateway has execute permission on those functions but no direct table access. The database repeats author, organisation, and course authorization.

When loading a student quiz page, the database returns only the configured cap and the learner's own family count. It does not return answer keys or another learner's attempts. The UI shows usage and disables new starts when the family is exhausted while leaving an existing in-progress attempt resumable.

## Concurrency and tenant isolation

Policy writes take an exclusive transaction advisory lock for `(org_id, root_quiz_id)`. Starts take the matching shared family lock, then a separate transaction lock for `(org_id, root_quiz_id, learner_id)`. This orders a cap change against starts and serializes starts only for the same learner and family. After waiting, the start path rechecks the existing enrollment/eligibility lifecycle gates before counting and inserting an attempt.

The policy table has forced row-level security. Author and attempt-start roles receive only the table operations needed inside their security-definer functions; browser-facing gateway roles have no table grants. All RPCs are tenant-scoped by organisation and root quiz.

## Verification scope

The database test suite covers legacy behavior, bounds, staff authorization, tenant isolation, cross-edition counts, same-edition idempotency, and quota exhaustion. A dedicated concurrency test covers simultaneous starts across editions, duplicate same-edition starts, and a cap update racing a start. Hosted browser coverage uses a disposable synthetic organisation and removes its course, quiz, attempts, and policy rows afterward. It does not send email or create paid infrastructure.

See [checkpoint v6.65](../checkpoints/CHECKPOINT_v6_65.md) for the exact run results and the [product roadmap](../planning/PRODUCT_WORKFLOW_ROADMAP.md) for broader open work.
