# Cohort invitations

## Goal and boundary

Organisation authors can invite an existing enrolled learner into one existing cohort using a one-time copied link. This adds only the cohort association. It never creates organisation membership or course enrollment. No email provider or paid service is required.

## Lifecycle

1. An eligible organisation author with MFA selects an active cohort and an already enrolled learner from the paginated candidate list.
2. The browser creates 32 cryptographically random bytes, encodes them as canonical base64url, and sends the token with the create request. The server validates the token and sends only its SHA-256 digest to the database.
3. The database validates tenant, author, learner, course enrollment, cohort version and duplicate pending invitations under the existing course/cohort coordination lock. It stores the digest and a seven-day expiry. The raw token is returned once in the link; it is never stored or written to audit history.
4. The author can inspect paginated metadata and revoke a pending invitation. History never includes the token digest or link.
5. A signed-in learner opens the link and explicitly accepts. The database binds the token to the intended application person and rechecks person eligibility, active organisation membership, active course enrollment and active cohort. Acceptance inserts only a cohort membership, increments cohort version, and appends one audit event.
6. Repeating an exact successful acceptance returns its stable receipt without adding another membership or audit event. Revoked, expired, unknown and wrong-person tokens produce the same generic unavailable response. A cohort archive atomically revokes its pending invitations; restore does not reactivate them.

## Server and database boundaries

- The workflow API requires the existing same-origin request guard, verified Supabase identity and request budget. Create, list and revoke also require verified MFA; the browser cannot assert MFA itself.
- The application uses fixed SQL function names and positional parameters. Raw token material is validated and hashed in the server-only workflow layer. The configured app origin is used to construct the returned link.
- `venture_data.cohort_invitations` and `venture_audit.cohort_invitation_events` have forced RLS. Only `venture_enroller` has the table rights needed by security-definer functions. `venture_gateway`, `authenticated`, `anon` and the worker have no direct table access.
- Existing cohort versioning and the shared advisory lock coordinate invite acceptance, archive/restore, membership changes and access revocation. Foreign keys keep the invitation attached to the same tenant, course, cohort, member and enrollment.
- The student acceptance view reads the token from the URL fragment, submits it only after explicit action, and clears the fragment after a definitive result. The link remains only in component memory while open.

## User-visible behavior

Course Studio offers an enrolled-learner picker, one-time link copy, metadata-only invitation history and pending-link revocation. Students see an explicit accept action in their signed-in workspace. No message is sent automatically. A link cannot enroll a learner in a course or grant organisation access.

## Verification boundary

Local pgTAP and concurrency tests cover tenant isolation, author gates, hash-only storage, generic denials, idempotency, expiry, revocation, archive invalidation, access revocation and racing state changes. The synthetic browser test covers copy/paste, wrong account, intended learner, replay, revocation, expiry, archive, unchanged enrollment and exact fixture cleanup. Production data and paid infrastructure are out of scope.
