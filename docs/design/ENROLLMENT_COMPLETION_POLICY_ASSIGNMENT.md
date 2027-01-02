# Enrollment completion-policy assignment

This design describes the v6.63 assignment workflow. It allows a Course Studio author to choose which immutable completion-policy version applies to one active enrollment, while keeping course policy publication, learner status, and existing private records separate.

## Roles and visibility

- An active, eligible organisation author with course assignment and MFA can read and change an enrollment’s assignment in Course Studio. The server checks current identity, organisation membership, course assignment, and the exact active, eligible enrollment for every read and write.
- A grader-only course staff member cannot open the assignment-management read or change assignments. Graders keep the existing completion-review and staff-status workflows. The staff completion roster may show the effective policy version and whether it follows latest as context for that status; this is a status summary, not assignment history or a management command.
- A student can read only the effective policy for their own active enrollment and request completion status or issuance for that enrollment. The student cannot select or change policy assignments.
- Inactive, expired, revoked, or cross-organisation/course access is denied by the database command functions.

## Policy and assignment model

Course completion policies remain immutable, versioned records. Publishing a new course policy creates the next course version; it does not edit prior versions or silently replace a learner’s explicit pin.

Per-enrollment assignment history is append-only and ordered by `assignment_version` for the `(organisation, course, learner)` key:

- No assignment row means the enrollment follows the latest published policy, with assignment version `0`.
- An assignment row with `policy_version = null` explicitly follows the latest published policy.
- An assignment row with a policy version pins the enrollment to that immutable version from the same organisation and course.
- Each accepted change increments the assignment version. It does not rewrite or delete a previous assignment event.
- Changing an assignment affects later status checks and issuance. Previously issued completion records retain their original policy and evidence snapshots.

The assignment projection returns the assignment version, whether it follows latest, the selected policy version when pinned, and the policy snapshot currently effective for the enrollment. For a follow-latest assignment, the selected `policyVersion` is null while the returned policy snapshot reflects the current course head, if one exists.

## Commands and concurrency

The Course Studio panel loads active enrolled learners through the existing paged staff-completion roster and loads immutable policy choices through completion-policy history. It reads one learner’s assignment before offering a change. Staff may pin a listed policy version or select “Follow latest.”

An assignment write includes the learner ID, expected assignment version, selected policy version (or null), and a request ID. The database rechecks role, MFA-backed server identity, tenant/course scope, learner eligibility and enrollment, and policy membership. It serializes the change with other completion operations for the course.

- A stale expected assignment version returns a conflict so the client reloads current state before continuing.
- Retrying the same request ID with the same actor, learner, expected version, and policy selection returns the original assignment result.
- Reusing a request ID with different intent is rejected as a conflict.
- Status and issue commands include both the expected effective policy version and assignment version. If either is stale, they fail closed and the client must reload.

## API boundary and database access

Browser components call the fixed Next.js workflow route. The route verifies the signed-in subject, validates an exact request shape, applies MFA to author assignment actions, and sends parameterized calls through the server-only database gateway. The browser receives only scoped projections; it never receives a database connection string or direct table access.

The assignment table has forced row-level security. Only the restricted completion function owner can select or append assignment rows, and the gateway has no direct read, insert, update, or delete privilege on that table. Public and authenticated database roles cannot execute the command functions directly. Security-definer functions use a fixed search path and recheck tenant, role, eligibility, enrollment, and policy constraints against current database state.

## Existing-record behavior

Assignment changes do not modify already-issued records or their evidence snapshots. Students and authorised staff can inspect those records through the existing scoped history/detail projections. A new issuance evaluates the criteria effective for the current assignment and requires a matching assignment version. Retrying an exact already-issued record request remains idempotent, including after reassignment; it returns the existing immutable record and does not issue a new award under the new assignment. A stale request for a new record is rejected.

This document records the implementation contract and does not claim test or hosted-project verification.
