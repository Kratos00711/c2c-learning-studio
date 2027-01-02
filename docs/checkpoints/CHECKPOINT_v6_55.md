# Checkpoint v6.55 — sign out on all devices

Builds on [v6.54](CHECKPOINT_v6_54.md). Account settings now let a signed-in user revoke all sessions for their own Auth account.

## Implemented

- Added `/api/auth/sign-out-all`, a same-origin route that reads the current HttpOnly session cookie and asks Supabase Auth to revoke that user's global session scope.
- The endpoint exposes no user ID, session ID or scope selector from the request body. The account is taken from the supplied token. It clears the local cookie only after provider revocation succeeds.
- Added a separate **Sign out on all devices** control with a confirmation prompt. It respects existing unsaved-work guards and clears the visible workspace after server success.
- Expanded the synthetic smoke test to create two distinct sessions for the dedicated synthetic test user, invoke global sign-out through the app route, and verify the second device token is rejected. Expanded browser coverage for the confirmation and signed-out UI.

## Verification

- `npm test`: **56 passed, 0 failed**.
- `npm run typecheck`: passed.
- `NEXT_PUBLIC_LESSON_REVISIONS=true npm run build`: passed.
- `npm run smoke:synthetic`: exited 0. This included live Supabase TOTP enrollment/verification, global sign-out of two real synthetic sessions, denial of the second session, tenant checks and factor cleanup.
- `NEXT_PUBLIC_LESSON_REVISIONS=true npm run preview:browser`: exited 0, including the global sign-out confirmation and signed-out interface.
- The broader `NEXT_PUBLIC_LESSON_REVISIONS=true npm run smoke:synthetic -- --workflow` passed on v6.54 immediately before this additive session-control change.
- No production system or paid resource was used.

## Remaining hosted gate

Real password recovery email delivery and password update still need a synthetic mailbox and configured callback URL.
