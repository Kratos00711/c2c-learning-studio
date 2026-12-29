# v6.3 — student dashboard partial-failure recovery

This incremental synthetic-development checkpoint builds on `CHECKPOINT_v6_2.md`; the overall product and launch-readiness objective remain open.

## Changes

- The student Today dashboard handles each of its five reads separately when the batch settles. If one read fails, successful sections remain visible. Unavailable course, lesson or count data is shown as unavailable rather than as an empty list or zero. A retry reloads the dashboard, and session, permission and rate-limit errors receive distinct messages.
- The dashboard's **Open Learn** button clears a previous direct-lesson target so it opens the course list as labelled.
- Browser-test server diagnostics extract only bounded error classifications and HTTP route/status information; raw server output, credentials, tokens, request bodies and cookies are not forwarded. A unit test checks that unrelated and sensitive text is not printed. Existing browser mocks now match both legacy and version-aware course routes.

## Executed evidence

- Feature-enabled Next.js build passed (`evidence/student-dashboard-recovery-build.log`), as did TypeScript and 29 Node tests (`evidence/student-dashboard-recovery-node.tap`).
- A synthetic browser workflow passed (`evidence/student-dashboard-recovery-browser.log`). The course-progress 503 in the dashboard portion was deliberately simulated; lesson data and other requests used the synthetic backend. The test observed useful remaining content and successful manual retry, then exercised revision publication, access checks, history accessibility and targeted fixture cleanup.
- The broader browser regression passed on rerun (`evidence/student-dashboard-recovery-browser-regression-rerun.log`), including student/staff/admin login paths, mobile and light/dark accessibility scans, and simulated error, empty, duplicate-title and deadline scenarios. The first attempt (`evidence/student-dashboard-recovery-browser-regression.log`) failed at MFA sign-in with HTTP 503. The rerun passed; its root cause remains unconfirmed. No automatic sign-in or write retry was added.
- The independent synthetic fixture audit found no disposable test lessons, labs, quizzes, organisations or workflow users (`evidence/student-dashboard-recovery-fixture-audit.log`). The preview and smoke accounts are intentional fixtures. The preview served HTTP 200 at `http://localhost:3000/studio`.
- No SQL or migration changed in this checkpoint. The prior fresh Docker run and hosted regression are documented in `CHECKPOINT_v6_2.md`; they were not rerun for this frontend and test-diagnostics change.

## Limitations

The dashboard still waits for all five reads to settle before rendering the batch; it does not yet stream sections as they finish. Automatic recovery from upstream Auth failures has not been established, and the intermittent 503s need further investigation if they recur. Quiz/lab revisions, large-list pagination, formal completion, additional student/studio/admin functionality, secure code execution and launch/security/operational gates remain open. No production database or paid infrastructure was used.
