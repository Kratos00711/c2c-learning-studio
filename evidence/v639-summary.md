# v6.39 verification summary

This checkpoint removes the 100-course ceiling from organisation Studio screens by adding restricted 25-row keyset pagination.

## Verification performed

- Local Docker SQL harness: 920 pgTAP assertions passed, including 14 assigned Studio course page checks.
- Local concurrency harness: 92 tests passed.
- Local backup/restore drill: passed; restored row fingerprints, schema, function bodies, RLS, policies, owners, grants, and restricted workflow reads matched.
- `npm test`: 44 passed.
- `npm run typecheck`: passed.
- `npm run build`: passed.
- Idempotent synthetic migration runner: verified through `20270101010000_synthetic_studio_course_pages.sql` against the configured synthetic project.
- `npm run smoke:synthetic`: passed, including unauthenticated, MFA-required, forged-actor rejection, and authorized paged-course read cases.
- `preview:timetable-browser`: passed the 27-course fixture, first-page/continuation response, preservation of the selected course, the complete staff timetable lifecycle, student own-group restrictions, mobile layout, accessibility, and fixture cleanup.
- `preview:cohorts-browser`: passed cohort and roster pagination, idempotent retry, stale-version handling, author revocation, mobile/accessibility, and exact fixture cleanup.
- `preview:lab-browser`: passed author course selection plus lesson, quiz, code-starter/case, lab submission, review, release, correction, and cleanup workflows.
- `preview:staff-completion-browser`: passed staff course selection through the paginated Studio course read, learner paging, record/release/correction privacy and lifecycle checks, mobile/accessibility, and exact fixture cleanup.

Target project was `venture-synthetic-dev` (`rqkdjrgeiykuftpykakq`). No production database or paid infrastructure was used.
