# Platform admin account access

Platform administrators with an active, eligible account and an MFA verified session can review account access from the admin portal. The list returns a stable 25 account page at a time and includes only the internal account ID, active state, eligibility expiry, platform admin state, and whether the row is the signed-in administrator. It does not return names, email addresses, or authentication secrets.

An administrator can revoke another account by entering a reason. The browser creates a UUID request ID and retains it for retries. Replaying the same request returns the recorded outcome. Reusing the ID with a different target or reason returns a conflict. An administrator cannot revoke their own account.

The database command rechecks the administrator identity, active state, eligibility window, and platform-admin state. It serializes a request with an advisory transaction lock, locks the target person row, disables `venture_data.people.active`, and disables `venture_data.platform_admins.active` when present. The same transaction appends one row to the forced-RLS `venture_audit.person_access_events` table. The browser gateway can execute the command but has no direct access to these tables.

This workflow revokes Venture application access. It keeps the Supabase Auth identity and its records for support and audit continuity; it does not delete the user or call Supabase Auth's global session revocation endpoint. Application requests re-check account access through the server and database commands, so an inactive account is denied at the next protected request.

The local pgTAP suite covers the projection, self-revocation denial, inactive and expired operators, non-admin denial, account and admin-role disablement, audit insertion, idempotent retry, conflicting retry, and unknown targets. The local concurrency suite races identical revocations and checks that one state transition and one audit event commit.
