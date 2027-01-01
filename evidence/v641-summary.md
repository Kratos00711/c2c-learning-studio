# v6.41 verification summary

v6.41 moves Student Learn lesson title search and self-marked progress filters to the server, before 25-row keyset pagination.

## Verification performed

- Local disposable Docker SQL regression: 969 pgTAP assertions passed, including 25 lesson filter/search tests.
- Local concurrency regression: 92 passed.
- Logical backup/restore regression: passed, including schema, function body, owner, grant and row-fingerprint checks.
- `npm test`: 44 passed.
- `npm run typecheck`: passed.
- `npm run build` with `NEXT_PUBLIC_LESSON_REVISIONS=true`: passed.
- Synthetic migration verification: all recorded migrations through `20270101030000_synthetic_student_lesson_filters.sql` verified on `venture-synthetic-dev` (`rqkdjrgeiykuftpykakq`).
- Full synthetic workflow smoke: passed (exit 0), including authenticated lesson search/filter, malformed-filter, forged-subject, cross-tenant and full existing workflow regression checks.
- Playwright preview browser: passed, including synthetic lesson query, no-match filter result and lesson open after clearing filters.

No production project was contacted or changed. No paid infrastructure was created.
- GitHub Actions run 53188959127 for commit c0b361e: all required jobs completed successfully.
