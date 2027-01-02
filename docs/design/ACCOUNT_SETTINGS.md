# Account settings

## Current behavior

The signed-in account panel is available from the workspace switcher in every portal. It shows the Auth email returned by the server-side workspace access check, the active workspace role, and whether MFA was verified for the current session. It does not infer access from those fields; every sensitive action continues to check the server-side session and database authorization.

From this panel, an account with a verified email can open a password recovery form prefilled with that email. Sending the form calls the existing `/api/auth/recover` request path. The UI uses the same confirmation for every address, so it does not reveal whether an account exists. The user remains in the current workspace until the recovery link is used. Sign out calls the server endpoint first; the portal clears its active workspace only after the request succeeds. If the user has an unconfirmed edit, the existing leave-workspace confirmation still applies.

An account whose current session has not verified MFA can start TOTP authenticator enrollment from the panel. Supabase Auth creates an unverified factor and returns a one-time setup secret and QR image. The secret stays in in-memory UI state and is not persisted to browser storage; the response is marked `no-store`. The user proves setup by entering a six-digit code. Only after Supabase verifies it does the server validate the returned token, confirm that it belongs to the same account and has MFA assurance, and replace the HttpOnly session cookie. If an old unfinished factor exists, the user must cancel it before restarting; cancellation is restricted to unverified factors owned by the current session.

The panel also offers **Sign out on all devices**. It requires a separate browser confirmation and calls a same-origin server endpoint using only the current HttpOnly session. Supabase Auth revokes the account's sessions; the server clears the local cookie only after the provider confirms the operation. The UI then returns to the signed-out state. This action is separate from signing out only the current device.

## Security and limits

- The browser receives only the authenticated email and current-session MFA result from a successful workspace access check.
- Passwords and recovery tokens are never displayed in the account panel or persisted in browser storage.
- The recovery request remains subject to the existing pre-authentication rate limit and generic response.
- MFA setup requests require the same-origin custom request header, a valid existing session, per-user write rate limiting, and server-verified factor ownership. Provider errors are reduced to bounded public status codes.
- Global sign-out cannot name another user or session; the server derives the account from the verified current cookie and requests Supabase Auth's global scope. If provider revocation fails, the route reports failure and leaves the browser's visible workspace intact.
- Setup codes and factor secrets are not logged. TOTP setup responses are not cached. Provider SVG is screened for active and external-reference markup before it is returned as a data URL.
- MFA verification replaces the session cookie only after the returned token is independently verified for the same user with MFA assurance. Supabase may revoke other sessions when a factor is verified; the UI tells the user to sign in again on other devices.
- No recovery message is sent merely by opening the reset form. The user must select **Send recovery link**.
- Automated browser coverage intercepts the recovery request, so it proves UI behavior only. It does not prove email delivery or an actual password change. A synthetic mailbox and redirect allow-list still need an authorized live recovery test.
- The browser preview intercepts the MFA endpoint and covers the UI. The hosted synthetic smoke suite exercises the real app MFA route end to end on the designated test account: it requires zero factors at start, enrolls and verifies a TOTP factor, uses it for staff/admin sign-in, and removes the factor in cleanup. It verifies cleanup before exiting. Protocol unit tests cover provider response validation, challenge/verify, ownership checks and cancellation.
- Email change, display name, profile photo, authenticator recovery after loss, and session inventory/revocation management are not included yet.

## Verification

`npm run preview:browser` exercises account summary display, simulated reset and authenticator setup requests, all-device sign-out confirmation, unsaved-change guards, workspace switching, and confirmed sign-out. `npm run smoke:synthetic` exercises real password sign-in, self-service factor enrollment and verification through `/api/auth/mfa`, TOTP sign-in, tenant isolation, role checks, local/global session revocation and verified disposable-factor cleanup on the synthetic Supabase project. `npm run smoke:synthetic -- --workflow` adds the full product workflow regression. `server/mfa-protocol.test.ts` validates protocol edge cases without changing a hosted factor.
