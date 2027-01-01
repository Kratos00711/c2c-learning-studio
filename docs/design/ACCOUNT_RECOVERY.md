# Account recovery

Status: local application flow implemented in v6.48; real synthetic email delivery and reset-link exchange are not yet verified.

## Flow

1. A user chooses **Forgot password?** and enters the email for their invited account.
2. The server calls Supabase Auth `resetPasswordForEmail` with the exact same-origin `/reset-password` callback. The response text does not reveal whether the address belongs to an account.
3. The callback page reads the recovery session from the URL fragment, then immediately removes the fragment from browser history. Tokens stay in component memory and are sent only in a same-origin POST.
4. The server establishes that recovery session, updates the password through Supabase Auth, globally signs out the user, and clears the Venture session cookie. The user signs in again and staff/admin actions still require MFA.

## Security boundaries

- No Supabase key, database credential, refresh token, or access token is written to browser storage or application logs.
- Both API modes use the exact-origin/custom-header CSRF guard, bounded JSON, and the existing pre-auth rate limiter.
- Recovery tokens must be well-formed, occur once, and carry `type=recovery`; the new password must be 12–1,024 characters and match its confirmation.
- Password update and session revocation run in a server-only Supabase Auth client. The browser never gets database access.
- Supabase global sign-out revokes refresh tokens for all sessions. Access-token JWTs cannot be revoked before their expiration; the application cookie is cleared in the browser that completed recovery.

## Hosted setup still needed

Supabase must allow the application callback URL used by `VENTURE_ORIGIN`, ending in `/reset-password`. The current Supabase connector is signed out, so the project's Auth redirect allow-list could not be inspected. A real end-to-end test also needs an explicitly authorized synthetic mailbox that can receive the recovery email. No recovery email was sent during v6.48 verification.

## Verification scope

Unit tests cover fragment parsing and password validation. Browser tests cover the recovery form, account-existence-neutral confirmation, fragment removal, mismatch handling, and success UI with a controlled API response. The hosted preview verifier checks malformed requests only. These checks do not prove that Supabase sends an email or that a live reset token updates a real synthetic test account.

Supabase references: [password reset request](https://supabase.com/docs/reference/javascript/auth-resetpasswordforemail), [global sign-out behavior](https://supabase.com/docs/reference/javascript/auth-signout).
