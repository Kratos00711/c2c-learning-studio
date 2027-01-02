# Checkpoint v6.53 — self-service TOTP enrollment

Builds on [v6.52](CHECKPOINT_v6_52.md). Signed-in account settings now offer self-service TOTP authenticator enrollment for accounts without a verified factor.

## Implemented

- Added an authenticated, same-origin `/api/auth/mfa` route for begin, verify and cancel actions. Requests use the existing verified HttpOnly session and per-user write budget; provider failures return bounded errors.
- Added a server-only Supabase Auth protocol client. Enrollment accepts only validated TOTP factor responses, shows an unfinished factor for explicit cancellation, and refuses to create a duplicate when a verified factor already exists.
- Added account settings controls for QR/manual setup, six-digit code verification, and cancellation of an unfinished factor. The setup response is no-store; secret and QR remain in component memory and are not written to browser storage.
- After successful verification, the route independently verifies that the new token belongs to the same user and has MFA assurance before replacing the session cookie. The UI explains that other devices may need to sign in again.
- Added protocol tests for setup, factor state, SVG screening, malformed provider data, challenge/verify, cancellation boundaries and provider error handling. Extended the synthetic browser journey to cover the account UI with a simulated MFA endpoint.

## Verification

- `npm test`: **56 passed, 0 failed** (includes 8 new MFA protocol tests).
- `npm run typecheck`: passed.
- `NEXT_PUBLIC_LESSON_REVISIONS=true npm run build`: passed.
- `NEXT_PUBLIC_LESSON_REVISIONS=true npm run preview:browser`: exited 0. It covered the MFA setup and verification UI with intercepted provider responses, plus the existing synthetic student, organisation and admin journeys and accessibility checks.
- The preview used the synthetic Supabase project for authentication and workspace checks. The MFA provider endpoint was intercepted in the new UI case; no hosted factor was enrolled or removed. This avoids revoking sessions for the shared preview identity. Real setup against a disposable synthetic identity remains unverified.
- No production database, deployment or paid resource was used.

## Remaining account work

Recovery email delivery and password update still need an explicitly authorized synthetic mailbox and redirect allow-list. Lost-authenticator recovery, email/profile edits and session inventory/revocation screens remain future work.
