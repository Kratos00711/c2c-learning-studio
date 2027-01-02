# Versioned lab review rubrics

## Product behavior

An author can add up to ten criteria to a lab revision. Each criterion has an immutable ID, a short label, an optional description, and an integer maximum. A nonempty rubric must total exactly 100 points. An author publishes it with a new lab edition, so a published rubric is never silently changed under existing student work.

Students receive the rubric for the exact enrolled lab edition with the server-provided starter. Reviewers see that edition's criteria in the review queue and enter an integer score for every criterion. The server checks the exact criterion set and each maximum, calculates the overall score, and stores a snapshot containing the labels, descriptions, maxima, and awarded scores. The existing release action controls when the score becomes visible to the learner.

If a later correction is approved, the student view shows the corrected overall grade and feedback and suppresses the original rubric breakdown, which no longer describes the corrected grade.

## Data and authorization

`venture_data.lab_rubric_criteria` stores ordered criteria by `(org_id, lab_id, criterion_id)`. The edition ID is the `lab_id`, so each published edition owns a separate rubric. The table has forced row-level security. The gateway has no table privileges. The non-login author owner can select and insert criteria but cannot update or delete them. The student and reviewer owners get read-only access through their scoped security-definer projections.

Draft JSON carries a `rubric` array and is validated both by the application normalizer and `venture_cmd.normalize_lab_revision`. Existing drafts receive an empty rubric during the one-time migration. Publishing creates the lab edition and its rubric rows in the same transaction.

`venture_data.lab_reviews.rubric_scores` keeps an immutable review-time JSON snapshot. `review_text_lab_with_rubric` uses the existing lab lifecycle actor check and advisory lock, then rechecks authorization before writing. It requires each criterion exactly once, rejects scores above each criterion's maximum, and derives the total on the server. The legacy numeric review command rejects rubric-backed editions so staff cannot bypass the criteria. Identical retries return the original review; changed retries conflict.

The staff search projection adds criteria and saved scores only to the assigned staff review queue. The student grade projection joins released reviews only. Before release, no student endpoint returns the saved rubric scores. Direct SQL access remains unavailable to browser roles and the gateway.

## Application boundary

The Course Studio revision editor owns author input and version publication. `server/workflow.ts` validates the rubric review request, derives the signed-in subject, enforces MFA and the write budget, then calls one fixed parameterized SQL command. The browser does not send an overall grade. The student lab editor shows the published rubric; the reviewer form collects per-criterion scores; released student feedback shows the saved breakdown.

## Regression coverage

`tests/034_lab_rubrics.sql` checks forced RLS and least-privilege grants, publication, edition inspection, tenant isolation, score validation, legacy-path rejection, idempotency, pre-release secrecy, staff queue projection, release, and student-visible breakdown. `scripts/smoke-synthetic.ts --workflow` exercises author publication, learner submission, staff scoring, release, and learner grade reads on the allowlisted synthetic project. The lab revision browser workflow checks author editing and immutable preview behavior.
