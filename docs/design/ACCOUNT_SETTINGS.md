# Account settings

## Current behavior

The signed-in account panel is available from the workspace switcher in every portal. It shows the Auth email returned by the server-side workspace access check, the active workspace role, and whether MFA was verified for the current session. It does not infer access from those fields; every sensitive action continues to check the server-side session and database authorization.

From this panel, an account with a verified email can open a password recovery form prefilled with that email. Sending the form calls the existing `/api/auth/recover` request path. The UI uses the same confirmation for every address, so it does not reveal whether an account exists. The user remains in the current workspace until the recovery link is used. Sign out calls the server endpoint first; the portal clears its active workspace only after the request succeeds. If the user has an unconfirmed edit, the existing leave-workspace confirmation still applies.

## Security and limits

- The browser receives only the authenticated email and current-session MFA result from a successful workspace access check.
- Passwords and recovery tokens are never displayed in the account panel or persisted in browser storage.
- The recovery request remains subject to the existing pre-authentication rate limit and generic response.
- No recovery message is sent merely by opening the reset form. The user must select **Send recovery link**.
- Automated browser coverage intercepts the recovery request, so it proves UI behavior only. It does not prove email delivery or an actual password change. A synthetic mailbox and redirect allow-list still need an authorized live recovery test.
- Email change, display name, profile photo, authenticator enrollment/recovery, and session inventory/revocation management are not included yet.

## Verification

`npm run preview:browser` exercises account summary display, the active-account reset form and generic response with the request simulated, unsaved-change guards, workspace switching, and confirmed sign-out. The existing synthetic hosted workflow separately verifies real password and TOTP sign-in and server-side session revocation.
