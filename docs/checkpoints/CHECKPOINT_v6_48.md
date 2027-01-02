# Checkpoint v6.48 — account recovery implementation

Date: 2027-01-02

Status: local implementation is complete; hosted synthetic recovery email/link flow remains unverified.

## Delivered

- Added a forgot-password request form with an account-existence-neutral response.
- Added a reset-link page that removes recovery tokens from the address bar, validates the recovery session, checks password confirmation, updates the password server-side, signs out all Supabase sessions, and clears the current Venture cookie.
- Added request-size, origin, token-shape and pre-auth rate-limit checks. No API key or token is placed in browser storage or logs.
- Verified the downloaded Figma ZIP against its checked-in reference and documented why the live Next.js app remains the integration target.

## Verification

- `npm test`: 47 passed.
- `npm run typecheck`: passed.
- `NEXT_PUBLIC_LESSON_REVISIONS=true npm run build`: passed.
- `npm run preview:verify`: passed; malformed recovery requests returned 400 before any provider call, and its disposable submission fixture was cleaned.
- `npm run preview:browser`: passed; account-recovery form and reset-link UI ran with controlled API responses, along with existing mobile, role and accessibility flows.
- Figma export integrity check: all 33 archive files matched the checked-in reference by SHA-256.

## Remaining gate

The Supabase connector is signed out. The synthetic project's recovery redirect allow-list has not been inspected, and no authorized mailbox was available for an actual recovery email. Therefore the successful Supabase email delivery, link exchange, password update and session revocation have not been claimed or tested. See [ACCOUNT_RECOVERY.md](../design/ACCOUNT_RECOVERY.md) for the exact external dependency.

No production database, paid infrastructure, or real-user email was touched.
