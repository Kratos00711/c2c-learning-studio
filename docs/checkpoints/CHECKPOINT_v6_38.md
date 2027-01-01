# Checkpoint v6.38 — Paginated platform admin organisations

Builds on [v6.37](CHECKPOINT_v6_37.md). Platform administrators can page through the organisation list beyond the former 100-row ceiling. Each page contains at most 25 organisations, ordered by UUID with an exclusive cursor. Existing status controls and audit history continue to work when an organisation appears on a later page.

This increment improves list access. It does not add organisation approval, organisation names, or new operator powers.

## Implemented

- Added the server-only `adminOrganisationPage` workflow and `venture_cmd.admin_organisation_page` database function. The authenticated actor is supplied by the server; request bodies cannot supply an actor or role.
- The database function rechecks active, eligible platform administrator membership on every page. Only the gateway can execute it; the gateway still has no direct organisation-table read access.
- The page query uses a stable UUID keyset cursor and retrieves one lookahead row to decide whether another page exists. It returns at most 25 rows and no aggregate organisation count.
- The admin screen appends pages without duplicates and keeps the viewed page in place after a successful suspension/reactivation. A later refresh reloads from the first page.
- The old capped command remains available for compatibility; the admin screen uses the new paginated command.
- The hosted admin browser test now creates a bounded set of disposable synthetic organisation fixtures so it exercises page two, then checks suspend/reactivate, audit history, and exact cleanup.

## Main files

- `supabase/migrations/20270101000000_synthetic_admin_organisation_pagination.sql` — role-checked paginated read.
- `app/c2c/admin-portal.tsx` — page loading and status update behavior.
- `server/workflow.ts` — strict request validation and MFA gate.
- `scripts/apply-synthetic-migrations.ts`, `scripts/smoke-synthetic.ts` — idempotent synthetic migration and API regression coverage.
- `tests/025_admin_organisation_page.sql` — bounded pages, stable cursor, role restrictions, revoked/expired admin checks.
- `scripts/test-preview-admin-browser.ts` and `scripts/test-preview-browser.ts` — real hosted synthetic browser integration.
- [Admin pagination design](../design/ADMIN_ORGANISATION_PAGINATION.md) — endpoint and cursor contract.

## Executed verification

- Fresh disposable local Docker PostgreSQL: **906 pgTAP assertions passed**.
- Local concurrency suite: **92 passed**.
- Local logical backup/restore drill: passed.
- Gateway tests: **20 passed**; complete Node suite: **44 passed**.
- TypeScript check and Next.js build: passed.
- Idempotent migration verification passed on `venture-synthetic-dev` only.
- Synthetic API smoke suite passed, including unauthenticated, non-MFA, non-admin, revoked-admin, and valid-admin page requests.
- Dedicated synthetic admin browser suite passed page-two navigation, suspension/reactivation, audit history, and exact fixture cleanup.
- Full synthetic built-app browser regression passed across student, organisation staff, platform admin, and accessibility flows.

No production database or paid infrastructure was used.

## Still open

Organisation names and approval workflows need explicit data and operator rules before implementation. This list remains UUID-based and does not provide filtering or aggregate totals. Broader product and launch gates remain open.
