# Student grade correction status

## Goal and boundary

Feedback shows the learner whether a correction request for a released lab grade is pending, approved or rejected. A learner sees only the released grade and feedback, correction state and state timestamp for their own enrolled submission. Proposed scores, proposed feedback, staff proposal reasons and reviewer rejection reasons stay private.

## Read contract

The existing `POST /api/workflow/studentLabGradePage` request and 25-row keyset cursor remain unchanged:

```json
{
  "orgId": "<organisation UUID>",
  "after": null
}
```

Each released grade adds `correctionStatus` (`none`, `pending`, `approved` or `rejected`) and `correctionUpdatedAt` (timestamp or null). The main score and feedback still come from the original release or latest approved correction. A pending/rejected proposal never changes displayed grade evidence.

The status is based on the newest proposal by creation time and correction ID. It can therefore say `pending` while the score reflects an earlier approved correction. This clearly separates current review activity from the grade already in effect.

## Authorization design

`student_lab_grade_page` keeps its existing session-derived learner subject, active identity/organisation/enrollment checks, released-only row source, cursor and server-only gateway route. It calls an internal fixed function owned by `venture_lab_reviewer` to inspect only the correction state and timestamp for the exact submission. That internal projection rechecks that the submission belongs to the requested active enrolled learner and is released. Only `venture_lab_student` can execute it; the gateway cannot.

The reviewer-owned helper reads corrections, approvals and rejections, but returns no proposed grade, feedback or reason. The learner-owned grade page continues to expose only released grade values plus the small status projection. No table grants were added to the gateway, browser roles or learner role. The public command allowlist and request shape did not change.

## UI states

- No correction: no extra status panel.
- Pending: states that independent review is underway and the currently released grade remains in effect.
- Approved: states that this released grade includes the approved correction.
- Rejected: states that the most recently approved grade remains in effect.

Refresh reads server truth. This feature does not send notifications or expose correction details; notification workflows remain separate work.

## Verification

`tests/029_student_correction_status.sql` covers all statuses, the latest proposal after an earlier approval, score preservation while pending/rejected, no private correction fields, tenant/learner denial and function/table permissions. Browser coverage checks all learner-visible states. Full local Docker, hosted synthetic workflow and preview-browser results are recorded in the v6.42 checkpoint and evidence summary.
