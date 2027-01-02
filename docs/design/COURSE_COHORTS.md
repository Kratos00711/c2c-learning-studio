# Course cohorts

A cohort is a named group inside one organisation/course. It is independent of course access, assessment editions, submission history and completion rules. Assigned eligible organisation authors manage it with MFA through server-only gateway commands. Cohort membership cannot enroll a learner or change an enrollment.

## Lifecycle and permissions

- Create gives version 1. Rename, archive, restore, add and remove increment the cohort version.
- Archive freezes rename/membership writes; restore reopens them. There is no web hard-delete operation.
- Add requires a currently eligible active person, active organisation membership and active enrollment in the exact course. It does not provision an Auth account, eligibility, membership or enrollment.
- Remove deletes only the group association and can remove a stored inactive membership. Fresh roster reads show only currently eligible, active organisation members with active course enrollment. Stored associations may become visible again when access is restored.
- Group/member pages contain at most 25 records and use UUID keyset cursors. Member pages include the cohort version; the UI clears a continued roster if its membership version changed. Lifecycle changes can alter eligible rows independently of the group version; pages are not a cross-request snapshot. Refresh to re-evaluate previously loaded rows.
- Cohort names need not be unique; IDs disambiguate them. Student-facing group navigation, cohort-specific schedules/deadlines and bulk import are separate future work.

## Commands

`cohortPage`: `{orgId, courseId, after, status}` (`active`, `archived`, `all`).

`cohortMembers`: `{orgId, courseId, cohortId, after}`.

`manageCohort`: `{orgId, courseId, cohortId, expectedVersion, requestId, action, title, learnerId}`. All fields are required, with null title/learner where inappropriate. The verified subject is supplied by the server. Each write uses a new UUID request ID; an ambiguous result must retry the identical body/request. A changed request body or stale version conflicts. A confirmed earlier request returns its original result; the client reloads current state before another mutation.

## Data and coordination

`course_cohorts`, `cohort_members` and append-only `cohort_events` are scoped by composite organisation/course keys and have forced RLS. The existing non-login `venture_enroller` role owns the commands and has only the required new table permissions. No gateway/anon/authenticated raw table access or anonymous function execution is granted. The enrollment active-column UPDATE grant exists for row locking; its UPDATE policy has WITH CHECK(false), and an executed negative test proves the role cannot use that grant to change enrollment. Internal lock helper execution stays private. Audit rows record normalized command input and original result once per request, without names, email addresses or authentication credentials.

Organisation, actor, relevant learner, membership, assignment and enrollment SHARE locks coordinate with lifecycle changes. Per-course advisory coordination (seed 636) serializes cohort state/version decisions and replay checks. Active eligibility is rechecked after waits; roster reads also recheck author eligibility after candidate lock waits. Version conflicts cannot silently overwrite an edit or membership change. Transactions keep state and audit atomic.

The UI lives in Studio People alongside the existing enrollment workflow. It has scoped course/group/learner selection, paginated lists, explicit status filters, name-form discard guards and a retained same-request recovery action. Unconfirmed mutations disable other cohort actions and navigation away from People; organisation/workspace dirty guards combine both existing workflow and cohort state. Explicit 400/401/403/409/429 responses are treated as definitive failures; transport/503 ambiguity keeps the original request. Reads after a confirmed write are separate refreshes and cannot turn a confirmed write into an unknown write.

## Limits and launch gates

The course picker uses the paginated `studioCoursePage` workflow and exposes an explicit **Load more assigned courses** action. Names/IDs and membership only are managed here; no cohort scheduling, rubric or independent completion policy is implied. Audit retention/deletion, independent security review and production-scale load validation remain open. Code execution remains disabled. See the [roadmap](../planning/PRODUCT_WORKFLOW_ROADMAP.md) and [checkpoint index](../checkpoints/README.md) for actual executed evidence and remaining product scope.
