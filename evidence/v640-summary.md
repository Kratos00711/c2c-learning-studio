# v6.40 verification summary

v6.40 replaced first-100 learner dashboard, quiz, text-lab, and released-lab-grade reads with bounded 25-row keyset pages.

## Verification performed

- Local disposable Docker SQL regression: 944 pgTAP assertions passed.
- Local concurrency regression: 92 passed.
- Logical backup/restore regression: passed, including schema, function body, owner, grant and row-fingerprint checks.
- `npm test`: 44 passed.
- `npm run typecheck`: passed.
- `npm run build`: passed.
- Synthetic migration verification: all recorded migrations through `20270101020000_synthetic_student_workspace_pages.sql` verified on `venture-synthetic-dev` (`rqkdjrgeiykuftpykakq`).
- Full synthetic workflow smoke: passed, including password and TOTP authentication, restricted learner and staff operations, lab review and grade correction, cohorts/timetable, new paginated student reads, actor/cursor validation and tenant boundaries.
- Playwright preview browser: passed home, student, Studio, admin, mobile and accessibility checks; quiz deadline and workspace-search interactions passed. Error/retry checks deliberately inject temporary 503 responses.

No production project was contacted or changed. No paid infrastructure was created.
