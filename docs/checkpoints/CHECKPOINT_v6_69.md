# Development checkpoint v6.69 — student notification navigation

Builds on [v6.68](CHECKPOINT_v6_68.md). Student grade notifications now provide an action into the matching area of the student workspace: released quiz grades open Practice; released lab grades and approved lab corrections open Feedback.

## Scope and boundaries

- Navigation reuses the existing student workspace routes and access checks. No database schema, SQL command, permission, or infrastructure changed.
- The action opens the relevant area, not a deep link to a particular attempt or lab record. Exact-item navigation needs stable destination selection in the existing screens.
- Notification content still excludes unreleased grades and private reviewer data under the existing backend contract.

## Verification evidence

- `npm test`: 62/62 passed.
- `npm run typecheck`: passed.
- `npm run build`: passed.
- `npm run preview:browser`: passed against the local app and the configured synthetic preview account. It exercised real sign-in/workspace access and existing UI flows; the notification feed and mark-read API responses were controlled in the browser test. Assertions verified that quiz notification actions open Practice and both released and corrected lab notification actions open Feedback. Automated axe checks passed on the notifications screen at mobile width.
- No production database, schema change, or paid infrastructure was used. Docker SQL tests were not required because this checkpoint changes only client navigation and browser assertions.

## Files

- [`student-notifications.tsx`](../../app/c2c/student-notifications.tsx)
- [`student-portal.tsx`](../../app/c2c/student-portal.tsx)
- [`test-preview-browser.ts`](../../scripts/test-preview-browser.ts)

## Remaining scope

Notification delivery channels, broader event coverage, exact-item deep links, recovery-email delivery, applicant intake and organisation identity verification, retention/deletion, backup/incident operations, independent security/load testing, and legal/partner readiness remain open. See the [product workflow roadmap](../planning/PRODUCT_WORKFLOW_ROADMAP.md).
