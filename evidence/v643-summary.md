# v6.43 verification summary

Credentials and database URLs are omitted from this record.

## Executed

- Docker Desktop Linux engine was reachable. A newly named disposable compose project ran the complete PostgreSQL harness from a fresh database. Result: **1,012 pgTAP assertions passed**, including 26 student notification assertions for paging, microsecond cursor precision, privacy, tenant scope, read watermark behavior, and role grants.
- `npm test`: 44 passed, 0 failed.
- `npm run typecheck`: passed.
- `NEXT_PUBLIC_LESSON_REVISIONS=true npm run build`: passed.
- `scripts/apply-synthetic-migrations.ts` verified/applied notification migrations through `20270101060000_synthetic_student_notification_cursor_precision.sql` on the `venture-synthetic-dev` Supabase project.
- `npm run smoke:synthetic -- --workflow` completed successfully on the synthetic project. It exercised real student/author/reviewer sessions and the new notification route, including grade-release and approved-correction events, private-field omission, malformed/other-tenant denial, and mark-read.
- `npm run preview:browser` completed successfully. It signs into the synthetic development preview and exercises notification UI states and mark-all-read interaction with mobile accessibility checks. The notification UI endpoints are intercepted in this browser case. Its test harness clears rate-limit rows only for the designated synthetic preview account between heavy workflow phases.
- `git diff --check`: passed.

## Boundaries

The hosted project was the synthetic development project only. The disposable Docker project was local. No production database was contacted and no paid service was created.
