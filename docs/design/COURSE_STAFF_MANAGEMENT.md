# Course staff management

Status: implementation in progress for v6.74. This capability manages access to an existing course only; it does not create an organisation membership or grant an organisation author role.

## Roles and authority

- An organisation author is an active, eligible person with active membership in the selected approved organisation and `can_author = true`.
- A course author is an organisation author also present in that course's `course_staff` roster. Existing course commands already require this scoped assignment.
- A course manager is a course author with `can_manage_staff = true`. Only managers can change the roster or read the author-candidate directory. All course authors can read the roster and its change history.
- A reviewer remains a course author with `can_grade = true`; roster management does not grant review access unless the manager explicitly grants it.

The table did not record course owners. For compatibility, the migration promotes all existing course staff to manager. The stored flag alone grants nothing: each command still requires current active, eligible, approved-organisation author access. This avoids guessing a creator from UUID order and prevents a legacy course from being stranded if all staff are temporarily inactive. The creator of every course created after this migration is its initial manager. A manager may add an existing eligible organisation author as a non-manager, grant/revoke that person's grade permission, promote another course author to manager, or remove a course author. The last manager cannot be demoted or removed. If a course's last staff member would be removed, reject the change.

## Workflow

In Organisation → People, an assigned course author opens the selected course's team panel. The panel pages current staff, pages eligible author candidates for managers, and shows a paginated append-only history. Managers submit add, remove, grade-permission, and manager-permission transitions with the displayed roster version and a stable request UUID. A stale version returns a conflict and the UI reloads before the manager retries. A network retry must reuse the same request UUID and payload.

## Database and gateway invariants

- Every read and write is server-only and routed through an explicit parameterized workflow command.
- SQL resolves the subject to the current person and rechecks approved/active organisation, active/unexpired person, active `can_author` membership, exact course assignment, and manager permission for mutations.
- Add candidates must already be active, eligible, active organisation authors in the exact organisation. This flow never provisions Auth users or changes `org_members`.
- The course row serializes roster writes and stores a monotonic roster version. Each mutation checks the caller's expected version, locks actor/target eligibility rows, and increments the version atomically.
- A request UUID is unique within the organisation. Exact retries return the original outcome; reuse with different actor/action/target/value is rejected.
- The audit history records actor, target, action, before/after grade and manager flags, resulting roster version, request UUID and timestamp. It stores no email, auth token, or secret. Browser and Data API roles cannot read roster/audit tables directly.
- Roster and candidate pages are tenant-scoped, stable keyset pages capped at 25. Candidate responses expose only person IDs and role flags; the current model has no approved display-name field.
- Removing the final manager or final course author is rejected. Staff lifecycle operations lock the course before changing course_staff so concurrent role changes serialize. Existing content and grading commands continue to recheck course membership after their own lifecycle locks.

## Verification plan

The SQL suite must cover creator-manager bootstrap, compatibility backfill, pagination, candidate filtering, add/remove, grade and manager permission transitions, exact idempotent replay, changed-payload replay rejection, stale versions, last-manager/last-author protection, membership or eligibility revocation races, cross-tenant and unassigned-course denials, and direct privilege denial. Browser checks cover initial/empty/error states, page continuation, manager-only controls, pending retry, stale-version conflict recovery and access-denial clearing. The local Docker suite and synthetic hosted workflow must run before checkpoint v6.74 is recorded.

